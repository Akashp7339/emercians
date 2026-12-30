// Edit an event's name, date and description from the admin Events tab
(() => {
  function addButtons() {
    document.querySelectorAll('#app [data-del]').forEach(del => {
      if (del.dataset.edit) return;
      del.dataset.edit = '1';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'ghost';
      btn.textContent = 'Edit name / date';
      btn.onclick = () => openForm(del.dataset.del, del.closest('.row'), btn);
      del.before(btn);
    });
  }

  async function openForm(id, row, btn) {
    btn.disabled = true;
    const { data, error } = await sb.from('events').select('title,event_date,description').eq('id', id).single();
    if (error) { btn.disabled = false; return alert(error.message); }
    const form = document.createElement('form');
    form.innerHTML = `<label>Event name<input name="title" required></label>
      <label>Date<input name="date" type="date"></label>
      <label>Description<textarea name="about"></textarea></label>
      <button class="btn">Save</button> <button type="button" class="ghost">Cancel</button>`;
    const f = form.elements;
    f.title.value = data.title;
    f.date.value = data.event_date || '';
    f.about.value = data.description || '';
    const close = () => { form.remove(); btn.disabled = false; };
    form.querySelector('[type=button]').onclick = close;
    form.onsubmit = async e => {
      e.preventDefault();
      const title = f.title.value.trim();
      if (!title) return alert('Enter the event name');
      const r = await sb.from('events').update({ title, event_date: f.date.value || null, description: f.about.value.trim() }).eq('id', id).select('id');
      if (r.error || !r.data.length) return alert(r.error ? r.error.message : 'Not saved. Log in as admin and try again.');
      // show the new name straight away
      const walk = document.createTreeWalker(row.parentElement, NodeFilter.SHOW_TEXT);
      for (let n; (n = walk.nextNode());) {
        if (n.textContent.trim() === data.title && !form.contains(n)) { n.textContent = title; break; }
      }
      close();
      alert('Saved');
    };
    row.after(form);
  }

  new MutationObserver(addButtons).observe(document.getElementById('app'), { childList: true, subtree: true });
})();
