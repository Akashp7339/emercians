let me = null, people = new Map(), route = [], live = null, pollers = [], renderId = 0;
const app = $('#app'), nav = $('#nav');

/* ---------- people ---------- */
async function getPeople(ids) {
  const miss = [...new Set(ids)].filter(i => i && !people.has(i));
  if (miss.length) (await q(sb.from('profiles').select('*').in('id', miss))).forEach(p => people.set(p.id, p));
}
const who = id => people.get(id) || { id, username: 'student', full_name: 'Student' };
const online = p => p.last_seen && Date.now() - new Date(p.last_seen) < 90000;
function avatar(p, cls = '') {
  const inner = p.avatar_path ? `<img data-src="media:${esc(p.avatar_path)}" alt="">` : `<b>${esc((p.full_name || p.name || '?')[0].toUpperCase())}</b>`;
  return `<span class="av ${cls} ${online(p) ? 'on' : ''}">${inner}</span>`;
}
const userLink = p => `<a href="#/u/${p.id}">${esc(p.username)}</a>`;
const following = async () => (await q(sb.from('follows').select('following').eq('follower', me.id))).map(r => r.following);

/* ---------- sign in, sign up, recovery ---------- */
function authShell(body) {
  nav.hidden = true;
  app.innerHTML = `<section class="auth"><div class="brand"><img class="crest" src="logo.png" alt="Ennam College of Pharmacy logo"><h1>Emercians</h1>
    <p>The private community of Ennam College of Pharmacy, Coimbatore.</p></div><div class="panel">${body}</div></section>`;
}
const field = (label, name, type = 'text', extra = '') => `<label>${label}<input name="${name}" type="${type}" required ${extra}></label>`;
function loginView() {
  authShell(`<h2>Log in</h2><form>${field('Username', 'u', 'text', 'autocomplete="username" autocapitalize="none"')}
    ${field('Password', 'p', 'password', 'autocomplete="current-password"')}<button class="btn">Login</button></form>
    <p class="links"><a href="#/forgot">Forgot Password</a><a href="#/signup">Create Account</a></p><p class="links"><a href="https://ennamcollegeofpharmacy.in/" target="_blank" rel="noopener">College website</a></p>`);
  onSubmit($('form'), async f => {
    const email = await q(sb.rpc('login_email', { p_username: f.u, p_password: f.p }));
    if (!email) return toast('Wrong username or password.');
    const { error } = await sb.auth.signInWithPassword({ email, password: f.p });
    if (error) return /confirm/i.test(error.message) ? (await sb.auth.resend({ type: 'signup', email }), otpView(email, 'signup')) : toast(error.message);
    await start();
  });
}
function signupView() {
  authShell(`<h2>Create account</h2><form>${field('Full Name', 'full_name', 'text', 'maxlength="60" minlength="2"')}
    ${field('Register Number', 'register_no', 'text', 'maxlength="30"')}
    ${field('Personal Gmail Address', 'email', 'email', 'placeholder="you@gmail.com" pattern=".+@gmail\\.com"')}
    ${field('Create Username', 'username', 'text', 'pattern="[a-z0-9_.]{3,20}" autocapitalize="none" title="3 to 20 small letters, numbers, dot or underscore"')}
    ${field('Create Password', 'password', 'password', 'minlength="8" autocomplete="new-password"')}
    ${field('Confirm Password', 'confirm', 'password', 'minlength="8" autocomplete="new-password"')}
    <button class="btn">Sign Up</button></form><p class="links"><a href="#/">I already have an account</a></p>`);
  onSubmit($('form'), async f => {
    if (f.password !== f.confirm) return toast('The two passwords do not match.');
    const problem = await q(sb.rpc('signup_check', { p_username: f.username, p_register: f.register_no }));
    if (problem) return toast(problem);
    const email = f.email.trim().toLowerCase();
    await q(sb.auth.signUp({ email, password: f.password, options: { data: { full_name: f.full_name, username: f.username, register_no: f.register_no } } }));
    otpView(email, 'signup');
  });
}
function otpView(email, type) {
  authShell(`<h2>${type === 'signup' ? 'Verify your Gmail' : 'Reset password'}</h2><p>Enter the code sent to ${esc(email)}. Check Spam too.</p>
    <form>${field('OTP code', 'token', 'text', 'inputmode="numeric" autocomplete="one-time-code"')}
    ${type === 'recovery' ? field('New password', 'password', 'password', 'minlength="8"') : ''}
    <button class="btn">${type === 'signup' ? 'Verify' : 'Save new password'}</button></form>
    <p class="links"><button type="button" id="again">Send the code again</button><a href="#/">Back to login</a></p>`);
  $('#again').onclick = async () => { await q(type === 'signup' ? sb.auth.resend({ type, email }) : sb.auth.resetPasswordForEmail(email)); toast('Code sent.'); };
  onSubmit($('form'), async f => {
    window.recovering = type === 'recovery';
    try {
      await q(sb.auth.verifyOtp({ email, token: f.token.trim(), type: type === 'signup' ? 'email' : 'recovery' }));
      if (type === 'recovery') { await q(sb.auth.updateUser({ password: f.password })); toast('Password changed.'); }
    } finally { window.recovering = false; }
    location.hash = '#/'; await start();
  });
}
function forgotView() {
  authShell(`<h2>Forgot Password</h2><form>${field('Your Gmail address', 'email', 'email')}<button class="btn">Send code</button></form><p class="links"><a href="#/">Back to login</a></p>`);
  onSubmit($('form'), async f => { await q(sb.auth.resetPasswordForEmail(f.email.trim())); otpView(f.email.trim(), 'recovery'); });
}
function waitingView() {
  const msg = { pending: ['Waiting for approval', 'Your Gmail is verified. An admin will check your register number and approve your account.'],
    rejected: ['Registration rejected', 'Contact your college admin if you think this is a mistake.'],
    suspended: ['Account suspended', 'Contact your college admin.'] }[me.status];
  authShell(`<h2>${msg[0]}</h2><p>${msg[1]}</p><button class="btn" id="re">Check again</button><p class="links"><button id="out">Log out</button></p>`);
  $('#re').onclick = start; $('#out').onclick = logout;
}
async function logout() { await sb.auth.signOut(); me = null; people.clear(); urlCache.clear(); stopLive(); location.hash = '#/'; loginView(); }

