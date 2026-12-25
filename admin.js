let me, tab = 'students';
const app = $('#app');
const TABS = { students: 'Students', registers: 'Register list', events: 'Events', news: 'News', reports: 'Reports', group: 'All group' };

async function draw() {
  app.innerHTML = `<header class="top"><h1>Emercians Admin</h1><a href="index.html">Open app</a></header>
    <div class="page"><div class="tabs">${Object.entries(TABS).map(([k, v]) => `<button class="${k === tab ? 'on' : ''}" data-t="${k}">${v}</button>`).join('')}</div><div id="body"></div></div>`;
  $$('[data-t]').forEach(b => b.onclick = () => { tab = b.dataset.t; draw(); });
  await { students, registers, events, news, reports, group }[tab]($('#body'));
  hydrate(app);
}

async function students(el) {
  const all = await q(sb.rpc('admin_students'));
  el.innerHTML = `<p class="muted">${all.filter(s => s.status === 'pending').length} waiting, ${all.filter(s => s.status === 'approved').length} approved</p>
    <input type="search" id="find" placeholder="Search name, register number, Gmail" aria-label="Search students">
    <select id="st" aria-label="Status"><option value="">All statuses</option><option selected>pending</option><option>approved</option><option>rejected</option><option>suspended</option></select><div id="list"></div>`;
  const act = (s, a, label) => `<button class="ghost ${/reject|suspend|delete/.test(a) ? 'danger' : ''}" data-a="${a}" data-id="${s.id}">${label}</button>`;
  const show = () => {
    const v = $('#find').value.toLowerCase(), st = $('#st').value;
    $('#list').innerHTML = all.filter(s => (!st || s.status === st) && `${s.full_name} ${s.register_no} ${s.email} ${s.username}`.toLowerCase().includes(v)).map(s => `<div class="item">
      <b>${esc(s.full_name)}</b> <small>@${esc(s.username)}, ${esc(s.email)}</small>
      <p>Register No. <b>${esc(s.register_no)}</b></p>
      <small>${s.register_verified ? 'Register number verified' : 'Register number NOT verified'}. ${s.email_verified ? 'Gmail verified' : 'Gmail not verified'}. Status: ${s.status}${s.role === 'admin' ? ' (admin)' : ''}</small>
      ${s.id === me.id ? '' : `<div class="row wrap">${act(s, s.register_verified ? 'unverify' : 'verify', s.register_verified ? 'Unverify number' : 'Verify number')}
      ${s.status !== 'approved' ? act(s, 'approved', 'Approve') : act(s, 'suspended', 'Suspend')}${s.status === 'pending' ? act(s, 'rejected', 'Reject') : ''}${act(s, 'delete', 'Delete')}</div>`}</div>`).join('') || '<p class="empty">No students match.</p>';
    $$('[data-a]').forEach(b => b.onclick = async () => {
      const { a, id } = b.dataset;
      if (a === 'delete') { if (!confirm('Delete this account and everything in it?')) return; await q(sb.rpc('admin_delete_user', { p_user: id })); }
      else if (a.endsWith('verify')) await q(sb.rpc('admin_verify_register', { p_user: id, p_ok: a === 'verify' }));
      else await q(sb.rpc('admin_set_status', { p_user: id, p_status: a }));
      draw();
    });
  };
  $('#find').oninput = show; $('#st').onchange = show;
  if (!all.some(s => s.status === 'pending')) $('#st').value = '';
  show();
}

async function registers(el) {
  const rows = await q(sb.from('register_list').select('*').order('register_no'));
  el.innerHTML = `<form><label>Paste register numbers from the college roll, one per line<textarea name="list" rows="8" required></textarea></label><button class="btn">Add to list</button></form>
    <p class="muted">Sign-ups with a number on this list are marked verified automatically. ${rows.length} numbers saved.</p>
    ${rows.map(r => `<div class="row item"><span class="grow">${esc(r.register_no)}</span><button class="muted" data-r="${esc(r.register_no)}">Remove</button></div>`).join('')}`;
  onSubmit($('form', el), async f => {
    const nums = [...new Set(f.list.split(/[\n,]/).map(x => x.trim().toUpperCase()).filter(Boolean))];
    await q(sb.from('register_list').upsert(nums.map(register_no => ({ register_no }))));
    toast(`${nums.length} added. For students already waiting, use Verify number.`); draw();
  });
  $$('[data-r]', el).forEach(b => b.onclick = async () => { await q(sb.from('register_list').delete().eq('register_no', b.dataset.r)); draw(); });
}

