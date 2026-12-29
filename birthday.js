// Birthday wishes: adds a card to the Home page
(() => {
  let busy = false;
  const two = n => String(n).padStart(2, '0');
  const today = () => {
    const d = new Date(), list = [two(d.getMonth() + 1) + '-' + two(d.getDate())];
    // 29 Feb birthdays are wished on 28 Feb in normal years
    if (list[0] === '02-28' && new Date(d.getFullYear(), 1, 29).getMonth() !== 1) list.push('02-29');
    return list;
  };
  const card = 'margin:0 1rem 1rem;padding:1rem;border-radius:16px;background:#fdecf2;color:#14213d';

  async function show() {
    const bar = document.querySelector('.newsbar');
    if (!bar || !me || busy || document.getElementById('bday')) return;
    busy = true;
    try {
      const mine = await sb.from('profiles').select('birthday').eq('id', me.id).single();
      const list = await sb.from('profiles').select('id,full_name,birthday').in('birthday', today()).eq('status', 'approved');
      if (mine.error || list.error || !bar.isConnected) return;
      const box = document.createElement('div');
      box.id = 'bday';
      let html = list.data.map(p => p.id === me.id
        ? `<div style="${card}"><b>🎂 Happy Birthday, ${esc(p.full_name)}! 🎉</b></div>`
        : `<div style="${card}"><b>🎂 Today is ${esc(p.full_name)}’s birthday</b><br><a href="#/u/${encodeURIComponent(p.id)}">Send a wish</a></div>`).join('');
      const b = mine.data.birthday;
      const value = b ? `2000-${b}` : '';
      html += `<details style="margin:0 1rem 1rem"><summary>${b ? 'Change my birthday' : '🎂 Add your birthday'}</summary>
        <p><small>Only the day and month are saved. Students can see it.</small></p>
        <input type="date" value="${value}" aria-label="My birthday"> <button class="btn">Save</button></details>`;
      box.innerHTML = html;
      box.querySelector('button').onclick = async () => {
        const v = box.querySelector('input').value;
        if (!v) return alert('Pick a date first');
        const r = await sb.from('profiles').update({ birthday: v.slice(5) }).eq('id', me.id);
        if (r.error) return alert(r.error.message);
        box.remove();
        show();
      };
      if (!document.getElementById('bday')) bar.after(box);
    } finally {
      busy = false;
    }
  }

  new MutationObserver(show).observe(document.getElementById('app'), { childList: true, subtree: true });
})();