/* ---------- shell ---------- */
function page(title, html, actions = '', back = false) {
  app.innerHTML = `<header class="top">${back ? `<button class="iconbtn" onclick="history.back()" aria-label="Back">${icon('back')}</button>` : ''}
    ${title === 'Emercians' ? '<img class="mark" src="logo.png" alt="">' : ''}<h1 class="${title === 'Emercians' ? 'word' : ''}">${esc(title)}</h1><div class="actions">${actions}</div></header><div class="page">${html}</div>`;
  hydrate(app); scrollTo(0, 0);
}
function drawNav() {
  const tabs = [['', 'home', 'Home'], ['checkins', 'check', 'Check-ins'], ['create', 'plus', 'Create'], ['events', 'event', 'Events'], ['messages', 'chat', 'Messages'], ['profile', 'user', 'Profile']];
  const cur = { u: 'profile', chat: 'messages', event: 'events', post: '', college: '', news: '' }[route[0]] ?? route[0] ?? '';
  nav.hidden = route[0] === 'chat';
  nav.innerHTML = tabs.map(([r, i, l]) => `<a href="#/${r}" class="${r === cur ? 'active' : ''} ${r === 'create' ? 'make' : ''}" ${r === 'create' ? 'data-create' : ''}>${icon(i)}<span>${l}</span>${r === 'messages' ? '<em id="unread" hidden></em>' : ''}</a>`).join('');
  $('[data-create]', nav).onclick = e => { e.preventDefault(); createSheet(); };
  updateUnread();
}
async function updateUnread() {
  const n = (await q(sb.rpc('my_chats'))).reduce((s, c) => s + Number(c.unread), 0), el = $('#unread');
  if (el) { el.hidden = !n; el.textContent = n > 99 ? '99+' : n; }
}

/* ---------- check-ins ---------- */
async function loadCheckins() {
  const rows = await q(sb.from('checkins').select('*').order('created_at', { ascending: true }));
  const fol = await following();
  const live_ = rows.filter(c => (c.author === me.id || fol.includes(c.author)) && (!c.expires_at || new Date(c.expires_at) > new Date()));
  await getPeople(live_.map(c => c.author));
  const by = new Map(); live_.forEach(c => (by.get(c.author) || by.set(c.author, []).get(c.author)).push(c));
  return by;
}
function strip(by) {
  const mine = by.get(me.id);
  return `<div class="strip"><div class="ci"><button class="ring ${mine ? 'live' : ''}" data-ci="${mine ? me.id : ''}">${avatar(me)}</button>
    <button class="plus" data-add aria-label="Add check-in">${icon('plus')}</button><span>Your Check-in</span></div>
    ${[...by].filter(([id]) => id !== me.id).map(([id]) => `<div class="ci"><button class="ring live" data-ci="${id}">${avatar(who(id))}</button><span>${esc(who(id).username)}</span></div>`).join('')}</div>`;
}
function bindCheckins(by) {
  $$('[data-add]').forEach(b => b.onclick = () => composer('checkin'));
  $$('[data-ci]').forEach(b => b.onclick = () => b.dataset.ci ? viewer(by.get(b.dataset.ci)) : composer('checkin'));
}
async function viewer(list, i = 0) {
  if (!list?.[i]) return;
  const c = list[i], p = who(c.author);
  const d = sheet(`<div class="bars">${list.map((_, k) => `<i class="${k <= i ? 'f' : ''}"></i>`).join('')}</div>
    <div class="row">${avatar(p)}<b>${esc(p.username)}</b><small>${ago(c.created_at)}</small></div>
    <div class="story">${mediaTag('media', c.media_path, c.media_type, 'autoplay')}</div><p>${esc(c.caption)}</p>
    ${c.music_path ? `<p class="music">${icon('music')} ${esc(c.music_title)}</p><audio data-src="media:${esc(c.music_path)}" autoplay loop controls></audio>` : ''}
    <div class="row between"><button class="ghost" data-prev ${i ? '' : 'disabled'}>Previous</button>
    ${c.author === me.id ? '<button class="ghost danger" data-del>Delete</button>' : '<button class="ghost" data-report>Report</button>'}
    <button class="ghost" data-next>${i < list.length - 1 ? 'Next' : 'Done'}</button></div>`);
  d.classList.add('dark');
  $('[data-next]', d).onclick = () => { d.close(); viewer(list, i + 1); };
  $('[data-prev]', d).onclick = () => { d.close(); viewer(list, i - 1); };
  $('[data-del]', d)?.addEventListener('click', async () => { await q(sb.from('checkins').delete().eq('id', c.id)); d.close(); render(); });
  $('[data-report]', d)?.addEventListener('click', () => report('checkin', c.id));
}
async function report(kind, id) {
  if (!confirm('Report this to the admin?')) return;
  await q(sb.from('reports').insert({ kind, target_id: id })); toast('Reported. An admin will review it.');
}
async function checkinsView(t) {
  const by = await loadCheckins(); if (t !== renderId) return;
  page('Check-ins', `${strip(by)}<div class="grid tall">${[...by].flatMap(([id, l]) => l.map((c, i) => `<button class="tile" data-open="${id}:${i}">${mediaTag('media', c.media_path, c.media_type).replace('controls', 'muted')}<span>${esc(who(id).username)}, ${ago(c.created_at)}</span></button>`)).join('')}</div>
    ${by.size ? '' : '<p class="empty">No Check-ins yet. Add yours, or follow friends to see theirs.</p>'}`);
  bindCheckins(by);
  $$('[data-open]').forEach(b => b.onclick = () => { const [id, i] = b.dataset.open.split(':'); viewer(by.get(id), +i); });
}