async function events(el) {
  const list = await q(sb.from('events').select('*').order('created_at', { ascending: false }));
  el.innerHTML = `<form><label>Event title<input name="title" required maxlength="80"></label><label>Description<textarea name="description" rows="2"></textarea></label>
    <label>Date<input type="date" name="event_date"></label><label>Logo<input type="file" name="logo" accept="image/*" required></label>
    <label>Cover image<input type="file" name="cover" accept="image/*" required></label><button class="btn">Create event</button></form>
    ${list.map(e => `<div class="item"><div class="row"><img class="logo" data-src="media:${esc(e.logo_path)}" alt=""><b class="grow">${esc(e.title)}</b></div>
      <div class="row wrap"><label class="ghost">Add photos or videos<input type="file" data-up="${e.id}" accept="image/*,video/*" multiple hidden></label><button class="ghost" data-view="${e.id}">Manage gallery</button><button class="ghost danger" data-del="${e.id}">Delete event</button></div></div>`).join('')}`;
  onSubmit($('form', el), async f => {
    await q(sb.from('events').insert({ title: f.title.trim(), description: f.description, event_date: f.event_date || null,
      logo_path: await upload('media', me.id, f.logo), cover_path: await upload('media', me.id, f.cover) }));
    toast('Event created.'); draw();
  });
  $$('[data-up]', el).forEach(i => i.onchange = async () => {
    for (const f of i.files) await q(sb.from('event_media').insert({ event_id: i.dataset.up, media_path: await upload('media', me.id, f), media_type: kindOf(f) }));
    toast('Uploaded.');
  });
  $$('[data-del]', el).forEach(b => b.onclick = async () => { if (confirm('Delete this event and its gallery?')) { await q(sb.from('events').delete().eq('id', b.dataset.del)); draw(); } });
  $$('[data-view]', el).forEach(b => b.onclick = async () => {
    const items = await q(sb.from('event_media').select('*').eq('event_id', b.dataset.view));
    const d = sheet(`<h2>Gallery</h2>${items.map(m => `<div class="item">${mediaTag('media', m.media_path, m.media_type, 'class="thumb"')}<button class="ghost danger" data-x="${m.id}">Remove</button></div>`).join('') || '<p class="empty">Nothing uploaded yet.</p>'}`);
    $$('[data-x]', d).forEach(x => x.onclick = async () => { await q(sb.from('event_media').delete().eq('id', x.dataset.x)); x.parentElement.remove(); });
  });
}

async function news(el) {
  const rows = await q(sb.from('news').select('*').order('created_at', { ascending: false }));
  el.innerHTML = `<form><label>Type<select name="category"><option>Pharmacy</option><option>College</option><option>Exam</option><option>Jobs</option></select></label>
    <label>Headline<input name="title" required minlength="3" maxlength="140"></label><label>Details<textarea name="body" rows="3"></textarea></label>
    <label>Source link (optional)<input type="url" name="link" placeholder="https://"></label><button class="btn">Send to all students</button></form>
    ${rows.map(n => `<div class="item"><small>${esc(n.category)}</small><b>${esc(n.title)}</b><div><button class="ghost danger" data-n="${n.id}">Delete</button></div></div>`).join('')}`;
  onSubmit($('form', el), async f => {
    await q(sb.from('news').insert({ category: f.category, title: f.title.trim(), body: f.body, link: f.link || null })); toast('Sent.'); draw();
  });
  $$('[data-n]', el).forEach(b => b.onclick = async () => { if (confirm('Delete this update?')) { await q(sb.from('news').delete().eq('id', b.dataset.n)); draw(); } });
}

