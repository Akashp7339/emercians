// Bulk event upload: adds a box to the admin Events tab. One subfolder = one event.
(() => {
  const box = document.createElement('section');
  box.style.cssText = 'margin:0 0 1.5rem;padding:1rem;border:2px dashed #0f766e;border-radius:16px';
  box.innerHTML = `<h2>Bulk event upload</h2>
    <p>Choose the main folder. Each subfolder becomes one event.</p>
    <input type="file" webkitdirectory multiple aria-label="Main photo folder">
    <div></div><button class="btn" hidden>Upload all events</button><p role="status"></p>`;
  const [pick, rows, go, status] = [box.querySelector('input'), box.querySelector('div'), box.querySelector('button'), box.querySelector('[role=status]')];
  let groups = [], logoPath = null, running = false;
  const az = (a, b) => a.localeCompare(b, undefined, { numeric: true });

  pick.onchange = () => {
    const map = new Map();
    [...pick.files].filter(f => /^(image|video)\//.test(f.type))
      .sort((a, b) => az(a.webkitRelativePath, b.webkitRelativePath))
      .forEach(f => {
        const name = f.webkitRelativePath.split('/').slice(-2)[0];
        if (!map.has(name)) map.set(name, []);
        map.get(name).push(f);
      });
    groups = [...map].map(([name, files]) => ({ name, files, done: new Set(), seen: new Set(), id: null }));
    rows.innerHTML = groups.map(g => `<p><label>${g.files.length} files in ${esc(g.name)}
      <input class="t" value="${esc(g.name)}" aria-label="Event title"></label>
      <input class="d" type="date" aria-label="Event date"></p>`).join('');
    go.hidden = !groups.length;
    status.textContent = groups.length ? 'Type the event names, then upload.' : 'No photos found.';
  };

  const hash = async f => [...new Uint8Array(await crypto.subtle.digest('SHA-1', await f.arrayBuffer()))].join();

  go.onclick = async () => {
    const titles = [...rows.querySelectorAll('.t')].map(i => i.value.trim());
    const dates = [...rows.querySelectorAll('.d')].map(i => i.value || null);
    if (titles.some(t => !t)) return alert('Every event needs a name');
    if (!confirm(`Upload ${groups.length} events? Students may get one alert per new event.`)) return;
    running = true; go.disabled = pick.disabled = true;
    let failed = 0;
    try {
      if (!logoPath) {
        const logo = await (await fetch('logo.png')).blob();
        logoPath = `${me.id}/${crypto.randomUUID()}.png`;
        const r = await sb.storage.from('media').upload(logoPath, logo, { contentType: 'image/png' });
        if (r.error) { logoPath = null; throw r.error; }
      }
      for (const [n, g] of groups.entries()) {
        for (const [i, f] of g.files.entries()) {
          if (g.done.has(f)) continue;
          status.textContent = `Event ${n + 1} of ${groups.length}: file ${i + 1} of ${g.files.length}`;
          try {
            const h = await hash(f);
            if (g.seen.has(h)) { g.done.add(f); continue; }
            const path = await upload('media', me.id, f);
            if (!g.id) {
              const cover = kindOf(f) === 'image' ? path : logoPath;
              const r = await sb.from('events').insert({ title: titles[n], description: '', event_date: dates[n], logo_path: logoPath, cover_path: cover }).select('id').single();
              if (r.error) throw r.error;
              g.id = r.data.id;
            }
            const r = await sb.from('event_media').insert({ event_id: g.id, media_path: path, media_type: kindOf(f) });
            if (r.error) throw r.error;
            g.done.add(f); g.seen.add(h);
          } catch (e) { console.error(f.name, e); failed++; }
        }
      }
      status.textContent = failed ? `${failed} files failed. Tap the button again to retry them.` : 'All events uploaded ✅';
    } catch (e) {
      status.textContent = 'Upload stopped: ' + e.message;
    }
    running = false; go.disabled = pick.disabled = false;
  };

  addEventListener('beforeunload', e => { if (running) e.preventDefault(); });

  new MutationObserver(() => {
    const form = document.querySelector('#app input[name=cover]')?.closest('form');
    if (form && !box.isConnected) form.before(box);
  }).observe(document.getElementById('app'), { childList: true, subtree: true });
})();