/* ---------- create ---------- */
function createSheet() {
  const d = sheet(`<h2>Create</h2><button class="btn" data-k="post">New post</button><button class="btn alt" data-k="checkin">New Check-in</button><button class="btn line" data-k="group">New group</button>`);
  $$('[data-k]', d).forEach(b => b.onclick = () => { d.close(); b.dataset.k === 'group' ? groupSheet() : composer(b.dataset.k); });
}
function composer(kind) {
  const d = sheet(`<h2>${kind === 'post' ? 'New post' : 'New Check-in'}</h2><form>
    <label>Photo or video<input type="file" name="file" accept="image/*,video/*" required></label><div class="preview"></div>
    <label>Caption<textarea name="caption" maxlength="${kind === 'post' ? 2000 : 300}" rows="2"></textarea></label>
    <label>Music (optional, choose an audio file)<input type="file" name="music" accept="audio/*"></label>
    ${kind === 'checkin' ? '<label class="switch"><input type="checkbox" name="day" checked> Disappear after 24 hours</label>' : ''}
    <button class="btn">Share</button></form>`);
  $('[name=file]', d).onchange = e => { const f = e.target.files[0]; if (!f) return; const u = URL.createObjectURL(f);
    $('.preview', d).innerHTML = kindOf(f) === 'video' ? `<video src="${u}" controls playsinline></video>` : `<img src="${u}" alt="Selected photo">`; };
  onSubmit($('form', d), async (f) => {
    const row = { media_path: await upload('media', me.id, f.file), media_type: kindOf(f.file), caption: f.caption };
    if (f.music?.size) { row.music_path = await upload('media', me.id, f.music); row.music_title = f.music.name.replace(/\.[^.]+$/, ''); }
    if (kind === 'checkin') row.expires_at = f.day ? new Date(Date.now() + 864e5).toISOString() : null;
    await q(sb.from(kind === 'post' ? 'posts' : 'checkins').insert(row));
    d.close(); toast('Shared.'); render();
  });
}

/* ---------- posts ---------- */
async function postCards(posts) {
  if (!posts.length) return '';
  const ids = posts.map(p => p.id);
  const [likes, saves, comments] = await Promise.all(['likes', 'saves', 'comments'].map(t => q(sb.from(t).select('*').in('post_id', ids))));
  await getPeople(posts.map(p => p.author));
  return posts.map(p => {
    const u = who(p.author), mine = likes.some(l => l.post_id === p.id && l.user_id === me.id);
    const nl = likes.filter(l => l.post_id === p.id).length, nc = comments.filter(c => c.post_id === p.id).length;
    return `<article class="post" data-id="${p.id}"><div class="row">${avatar(u)}<div class="grow"><b>${userLink(u)}</b><small>${ago(p.created_at)}</small></div>
      <button class="iconbtn" data-a="menu" aria-label="More options">${icon('more')}</button></div>
      <div class="media">${mediaTag('media', p.media_path, p.media_type)}</div>
      ${p.music_path ? `<button class="music" data-a="music">${icon('music')} <span>${esc(p.music_title)}</span></button>` : ''}
      <div class="row acts"><button class="iconbtn like ${mine ? 'on' : ''}" data-a="like" aria-label="Like" aria-pressed="${mine}">${icon('heart')}</button>
      <button class="iconbtn" data-a="comment" aria-label="Comment">${icon('chat')}</button><button class="iconbtn" data-a="share" aria-label="Share">${icon('share')}</button>
      <button class="iconbtn" data-a="down" aria-label="Download">${icon('down')}</button><span class="grow"></span>
      <button class="iconbtn save ${saves.some(s => s.post_id === p.id) ? 'on' : ''}" data-a="save" aria-label="Save">${icon('save')}</button></div>
      <p><b class="count">${nl}</b> ${nl === 1 ? 'like' : 'likes'}</p>${p.caption ? `<p><b>${esc(u.username)}</b> ${esc(p.caption)}</p>` : ''}
      <button class="muted" data-a="comment">${nc ? `View ${nc} comment${nc > 1 ? 's' : ''}` : 'Add a comment'}</button></article>`;
  }).join('');
}
let player = null;
function bindPosts(posts) {
  $$('.post').forEach(el => {
    const p = posts.find(x => x.id === el.dataset.id);
    el.onclick = async e => {
      const b = e.target.closest('[data-a]'); if (!b) return;
      const a = b.dataset.a;
      if (a === 'like' || a === 'save') {
        const on = !b.classList.contains('on'), t = a + 's';
        await q(on ? sb.from(t).insert({ post_id: p.id, user_id: me.id }) : sb.from(t).delete().eq('post_id', p.id).eq('user_id', me.id));
        b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
        if (a === 'like') { const c = $('.count', el); c.textContent = +c.textContent + (on ? 1 : -1); }
      }
      if (a === 'comment') commentsSheet(p);
      if (a === 'music') {
        const url = await signed('media', p.music_path);
        if (player?.src === url && !player.paused) return player.pause();
        player?.pause(); player = new Audio(url); player.play();
      }
      if (a === 'down') { const l = document.createElement('a'); l.href = await signed('media', p.media_path, { download: true }); l.click(); }
      if (a === 'share') {
        const url = `${location.origin}${location.pathname}#/post/${p.id}`;
        if (navigator.share) navigator.share({ title: 'Emercians', url }).catch(() => {});
        else { await navigator.clipboard.writeText(url); toast('Link copied. Only Emercians members can open it.'); }
      }
      if (a === 'menu') {
        const own = p.author === me.id, d = sheet(`<button class="btn line">${own ? 'Delete post' : 'Report post'}</button>`);
        $('.btn', d).onclick = async () => { d.close(); if (!own) return report('post', p.id);
          if (confirm('Delete this post?')) { await q(sb.from('posts').delete().eq('id', p.id)); await sb.storage.from('media').remove([p.media_path]); render(); } };
      }
    };
  });
}
async function commentsSheet(post) {
  const d = sheet(`<h2>Comments</h2><div class="list"></div><form class="inline"><input name="body" placeholder="Write a comment" maxlength="500" required aria-label="Comment"><button class="btn">Post</button></form>`);
  const load = async () => {
    const rows = await q(sb.from('comments').select('*').eq('post_id', post.id).order('created_at'));
    await getPeople(rows.map(r => r.author));
    $('.list', d).innerHTML = rows.map(c => `<div class="row">${avatar(who(c.author))}<p class="grow"><b>${esc(who(c.author).username)}</b> ${esc(c.body)}</p>
      <button class="muted" data-c="${c.id}" data-own="${c.author === me.id}">${c.author === me.id ? 'Delete' : 'Report'}</button></div>`).join('') || '<p class="empty">No comments yet.</p>';
    hydrate(d);
    $$('[data-c]', d).forEach(b => b.onclick = async () => { if (b.dataset.own !== 'true') return report('comment', b.dataset.c); await q(sb.from('comments').delete().eq('id', b.dataset.c)); load(); });
  };
  onSubmit($('form', d), async (f, form) => { await q(sb.from('comments').insert({ post_id: post.id, body: f.body.trim() })); form.reset(); await load(); });
  load();
}
const headerActions = () => `<a class="iconbtn" href="#/college" aria-label="Our College">${icon('college')}</a><a class="iconbtn" href="#/search" aria-label="Find students">${icon('search')}</a><a class="iconbtn" href="#/notifications" aria-label="Notifications">${icon('bell')}</a>`;
async function homeView(t) {
  const [by, fol] = await Promise.all([loadCheckins(), following()]);
  const posts = await q(sb.from('posts').select('*').in('author', [me.id, ...fol]).order('created_at', { ascending: false }).limit(30));
  const cards = await postCards(posts);
  const latest = await q(sb.from('news').select('title').order('created_at', { ascending: false }).limit(1)); if (t !== renderId) return;
  page('Emercians', `${strip(by)}<a class="newsbar" href="#/news">${icon('bell')}<span class="grow"><b>News and Updates</b><small>${esc(latest[0]?.title || 'Pharmacy news and college alerts')}</small></span></a><div class="feed">${cards || '<p class="empty">Your feed is quiet. <a href="#/search">Find friends to follow</a>, or share the first post.</p>'}</div>`, headerActions());
  bindCheckins(by); bindPosts(posts);
}
async function postView(t) {
  const posts = await q(sb.from('posts').select('*').eq('id', route[1])), cards = await postCards(posts); if (t !== renderId) return;
  page('Post', `<div class="feed">${cards || '<p class="empty">This post was removed.</p>'}</div>`, '', true); bindPosts(posts);
}