const SOURCE = { post: ['posts', 'media_path', 'caption', 'media'], comment: ['comments', null, 'body'], checkin: ['checkins', 'media_path', 'caption', 'media'],
  message: ['messages', 'media_path', 'body', 'chat'], event_media: ['event_media', 'media_path', 'caption', 'media'] };
async function reports(el) {
  const rows = await q(sb.from('reports').select('*').order('created_at', { ascending: false }));
  const cards = await Promise.all(rows.map(async r => {
    const [table, path, text, bucket] = SOURCE[r.kind], x = (await q(sb.from(table).select('*').eq('id', r.target_id)))[0];
    const media = x && path && x[path] ? (bucket === 'chat' ? '<p class="muted">Attached file in a private chat.</p>' : mediaTag(bucket, x[path], x.media_type, 'class="thumb"')) : '';
    return `<div class="item"><b>Reported ${r.kind.replace('_', ' ')}</b> <small>${ago(r.created_at)} ago</small>${x ? `${media}<p>${esc(x[text])}</p>` : '<p class="muted">Already removed.</p>'}
      <div class="row">${x ? `<button class="ghost danger" data-rm="${r.id}">Remove content</button>` : ''}<button class="ghost" data-ok="${r.id}">Dismiss</button></div></div>`;
  }));
  el.innerHTML = cards.join('') || '<p class="empty">No reports to review.</p>';
  const done = async id => { await q(sb.from('reports').delete().eq('id', id)); draw(); };
  $$('[data-ok]', el).forEach(b => b.onclick = () => done(b.dataset.ok));
  $$('[data-rm]', el).forEach(b => b.onclick = async () => {
    const r = rows.find(x => x.id === b.dataset.rm); await q(sb.from(SOURCE[r.kind][0]).delete().eq('id', r.target_id)); done(r.id);
  });
}

async function group(el) {
  const g = (await q(sb.from('conversations').select('*').eq('is_all', true)))[0];
  const members = await q(sb.from('members').select('user_id').eq('conversation_id', g.id));
  const all = (await q(sb.rpc('admin_students'))).filter(s => s.status === 'approved');
  const inside = new Set(members.map(m => m.user_id));
  el.innerHTML = `<form><label>Group name<input name="name" value="${esc(g.name)}" required></label><label>Group picture<input type="file" name="pic" accept="image/*"></label>
    <label class="switch"><input type="checkbox" name="only" ${g.admins_only ? 'checked' : ''}> Only admins can send messages</label><button class="btn">Save group</button></form>
    <p class="muted">${inside.size} members</p>${all.map(s => `<div class="row item"><span class="grow">${esc(s.full_name)} <small>@${esc(s.username)}</small></span>
    ${s.id === me.id ? '' : `<button class="ghost ${inside.has(s.id) ? 'danger' : ''}" data-m="${s.id}">${inside.has(s.id) ? 'Remove' : 'Add back'}</button>`}</div>`).join('')}`;
  onSubmit($('form', el), async f => {
    const pic = f.pic?.size ? await upload('media', me.id, f.pic) : null;
    await q(sb.rpc('update_all_group', { p_name: f.name, p_admins_only: !!f.only, p_avatar: pic })); toast('Group saved.'); draw();
  });
  $$('[data-m]', el).forEach(b => b.onclick = async () => {
    const id = b.dataset.m;
    await q(inside.has(id) ? sb.rpc('remove_member', { p_conversation: g.id, p_user: id }) : sb.rpc('add_members', { p_conversation: g.id, p_users: [id] })); draw();
  });
}

async function start() {
  if (!sb) return app.innerHTML = '<p class="empty">Add your Supabase details to config.js first.</p>';
  const { data: { session } } = await sb.auth.getSession();
  if (session) me = (await q(sb.from('profiles').select('*').eq('id', session.user.id)))[0];
  if (me?.role !== 'admin' || me.status !== 'approved') return app.innerHTML = '<p class="empty">Admins only. <a href="index.html">Log in with an admin account</a>, then open this page again.</p>';
  draw();
}
start();
