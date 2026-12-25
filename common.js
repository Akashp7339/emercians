const CFG = window.EMERCIANS_CONFIG;
const CONFIGURED = !CFG.url.includes('YOUR-PROJECT');
const sb = CONFIGURED && window.supabase ? window.supabase.createClient(CFG.url, CFG.anonKey) : null;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ago = t => { const s = (Date.now() - new Date(t)) / 1000; return s < 60 ? 'now' : s < 3600 ? (s / 60 | 0) + 'm' : s < 86400 ? (s / 3600 | 0) + 'h' : (s / 86400 | 0) + 'd'; };

const P = {
  college: '<path d="M2 9l10-5 10 5-10 5zM6 11v5c3 3 9 3 12 0v-5M22 9v6"/>',
  home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  check: '<circle cx="12" cy="12" r="9" stroke-dasharray="11 3"/><circle cx="12" cy="12" r="4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  event: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-5 15-5 16 0"/>',
  heart: '<path d="M12 20S3 14.5 3 8.5A4.5 4.5 0 0 1 12 6a4.5 4.5 0 0 1 9 2.5C21 14.5 12 20 12 20z"/>',
  save: '<path d="M6 3h12v18l-6-4-6 4z"/>', down: '<path d="M12 3v12m-5-5 5 5 5-5M4 21h16"/>',
  share: '<path d="M21 3 10 14M21 3l-7 18-4-7-7-4z"/>', search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-5-5"/>',
  bell: '<path d="M6 16V10a6 6 0 0 1 12 0v6l2 2H4zM10 21h4"/>', back: '<path d="m15 5-7 7 7 7"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  clip: '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="9" cy="10" r="2"/><path d="m4 18 6-5 4 3 3-3 4 4"/>',
  send: '<path d="M4 12 20 4l-6 16-3-7z"/>', phone: '<path d="M5 3h4l2 5-3 2a12 12 0 0 0 6 6l2-3 5 2v4c0 1-1 2-2 2C10 21 3 14 3 5c0-1 1-2 2-2z"/>',
  video: '<rect x="3" y="6" width="12" height="12" rx="3"/><path d="m15 11 6-4v10l-6-4z"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>', x: '<path d="M6 6l12 12M18 6 6 18"/>'
};
const icon = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${P[n]}</svg>`;

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.setAttribute('role', 'status'); t.textContent = msg;
  ([...$$('dialog[open]')].pop() || document.body).append(t); setTimeout(() => t.remove(), 3800);
}
// every database call goes through this so errors are never silent
async function q(p) { const { data, error } = await p; if (error) { toast(error.message); throw error; } return data; }

const urlCache = new Map();
async function signed(bucket, path, opts) {
  if (!path) return '';
  const key = bucket + path + (opts ? 'd' : ''), hit = urlCache.get(key);
  if (hit && hit.until > Date.now()) return hit.url;
  const { data } = await sb.storage.from(bucket).createSignedUrl(path, 3600, opts);
  const url = data?.signedUrl || '';
  if (url) urlCache.set(key, { url, until: Date.now() + 3000e3 });
  return url;
}
// fills every [data-src="bucket:path"] inside an element with a private, expiring link
function hydrate(root = document) {
  $$('[data-src]', root).forEach(async el => {
    const [b, ...p] = el.dataset.src.split(':'); el.removeAttribute('data-src');
    el.src = await signed(b, p.join(':'));
  });
}
async function shrink(file) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
  const img = await createImageBitmap(file), k = Math.min(1, 1440 / Math.max(img.width, img.height));
  const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .84));
  return new File([blob], 'photo.jpg', { type: 'image/jpeg' });
}
async function upload(bucket, folder, file) {
  file = await shrink(file);
  if (file.size > 50 * 1024 * 1024) { toast('That file is over 50 MB. Choose a smaller one.'); throw new Error('too big'); }
  const ext = (file.name.split('.').pop() || 'bin').toLowerCase().replace(/[^a-z0-9]/g, '');
  const path = `${folder}/${crypto.randomUUID()}.${ext}`;
  await q(sb.storage.from(bucket).upload(path, file, { contentType: file.type }));
  return path;
}
const kindOf = f => f.type.startsWith('video') ? 'video' : f.type.startsWith('audio') ? 'audio' : 'image';
const mediaTag = (bucket, path, type, extra = '') => type === 'video'
  ? `<video data-src="${bucket}:${esc(path)}" controls playsinline preload="metadata" ${extra}></video>`
  : type === 'audio' ? `<audio data-src="${bucket}:${esc(path)}" controls preload="none"></audio>`
  : `<img data-src="${bucket}:${esc(path)}" alt="" loading="lazy" ${extra}>`;

function sheet(html) {
  const d = document.createElement('dialog'); d.className = 'sheet';
  d.innerHTML = `<button class="close" aria-label="Close">${icon('x')}</button>${html}`;
  document.body.append(d); d.showModal();
  $('.close', d).onclick = () => d.close();
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  d.addEventListener('close', () => d.remove());
  hydrate(d); return d;
}
// runs a form handler with the button disabled so nothing is sent twice
function onSubmit(form, fn) {
  form.onsubmit = async e => {
    e.preventDefault(); const b = $('button[type=submit],button:not([type])', form); b.disabled = true;
    try { await fn(Object.fromEntries(new FormData(form)), form); } catch (err) { if (!err?.code) console.error(err); }
    b.disabled = false;
  };
}