/* ---------- people, notifications, profiles ---------- */
async function searchView(t) {
  const all = await q(sb.from('profiles').select('*').eq('status', 'approved').neq('id', me.id).order('full_name'));
  all.forEach(p => people.set(p.id, p)); if (t !== renderId) return;
  page('Find students', `<input id="s" type="search" placeholder="Search name or username" aria-label="Search"><div class="list"></div>`, '', true);
  const draw = v => { $('.list').innerHTML = all.filter(p => (p.full_name + ' ' + p.username).toLowerCase().includes(v.toLowerCase())).slice(0, 80)
    .map(p => `<a class="row item" href="#/u/${p.id}">${avatar(p)}<div><b>${esc(p.full_name)}</b><small>@${esc(p.username)}</small></div></a>`).join('') || '<p class="empty">No students found.</p>'; hydrate(); };
  $('#s').oninput = e => draw(e.target.value); draw('');
}
const NOTE = { news: 'New pharmacy or college update', follow: 'started following you', like: 'liked your post', comment: 'commented on your post', event: 'A new college event was added', approved: 'Your account was approved. Welcome!' };
async function notificationsView(t) {
  const rows = await q(sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(50));
  await getPeople(rows.map(r => r.actor_id)); if (t !== renderId) return;
  const link = n => n.kind === 'follow' ? `#/u/${n.actor_id}` : n.kind === 'news' ? '#/news' : n.kind === 'event' ? `#/event/${n.ref_id}` : n.ref_id ? `#/post/${n.ref_id}` : '#/';
  page('Notifications', `${window.Notification && Notification.permission === 'default' ? '<button class="btn line" id="allow">Turn on alerts</button>' : ''}
    <div class="list">${rows.map(n => `<a class="row item ${n.read ? '' : 'new'}" href="${link(n)}">${n.actor_id ? `${avatar(who(n.actor_id))}<p class="grow"><b>${esc(who(n.actor_id).username)}</b> ${NOTE[n.kind]}</p>` : `<p class="grow">${NOTE[n.kind]}</p>`}<small>${ago(n.created_at)}</small></a>`).join('') || '<p class="empty">Nothing new.</p>'}</div>`, '', true);
  $('#allow')?.addEventListener('click', async () => { await Notification.requestPermission(); render(); });
  await sb.from('notifications').update({ read: true }).eq('user_id', me.id);
}
async function profileView(t) {
  const id = route[0] === 'u' ? route[1] : me.id, own = id === me.id;
  const p = (await q(sb.from('profiles').select('*').eq('id', id)))[0];
  if (!p) return page('Profile', '<p class="empty">This student is not available.</p>', '', true);
  people.set(id, p); if (own) me = p;
  const [posts, followers, follows] = await Promise.all([
    q(sb.from('posts').select('*').eq('author', id).order('created_at', { ascending: false })),
    q(sb.from('follows').select('follower').eq('following', id)), q(sb.from('follows').select('following').eq('follower', id))]);
  const isF = followers.some(f => f.follower === me.id); if (t !== renderId) return;
  page(p.username, `<div class="prof">${avatar(p, 'big')}<div class="stats"><div><b>${posts.length}</b>Posts</div><button data-l="followers"><b>${followers.length}</b>Followers</button><button data-l="following"><b>${follows.length}</b>Following</button></div></div>
    <h2>${esc(p.full_name)}</h2><p class="muted">Register No. ${esc(p.register_no)}</p><p class="bio">${esc(p.bio)}</p>
    <div class="row">${own ? '<button class="btn line grow" id="edit">Edit Profile</button><button class="btn line grow" id="saved">Saved</button>'
      : `<button class="btn grow ${isF ? 'line' : ''}" id="follow">${isF ? 'Following' : 'Follow'}</button><button class="btn line grow" id="msg">Message</button>`}</div>
    <div class="grid">${posts.map(x => `<a class="tile" href="#/post/${x.id}">${mediaTag('media', x.media_path, x.media_type).replace('controls', 'muted')}</a>`).join('')}</div>
    ${posts.length ? '' : '<p class="empty">No posts yet.</p>'}`, own ? `<button class="iconbtn" id="set" aria-label="Settings">${icon('more')}</button>` : '', !own);
  $('#follow')?.addEventListener('click', async () => { await q(isF ? sb.from('follows').delete().eq('follower', me.id).eq('following', id) : sb.from('follows').insert({ follower: me.id, following: id })); render(); });
  $('#msg')?.addEventListener('click', async () => location.hash = '#/chat/' + await q(sb.rpc('start_dm', { p_other: id })));
  $('#edit')?.addEventListener('click', editProfile);
  $('#saved')?.addEventListener('click', () => location.hash = '#/saved');
  $('#set')?.addEventListener('click', settings);
  $$('[data-l]').forEach(b => b.onclick = async () => {
    const ids = b.dataset.l === 'followers' ? followers.map(f => f.follower) : follows.map(f => f.following); await getPeople(ids);
    const d = sheet(`<h2>${b.dataset.l === 'followers' ? 'Followers' : 'Following'}</h2>${ids.map(i => `<a class="row item" href="#/u/${i}">${avatar(who(i))}<b>${esc(who(i).username)}</b></a>`).join('') || '<p class="empty">No one yet.</p>'}`);
    d.onclick = e => e.target.closest('a') && d.close();
  });
}
function editProfile() {
  const d = sheet(`<h2>Edit Profile</h2><form><label>Profile picture<input type="file" name="pic" accept="image/*"></label>
    <label>Full name<input name="full_name" value="${esc(me.full_name)}" required maxlength="60" minlength="2"></label>
    <label>Bio<textarea name="bio" maxlength="200" rows="3">${esc(me.bio)}</textarea></label><button class="btn">Save changes</button></form>`);
  onSubmit($('form', d), async f => {
    const patch = { full_name: f.full_name.trim(), bio: f.bio };
    if (f.pic?.size) patch.avatar_path = await upload('media', me.id, f.pic);
    await q(sb.from('profiles').update(patch).eq('id', me.id)); Object.assign(me, patch); people.set(me.id, me); d.close(); render();
  });
}
function settings() {
  const d = sheet(`<h2>Settings</h2><form>${field('New password', 'password', 'password', 'minlength="8" autocomplete="new-password"')}<button class="btn line">Change password</button></form>
    ${me.role === 'admin' ? '<a class="btn line" href="admin.html">Open admin panel</a>' : ''}<button class="btn" id="out">Logout</button>`);
  onSubmit($('form', d), async (f, form) => { await q(sb.auth.updateUser({ password: f.password })); form.reset(); toast('Password changed.'); });
  $('#out', d).onclick = () => { d.close(); logout(); };
}
async function savedView(t) {
  const ids = (await q(sb.from('saves').select('post_id').eq('user_id', me.id))).map(s => s.post_id);
  const posts = await q(sb.from('posts').select('*').in('id', ids).order('created_at', { ascending: false })), cards = await postCards(posts); if (t !== renderId) return;
  page('Saved', `<div class="feed">${cards || '<p class="empty">Posts you save appear here.</p>'}</div>`, '', true); bindPosts(posts);
}

/* ---------- our college (details from ennamcollegeofpharmacy.in) ---------- */
const SITE = 'https://ennamcollegeofpharmacy.in/';
const ext = (url, label, cls = 'row item') => `<a class="${cls}" href="${url}" target="_blank" rel="noopener">${label}</a>`;
function collegeView() {
  const links = [['about', 'About Us'], ['academics', 'Academics'], ['departments', 'Departments'], ['admissions', 'Admissions'], ['facilities', 'Facilities'],
    ['student-corner', 'Student Life'], ['research', 'Research and Development'], ['gallery', 'Gallery'], ['contact', 'Contact Us']];
  page('Our College', `<div class="college"><img class="crest" src="logo.png" alt="College logo"><h2>Ennam College of Pharmacy</h2><p class="muted">Kinathukadavu, Coimbatore</p>
    ${ext(SITE, 'Visit college website', 'btn')}
    <dl><dt>Established</dt><dd>2023, Ennam Educational Trust</dd>
    <dt>Affiliated to</dt><dd>The Tamil Nadu Dr. M.G.R. Medical University, Chennai</dd>
    <dt>Approved by</dt><dd>Pharmacy Council of India and Government of Tamil Nadu</dd>
    <dt>Course</dt><dd>B.Pharm, 4 years, 60 seats</dd>
    <dt>Departments</dt><dd>Pharmaceutics, Pharmaceutical Chemistry, Pharmacology, Pharmacognosy</dd>
    <dt>Address</dt><dd>Solvampalayam Village, Elur Pirivu, Pollachi Main Road, Kinathukadavu, Coimbatore 641032</dd>
    <dt>Phone</dt><dd>${['97877 71111', '98940 56890', '93632 11111'].map(n => `<a href="tel:+91${n.replace(' ', '')}">+91 ${n}</a>`).join('<br>')}</dd>
    <dt>Email</dt><dd><a href="mailto:ennamcollegeofpharmacy@gmail.com">ennamcollegeofpharmacy@gmail.com</a></dd></dl>
    <h2>Website pages</h2><div class="list">${links.map(([u, l]) => ext(SITE + u + '.html', l)).join('')}</div></div>`, '', true);
}

/* ---------- news and updates, posted by admins ---------- */
const canAlert = () => window.Notification && Notification.permission === 'default';
async function newsView(t) {
  const rows = await q(sb.from('news').select('*').order('created_at', { ascending: false }).limit(50)); if (t !== renderId) return;
  page('News and Updates', `${canAlert() ? '<button class="btn" id="allow">Turn on news alerts</button>' : ''}
    ${rows.map(n => `<article class="news"><small>${esc(n.category)}, ${ago(n.created_at)}</small><h2>${esc(n.title)}</h2><p>${esc(n.body)}</p>
      ${/^https?:\/\//i.test(n.link || '') ? `<a href="${esc(n.link)}" target="_blank" rel="noopener">Read more</a>` : ''}</article>`).join('') || '<p class="empty">No news yet.</p>'}`, '', true);
  $('#allow')?.addEventListener('click', async () => { await Notification.requestPermission(); render(); });
}

/* ---------- events (starts empty on purpose) ---------- */
async function eventsView(t) {
  const ev = await q(sb.from('events').select('*').order('created_at', { ascending: false })); if (t !== renderId) return;
  page('Events', ev.map(e => `<a class="event" href="#/event/${e.id}"><img class="cover" data-src="media:${esc(e.cover_path)}" alt=""><div class="row"><img class="logo" data-src="media:${esc(e.logo_path)}" alt=""><div><b>${esc(e.title)}</b><small>${e.event_date ? new Date(e.event_date).toLocaleDateString('en-IN', { dateStyle: 'medium' }) : ''}</small></div></div></a>`).join(''));
}
async function eventView(t) {
  const e = (await q(sb.from('events').select('*').eq('id', route[1])))[0];
  if (!e) return page('Event', '<p class="empty">This event was removed.</p>', '', true);
  const items = await q(sb.from('event_media').select('*').eq('event_id', e.id).order('created_at', { ascending: false }));
  await getPeople(items.map(i => i.uploader)); if (t !== renderId) return;
  page(e.title, `<div class="event open"><img class="cover" data-src="media:${esc(e.cover_path)}" alt=""><div class="row"><img class="logo" data-src="media:${esc(e.logo_path)}" alt=""><div><b>${esc(e.title)}</b><small>${esc(e.description)}</small></div></div></div>
    <label class="btn">Upload photos or videos<input type="file" id="up" accept="image/*,video/*" multiple hidden></label>
    <div class="grid">${items.map((m, i) => `<button class="tile" data-m="${i}">${mediaTag('media', m.media_path, m.media_type).replace('controls', 'muted')}</button>`).join('')}</div>
    ${items.length ? '' : '<p class="empty">No photos or videos in this gallery yet.</p>'}`, '', true);
  $('#up').onchange = async ev => {
    const files = [...ev.target.files]; toast(`Uploading ${files.length} file${files.length > 1 ? 's' : ''}…`);
    for (const f of files) await q(sb.from('event_media').insert({ event_id: e.id, media_path: await upload('media', me.id, f), media_type: kindOf(f) }));
    render();
  };
  $$('[data-m]').forEach(b => b.onclick = () => {
    const m = items[b.dataset.m], own = m.uploader === me.id;
    const d = sheet(`<div class="story">${mediaTag('media', m.media_path, m.media_type)}</div><p>Added by <b>${esc(who(m.uploader).username)}</b></p>
      <div class="row between"><button class="ghost" data-dl>Download</button><button class="ghost" data-x>${own ? 'Delete' : 'Report'}</button></div>`);
    $('[data-dl]', d).onclick = async () => { const l = document.createElement('a'); l.href = await signed('media', m.media_path, { download: true }); l.click(); };
    $('[data-x]', d).onclick = async () => { if (!own) return report('event_media', m.id); await q(sb.from('event_media').delete().eq('id', m.id)); d.close(); render(); };
  });
}

/* ---------- messages ---------- */
async function chats() {
  const list = await q(sb.rpc('my_chats'));
  const ids = list.map(c => c.other_id).filter(Boolean); ids.forEach(i => people.delete(i)); await getPeople(ids);
  return list;
}
const chatFace = c => c.is_group ? { name: c.name, avatar_path: c.avatar_path } : who(c.other_id);
const chatName = c => c.is_group ? c.name : who(c.other_id).full_name;
async function messagesView(t) {
  const list = await chats(); if (t !== renderId) return;
  const shown = list.filter(c => c.is_group || c.last_at && (c.last_body || c.last_type));
  page('Messages', `<div class="list">${shown.map(c => `<a class="row item" href="#/chat/${c.id}">${avatar(chatFace(c))}<div class="grow"><b>${esc(chatName(c))}</b><small>${esc(c.last_body || (c.last_type ? 'Sent a ' + ({ image: 'photo', video: 'video', audio: 'voice message' })[c.last_type] : 'No messages yet'))}</small></div>${+c.unread ? `<em>${c.unread}</em>` : ''}</a>`).join('') || '<p class="empty">No chats yet. Start one with the search button above.</p>'}</div>`,
    `<a class="iconbtn" href="#/search" aria-label="New chat">${icon('search')}</a><button class="iconbtn" id="ng" aria-label="New group">${icon('plus')}</button>`);
  $('#ng').onclick = groupSheet;
}
async function studentPicker(exclude = []) {
  const all = (await q(sb.from('profiles').select('*').eq('status', 'approved').neq('id', me.id).order('full_name'))).filter(p => !exclude.includes(p.id));
  return `<div class="picker">${all.map(p => `<label class="row"><input type="checkbox" value="${p.id}"><span class="grow">${esc(p.full_name)} <small>@${esc(p.username)}</small></span></label>`).join('') || '<p class="empty">No one else to add.</p>'}</div>`;
}
const picked = d => $$('.picker input:checked', d).map(i => i.value);
async function groupSheet() {
  const d = sheet(`<h2>New group</h2><form><label>Group name<input name="name" required maxlength="50"></label><label>Group picture<input type="file" name="pic" accept="image/*"></label>${await studentPicker()}<button class="btn">Create group</button></form>`);
  onSubmit($('form', d), async f => {
    const pic = f.pic?.size ? await upload('media', me.id, f.pic) : null;
    const id = await q(sb.rpc('create_group', { p_name: f.name, p_users: picked(d), p_avatar: pic })); d.close(); location.hash = '#/chat/' + id;
  });
}
async function groupInfo(c) {
  const rows = await q(sb.from('members').select('user_id').eq('conversation_id', c.id)); await getPeople(rows.map(r => r.user_id));
  const boss = c.is_all ? me.role === 'admin' : c.created_by === me.id;
  const d = sheet(`<h2>${esc(c.name)}</h2><p class="muted">${rows.length} members</p>
    ${rows.map(r => `<div class="row">${avatar(who(r.user_id))}<span class="grow">${esc(who(r.user_id).full_name)}</span>${boss && r.user_id !== me.id ? `<button class="muted" data-rm="${r.user_id}">Remove</button>` : ''}</div>`).join('')}
    ${boss ? '<button class="btn" id="add">Add members</button>' : ''}${!c.is_all && !boss ? '<button class="btn line" id="leave">Leave group</button>' : ''}`);
  $$('[data-rm]', d).forEach(b => b.onclick = async () => { await q(sb.rpc('remove_member', { p_conversation: c.id, p_user: b.dataset.rm })); d.close(); groupInfo(c); });
  $('#leave', d)?.addEventListener('click', async () => { await q(sb.rpc('remove_member', { p_conversation: c.id, p_user: me.id })); d.close(); location.hash = '#/messages'; });
  $('#add', d)?.addEventListener('click', async () => {
    d.close(); const a = sheet(`<h2>Add members</h2>${await studentPicker(rows.map(r => r.user_id))}<button class="btn">Add</button>`);
    $('.btn', a).onclick = async () => { await q(sb.rpc('add_members', { p_conversation: c.id, p_users: picked(a) })); a.close(); toast('Members added.'); };
  });
}
let openChat = null;
async function chatView(t) {
  const c = (await chats()).find(x => x.id === route[1]);
  if (!c) return page('Chat', '<p class="empty">You are not in this chat.</p>', '', true);
  if (t !== renderId) return;
  const p = chatFace(c), locked = c.admins_only && me.role !== 'admin';
  page(chatName(c), `<p class="status">${c.is_group ? 'Group chat' : online(p) ? 'Online' : p.last_seen ? `Last seen ${ago(p.last_seen)}` : 'Offline'}</p><div id="msgs"></div>
    ${locked ? '<p class="empty composer">Only admins can post in this group right now.</p>' : `<form class="composer"><label class="iconbtn" aria-label="Send photo or video">${icon('clip')}<input type="file" id="att" accept="image/*,video/*" hidden></label>
    <input name="body" placeholder="Message" autocomplete="off" maxlength="4000" aria-label="Message"><button type="button" class="iconbtn" id="mic" aria-label="Record voice message">${icon('mic')}</button><button class="iconbtn solid" aria-label="Send">${icon('send')}</button></form>`}`,
    c.is_group ? `<button class="iconbtn" id="info" aria-label="Group info">${icon('more')}</button>`
      : `<button class="iconbtn" id="ac" aria-label="Audio call">${icon('phone')}</button><button class="iconbtn" id="vc" aria-label="Video call">${icon('video')}</button>`, true);
  openChat = c; await loadMessages();
  $('#info')?.addEventListener('click', () => groupInfo(c));
  $('#ac')?.addEventListener('click', () => startCall(c.other_id, false));
  $('#vc')?.addEventListener('click', () => startCall(c.other_id, true));
  if (locked) return;
  const send = async row => { await q(sb.from('messages').insert({ conversation_id: c.id, ...row })); await loadMessages(); };
  const sendFile = async f => send({ media_path: await upload('chat', `${c.id}/${me.id}`, f), media_type: kindOf(f) });
  onSubmit($('form.composer'), async (f, form) => { if (!f.body.trim()) return; await send({ body: f.body.trim() }); form.reset(); });
  $('#att').onchange = e => e.target.files[0] && sendFile(e.target.files[0]);
  let rec;
  $('#mic').onclick = async e => {
    const b = e.currentTarget;
    if (rec?.state === 'recording') return rec.stop();
    let stream; try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); } catch { return toast('Allow microphone access to record.'); }
    const parts = []; rec = new MediaRecorder(stream);
    rec.ondataavailable = x => parts.push(x.data);
    rec.onstop = () => { stream.getTracks().forEach(x => x.stop()); b.classList.remove('rec');
      const type = rec.mimeType.split(';')[0]; if (openChat?.id === c.id) sendFile(new File(parts, 'voice.' + (type.includes('mp4') ? 'm4a' : 'webm'), { type: type.replace('video', 'audio') })); };
    rec.start(); b.classList.add('rec'); toast('Recording. Tap the mic again to send.');
  };
}
async function loadMessages() {
  const c = openChat, box = $('#msgs'); if (!c || !box) return;
  const rows = (await q(sb.from('messages').select('*').eq('conversation_id', c.id).order('created_at', { ascending: false }).limit(100))).reverse();
  await getPeople(rows.map(r => r.sender_id));
  box.innerHTML = rows.map(m => `<div class="msg ${m.sender_id === me.id ? 'mine' : ''}" data-m="${m.id}">${c.is_group && m.sender_id !== me.id ? `<b>${esc(who(m.sender_id).username)}</b>` : ''}
    ${m.media_path ? mediaTag('chat', m.media_path, m.media_type) : ''}${m.body ? `<span>${esc(m.body)}</span>` : ''}<small>${new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</small></div>`).join('') || '<p class="empty">Say hello.</p>';
  hydrate(box); scrollTo(0, document.body.scrollHeight);
  $$('.msg', box).forEach(el => el.ondblclick = async () => {
    const m = rows.find(r => r.id === el.dataset.m);
    if (m.sender_id !== me.id) return report('message', m.id);
    if (confirm('Delete this message?')) { await q(sb.from('messages').delete().eq('id', m.id)); loadMessages(); }
  });
  await q(sb.rpc('mark_read', { p_conversation: c.id }));
}

/* ---------- audio and video calls (WebRTC) ---------- */
let call = null;
const signal = (to, kind, payload = null) => q(sb.from('call_signals').insert({ to_user: to, kind, payload }));
function callScreen(other, video, incoming) {
  const d = document.createElement('dialog'); d.className = 'call';
  d.innerHTML = `<video id="remote" autoplay playsinline></video><video id="local" autoplay playsinline muted></video>
    <div class="who">${avatar(who(other), 'big')}<h2>${esc(who(other).full_name)}</h2><p id="cs">${incoming ? `Incoming ${video ? 'video' : 'audio'} call` : 'Calling…'}</p></div>
    <div class="row">${incoming ? '<button class="btn" id="ans">Answer</button>' : ''}<button class="btn end" id="end">${incoming ? 'Decline' : 'End call'}</button></div>`;
  document.body.append(d); d.showModal(); hydrate(d);
  d.oncancel = e => e.preventDefault();
  $('#end', d).onclick = () => endCall(true);
  return d;
}
async function connect() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: call.video });
  const pc = new RTCPeerConnection({ iceServers: CFG.iceServers });
  call.pc = pc; call.stream = stream;
  stream.getTracks().forEach(x => pc.addTrack(x, stream));
  $('#local', call.el).srcObject = stream;
  pc.ontrack = e => $('#remote', call.el).srcObject = e.streams[0];
  pc.onicecandidate = e => e.candidate && signal(call.other, 'ice', e.candidate.toJSON());
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') $('#cs', call.el).textContent = 'Connected';
    if (pc.connectionState === 'failed') { toast('Call could not connect on this network.'); endCall(true); }
  };
}
async function flushIce() { for (const c of call.ice.splice(0)) await call.pc.addIceCandidate(c); }
async function startCall(other, video) {
  if (call) return;
  call = { other, video, ice: [], el: callScreen(other, video, false) };
  try { await connect(); const o = await call.pc.createOffer(); await call.pc.setLocalDescription(o); await signal(other, 'offer', { sdp: o.sdp, video }); }
  catch { toast('Could not start the call. Allow microphone and camera access.'); endCall(false); }
}
async function onSignal(s) {
  await sb.from('call_signals').delete().eq('id', s.id);
  if (Date.now() - new Date(s.created_at) > 60000) return;
  if (s.kind === 'offer') {
    if (call) return signal(s.from_user, 'end');
    await getPeople([s.from_user]);
    call = { other: s.from_user, video: s.payload.video, ice: [], el: callScreen(s.from_user, s.payload.video, true) };
    notifyOS(`${who(s.from_user).full_name} is calling`);
    $('#ans', call.el).onclick = async e => {
      e.target.remove(); $('#end', call.el).textContent = 'End call';
      try { await connect(); await call.pc.setRemoteDescription({ type: 'offer', sdp: s.payload.sdp }); await flushIce();
        const a = await call.pc.createAnswer(); await call.pc.setLocalDescription(a); await signal(call.other, 'answer', { sdp: a.sdp }); }
      catch { toast('Could not join. Allow microphone and camera access.'); endCall(true); }
    };
  }
  if (!call || s.from_user !== call.other) return;
  if (s.kind === 'answer') { await call.pc.setRemoteDescription({ type: 'answer', sdp: s.payload.sdp }); await flushIce(); }
  if (s.kind === 'ice') { call.ice.push(s.payload); if (call.pc?.remoteDescription) await flushIce(); }
  if (s.kind === 'end') { toast('Call ended.'); endCall(false); }
}
function endCall(tell) {
  if (!call) return;
  if (tell) signal(call.other, 'end');
  call.stream?.getTracks().forEach(x => x.stop()); call.pc?.close(); call.el.close(); call.el.remove(); call = null;
}

/* ---------- live updates ---------- */
async function notifyOS(text) {
  if (!document.hidden || !window.Notification || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker?.getRegistration(); reg?.showNotification('Emercians', { body: text, icon: 'icon-192.png' });
}
function startLive() {
  stopLive();
  const sub = (table, filter, fn) => live.on('postgres_changes', { event: 'INSERT', schema: 'public', table, ...(filter && { filter }) }, x => fn(x.new));
  live = sb.channel('me-' + me.id);
  sub('messages', null, async m => {
    if (openChat?.id === m.conversation_id) return loadMessages();
    if (m.sender_id !== me.id) { await getPeople([m.sender_id]); const t = `New message from ${who(m.sender_id).username}`; toast(t); notifyOS(t); updateUnread(); if (route[0] === 'messages') render(); }
  });
  sub('notifications', `user_id=eq.${me.id}`, async n => { await getPeople([n.actor_id]); const t = (n.actor_id ? who(n.actor_id).username + ' ' : '') + NOTE[n.kind]; toast(t); notifyOS(t); });
  sub('call_signals', `to_user=eq.${me.id}`, onSignal);
  live.subscribe();
  const beat = () => !document.hidden && sb.from('profiles').update({ last_seen: new Date().toISOString() }).eq('id', me.id).then(() => {});
  beat(); pollers = [setInterval(beat, 45000)];
}
function stopLive() { pollers.forEach(clearInterval); if (live) sb.removeChannel(live); live = null; endCall(false); }

/* ---------- router ---------- */
const VIEWS = { news: newsView, college: collegeView, '': homeView, checkins: checkinsView, events: eventsView, event: eventView, messages: messagesView, chat: chatView,
  profile: profileView, u: profileView, post: postView, search: searchView, notifications: notificationsView, saved: savedView };
async function render() {
  route = location.hash.replace(/^#\/?/, '').split('/');
  if (!me) return ({ signup: signupView, forgot: forgotView }[route[0]] || loginView)();
  if (me.status !== 'approved') return waitingView();
  openChat = null; player?.pause(); $$('dialog.sheet').forEach(d => d.close());
  const t = ++renderId; drawNav();
  try { await (VIEWS[route[0]] || homeView)(t); } catch (e) { console.error(e); }
}
async function start() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { me = null; return render(); }
  me = (await q(sb.from('profiles').select('*').eq('id', session.user.id)))[0];
  if (!me) { await sb.auth.signOut(); return render(); }
  people.set(me.id, me);
  if (me.status === 'approved') startLive();
  await render();
}
if (!sb) authShell(CONFIGURED ? '<h2>No connection</h2><p>Check your internet and reload.</p>'
  : '<h2>Setup needed</h2><p>Add your Supabase URL and anon key to config.js. SETUP.md shows how.</p>');
else { addEventListener('hashchange', () => { if (!window.recovering) render(); }); start(); }
navigator.serviceWorker?.register('sw.js').catch(() => {});
