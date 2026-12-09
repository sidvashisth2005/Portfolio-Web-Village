// 道場 · Dojo control: the admin panel. Sign in, edit the site like a profile, watch the change in the preview, publish.
// Publishing commits content/site.json (and any uploads) to the repository; Vercel rebuilds both sites from it.
import '../fonts.css';
import './admin.css';
import bundled from '../../content/site.json' with { type: 'json' };
import { SECTIONS, LAYOUT_NAMES, newBlock } from './sections.js';
import { validate, MIN, MAX, CAP3D } from '../schema.js';
import { guard } from '../ui/guard.js';

guard();

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const clone = (o) => JSON.parse(JSON.stringify(o));
const get = (o, p) => String(p).split('.').reduce((x, k) => (x == null ? undefined : x[k]), o);
function set(o, p, v) {
  const ks = String(p).split('.');
  let x = o;
  ks.slice(0, -1).forEach((k, i) => { if (x[k] == null || typeof x[k] !== 'object') x[k] = /^\d+$/.test(ks[i + 1]) ? [] : {}; x = x[k]; });
  const last = ks[ks.length - 1];
  if (v === undefined) { if (Array.isArray(x)) x.splice(+last, 1); else delete x[last]; } else x[last] = v;
}
const store = {
  get: (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del: (k) => { try { localStorage.removeItem(k); } catch { /* blocked */ } },
};

async function api(a, { method = 'GET', body, raw, headers = {}, query = '' } = {}) {
  try {
    const r = await fetch(`/api/admin?a=${a}${query}`, {
      method, credentials: 'same-origin',
      headers: { 'x-sv-admin': '1', ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: raw || (body ? JSON.stringify(body) : undefined),
    });
    const d = await r.json().catch(() => ({ ok: false, error: `The server answered ${r.status}` }));
    d.status = r.status;
    if (r.status === 401 && a !== 'login' && S.me?.signedIn) { S.me.signedIn = false; toast('Your session ended. Sign in again.'); renderLogin(); }
    return d;
  } catch { return { ok: false, error: 'No connection. Check your internet and try again.', status: 0 }; }
}

/* ---------------- state ---------------- */
const S = {
  me: null, site: null, pub: null, base: null, local: false, readOnly: false,
  uploads: {}, // path → { sha, url } for files uploaded since the last publish (url: a preview of it in this tab)
  undo: [], open: null, pv: store.get('sv-admin-pv') || { on: window.innerWidth > 1200, page: '2d', device: 'desktop' },
};
const WORK = 'sv-admin-work';
let saveT = 0, pvT = 0;
function changed({ structural = false } = {}) {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    store.set(WORK, { site: S.site, base: S.base, uploads: Object.fromEntries(Object.entries(S.uploads).map(([p, u]) => [p, { sha: u.sha }])) });
    writePreview();
  }, 250);
  renderStatus();
  if (structural) renderCards();
  else { clearTimeout(changed.t); changed.t = setTimeout(renderCards, 400); }
}
function snapshot() { S.undo.push(JSON.stringify(S.site)); if (S.undo.length > 40) S.undo.shift(); }
function undo() {
  const prev = S.undo.pop();
  if (!prev) return toast('Nothing to undo');
  S.site = JSON.parse(prev);
  changed({ structural: true });
  if (S.open) openDrawer(S.open, true);
  toast('Undone');
}

// every leaf that differs between the published content and the draft
function diff(a, b, path = '', out = []) {
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
    if (Array.isArray(a) && a.length !== b.length) { out.push(path); return out; }
    new Set([...Object.keys(a), ...Object.keys(b)]).forEach((k) => diff(a[k], b[k], path ? `${path}.${k}` : k, out));
  } else out.push(path);
  return out;
}
const sectionOf = (path) => SECTIONS.find((s) => [...(s.groups || []), ...(s.extra || [])].some(([, fs]) => fs.some(([p]) => path === p || path.startsWith(`${p}.`) || p.startsWith(`${path}.`)))
  || (s.list && (path === s.list.path || path.startsWith(`${s.list.path}.`)))) || (/^(layout|customBlocks)/.test(path) ? SECTIONS.find((s) => s.key === 'layout') : null);

/* ---------------- toast ---------------- */
function toast(msg, action) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button type="button">${esc(action.label)}</button>` : ''}`;
  if (action) t.querySelector('button').onclick = () => { t.classList.remove('is-on'); action.run(); };
  t.classList.add('is-on');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.remove('is-on'), action ? 7000 : 3200);
}

/* ---------------- boot ---------------- */
const app = $('#app');
async function boot() {
  S.me = await api('me');
  app.removeAttribute('aria-busy');
  app.classList.remove('ad-boot');
  if (!S.me.ok) return renderError(S.me.error);
  if (!S.me.setup.password && !S.me.setup.local) return renderSetup();
  if (!S.me.signedIn) return renderLogin();
  await enter();
}

function renderError(msg) {
  app.innerHTML = `<div class="ad-center"><div class="ad-card ad-login"><div class="ad-seal ad-seal--lg"><span>SV</span></div><h1>Can’t reach the server</h1><p class="ad-muted">${esc(msg || '')}</p><button class="ad-btn ad-btn--red" type="button" onclick="location.reload()">Try again</button></div></div>`;
}

function renderSetup() {
  const s = S.me.setup;
  app.innerHTML = `<div class="ad-center"><div class="ad-card ad-setup">
    <div class="ad-seal ad-seal--lg"><span>SV</span></div>
    <p class="ad-kicker">道場 · First-time setup</p>
    <h1>Two settings, once</h1>
    <p class="ad-muted">The admin panel needs a password to protect it and a GitHub key to save your changes into the site’s code. Add them on Vercel, then redeploy.</p>
    <ol class="ad-steps">
      <li class="${s.password ? 'is-done' : ''}"><b>Password</b> In <a href="https://vercel.com/dashboard" target="_blank" rel="noopener">Vercel</a> → your project → Settings → Environment Variables, add <code>ADMIN_PASSWORD</code> with a long password (12+ characters).</li>
      <li class="${s.github ? 'is-done' : ''}"><b>GitHub key</b> On <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">GitHub → Fine-grained token</a>: repository access <i>Only ${esc(s.repo.split('/')[1])}</i>, permissions <i>Contents: Read and write</i> and <i>Deployments: Read</i>. Add it on Vercel as <code>ADMIN_GITHUB_TOKEN</code>.</li>
      <li><b>Redeploy</b> Vercel → Deployments → the latest → Redeploy. Then open this page again.</li>
    </ol>
    <button class="ad-btn ad-btn--red" type="button" onclick="location.reload()">I’ve done it, check again</button>
  </div></div>`;
}

function renderLogin(err = '') {
  app.innerHTML = `<div class="ad-center"><form class="ad-card ad-login" id="login" autocomplete="on">
    <div class="ad-seal ad-seal--lg"><span>${esc(bundled.profile.initials || 'SV')}</span></div>
    <p class="ad-kicker">道場 · Dojo control</p>
    <h1>Welcome back, ${esc(bundled.profile.first)}</h1>
    <input type="text" name="username" value="admin" autocomplete="username" hidden />
    <label class="ad-field"><span>Password</span><input type="password" name="password" autocomplete="current-password" required autofocus /></label>
    <p class="ad-err" id="login-err" role="alert">${esc(err)}</p>
    <button class="ad-btn ad-btn--red ad-btn--block" type="submit">Enter the dojo</button>
    <p class="ad-muted ad-small">Only you can sign in here. 5 tries every 15 minutes.</p>
  </form></div>`;
  $('#login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true; btn.textContent = 'Checking…';
    const r = await api('login', { method: 'POST', body: { password: e.target.password.value } });
    if (!r.ok) { btn.disabled = false; btn.textContent = 'Enter the dojo'; $('#login-err').textContent = r.error; e.target.password.select(); return; }
    S.me = { ok: true, signedIn: true, setup: r.setup };
    enter();
  });
}

async function enter() {
  store.set('sv-admin', 1); // the site shows ✎ Edit in this browser
  try { localStorage.setItem('sv-admin', '1'); } catch { /* blocked */ }
  app.innerHTML = '<div class="ad-center"><div class="ad-seal ad-seal--lg ad-spin"><span>SV</span></div></div>';
  const r = await api('load');
  if (r.ok) { S.pub = r.site; S.base = r.base; S.local = !!r.local; }
  else { S.pub = clone(bundled); S.base = null; S.readOnly = true; }
  S.site = clone(S.pub);
  const saved = store.get(WORK);
  if (saved?.site && JSON.stringify(saved.site) !== JSON.stringify(S.pub)) {
    S.site = saved.site;
    S.base = saved.base || S.base;
    Object.entries(saved.uploads || {}).forEach(([p, u]) => { S.uploads[p] = { sha: u.sha }; });
    setTimeout(() => toast('Your unsaved changes are back', { label: 'Discard them', run: discard }), 400);
  }
  renderApp();
  if (S.readOnly) setTimeout(() => toast(r.error || 'Couldn’t load the latest content'), 300);
}

function discard() {
  snapshot();
  S.site = clone(S.pub); S.uploads = {};
  store.del(WORK);
  changed({ structural: true });
  if (S.open) openDrawer(S.open, true);
  toast('Changes discarded', { label: 'Undo', run: undo });
}

/* ---------------- the dashboard ---------------- */
function renderApp() {
  app.innerHTML = `
  <div class="ad${S.pv.on ? ' has-pv' : ''}" id="ad">
    <header class="ad-top">
      <a class="ad-brand" href="./" target="_blank" rel="noopener" title="Open the site"><span class="ad-seal"><span>${esc(S.site.profile.initials || 'SV')}</span></span><span><b>Dojo control</b><small>道場 · ${esc(S.site.profile.name)}</small></span></a>
      <div class="ad-top__mid" id="status"></div>
      <div class="ad-top__r">
        <button class="ad-btn ad-btn--ghost ad-hide-s" type="button" id="btn-undo" title="Undo (Ctrl+Z)">↶ Undo</button>
        <button class="ad-btn ad-btn--ghost" type="button" id="btn-pv" aria-pressed="${S.pv.on}">◧ <span class="ad-hide-s">Preview</span></button>
        <button class="ad-btn ad-btn--red" type="button" id="btn-pub">Publish</button>
        <button class="ad-icon" type="button" id="btn-out" title="Sign out" aria-label="Sign out">⏻</button>
      </div>
    </header>
    <nav class="ad-rail" aria-label="Sections">${SECTIONS.map((s) => `<a href="#${s.key}" data-go="${s.key}"><span class="ad-kj">${s.kj}</span><span>${esc(s.title)}</span><i class="ad-dot" data-dot="${s.key}"></i></a>`).join('')}</nav>
    <main class="ad-main" id="cards"></main>
    <aside class="ad-pv" id="pv" aria-label="Live preview">
      <div class="ad-pv__bar">
        <div class="ad-seg" role="group" aria-label="Which site"><button type="button" data-pvp="2d" aria-pressed="${S.pv.page === '2d'}">2D site</button><button type="button" data-pvp="3d" aria-pressed="${S.pv.page === '3d'}">3D village</button></div>
        <div class="ad-seg" role="group" aria-label="Screen"><button type="button" data-pvd="desktop" aria-pressed="${S.pv.device === 'desktop'}">Desktop</button><button type="button" data-pvd="phone" aria-pressed="${S.pv.device === 'phone'}">Phone</button></div>
        <button class="ad-icon" type="button" id="pv-reload" title="Reload the preview" aria-label="Reload the preview">↻</button>
        <button class="ad-icon ad-pv__x" type="button" id="pv-close" aria-label="Close the preview">✕</button>
      </div>
      <div class="ad-pv__frame" id="pv-frame" data-device="${S.pv.device}"><iframe id="pv-if" title="Preview of the site with your changes"></iframe></div>
      <p class="ad-pv__note">Preview with your unsaved changes · only you see this</p>
    </aside>
  </div>
  <div class="ad-drawer" id="drawer" hidden><div class="ad-drawer__scrim" data-close></div><section class="ad-drawer__box" role="dialog" aria-modal="true" aria-labelledby="dr-h" id="dr-box"></section></div>
  <div class="ad-modal" id="modal" hidden></div>`;
  renderStatus();
  renderCards();
  if (S.pv.on) writePreview(true);
  wireApp();
  const h = location.hash.slice(1);
  if (h && SECTIONS.some((s) => s.key === h)) setTimeout(() => goto(h, true), 50);
}

function renderStatus() {
  const n = diff(S.pub, S.site).length;
  const el = $('#status');
  if (!el) return;
  el.innerHTML = S.readOnly
    ? '<span class="ad-pill ad-pill--warn">Read-only: GitHub isn’t connected</span>'
    : n ? `<button type="button" class="ad-pill ad-pill--on" id="btn-changes">● ${n} unsaved change${n === 1 ? '' : 's'}</button><button type="button" class="ad-link" id="btn-discard">Discard</button>`
      : `<span class="ad-pill">✓ Everything published${S.local ? ' · local mode' : ''}</span>`;
  $('#btn-changes')?.addEventListener('click', openPublish);
  $('#btn-discard')?.addEventListener('click', () => discard());
  const dirty = new Set(diff(S.pub, S.site).map((p) => sectionOf(p)?.key));
  $$('[data-dot]').forEach((d) => d.classList.toggle('is-on', dirty.has(d.dataset.dot)));
  const pub = $('#btn-pub');
  if (pub) { pub.disabled = S.readOnly || !n; pub.textContent = n ? `Publish ${n}` : 'Publish'; }
}

const src = (p) => (p ? S.uploads[p]?.url || (/^(blob:|https?:)/.test(p) ? p : `/${p}`) : '');
function summary(sec) {
  const s = S.site;
  if (sec.custom === 'layout') {
    const hidden = new Set(s.layout?.hidden || []);
    return `<ol class="ad-chips">${(s.layout?.order || []).map((k) => `<li class="${hidden.has(k) ? 'is-off' : ''}">${esc(k.startsWith('cb:') ? `✦ ${(s.customBlocks || []).find((b) => `cb:${b.id}` === k)?.title?.replace(/\*/g, '') || 'Block'}` : LAYOUT_NAMES[k])}${hidden.has(k) ? ' · hidden' : ''}</li>`).join('')}</ol>`;
  }
  if (sec.custom === 'inbox') return '<div id="inbox-body" class="ad-muted">Loading messages…</div>';
  if (sec.custom === 'history') return '<div id="history-body" class="ad-muted">Loading versions…</div>';
  let html = '';
  const fields = (sec.groups || []).flatMap(([, fs]) => fs).filter(([, , t]) => !['img', 'file', 'bool', 'color'].includes(t));
  const shown = fields.map(([p, l]) => [l, get(s, p)]).filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)).slice(0, sec.list ? 2 : 4);
  if (shown.length) html += `<dl class="ad-sum">${shown.map(([l, v]) => `<div><dt>${esc(l)}</dt><dd>${esc(Array.isArray(v) ? v.join(' · ') : String(v).replace(/\*/g, ''))}</dd></div>`).join('')}</dl>`;
  if (sec.key === 'theme') html += `<div class="ad-swatches">${['crimson', 'crimsonHot', 'ki'].map((k) => `<i style="background:${esc(s.theme?.[k])}"></i>`).join('')}${s.banner?.on ? `<span class="ad-pill ad-pill--on">Banner on: ${esc(s.banner.text)}</span>` : ''}</div>`;
  if (sec.list) {
    const items = get(s, sec.list.path) || [];
    if (sec.list.grid) html += `<div class="ad-thumbs">${items.slice(0, 12).map((g, i) => `<img src="${esc(src(g.src))}" alt="${esc(g.caption)}" loading="lazy" class="${i < (sec.list.slots || 0) ? 'is-3d' : ''}" />`).join('')}${items.length > 12 ? `<span>+${items.length - 12}</span>` : ''}</div>`;
    else html += `<ul class="ad-items">${items.slice(0, 6).map((it, i) => `<li>${in3d(sec.list, it, i) ? '<i class="ad-3d" title="Shown in the 3D village">3D</i>' : ''}${esc(String(sec.list.title(it) || '').replace(/\*/g, ''))}</li>`).join('')}${items.length > 6 ? `<li class="ad-muted">and ${items.length - 6} more</li>` : ''}${!items.length ? '<li class="ad-muted">Nothing yet</li>' : ''}</ul>`;
  }
  return html;
}

function renderCards() {
  const box = $('#cards');
  if (!box) return;
  const s = S.site, p = s.profile;
  const y = box.scrollTop;
  box.innerHTML = `
    <section class="ad-card ad-hero">
      <div class="ad-hero__cover"><span aria-hidden="true">${esc(p.taglineJp || '作る戦略家')}</span></div>
      <img class="ad-hero__av" src="${esc(src(p.avatar || 'img/avatar.webp'))}" alt="" />
      <div class="ad-hero__body">
        <h1>${esc(p.name)}</h1>
        <p class="ad-hero__hl">${esc(p.headline)}</p>
        <p class="ad-muted">${esc(p.location)} · <a href="mailto:${esc(p.email)}">${esc(p.email)}</a></p>
        ${s.banner?.on ? `<p class="ad-otw">● ${esc(s.banner.text)}</p>` : ''}
        <div class="ad-hero__acts"><button class="ad-btn ad-btn--red" type="button" data-edit="intro">✎ Edit intro</button><a class="ad-btn ad-btn--ghost" href="./?site=2d" target="_blank" rel="noopener">View 2D site ↗</a><a class="ad-btn ad-btn--ghost" href="./world" target="_blank" rel="noopener">View 3D village ↗</a></div>
      </div>
    </section>
    ${S.readOnly && !S.local ? `<section class="ad-card ad-warn"><h2>Connect GitHub to publish</h2><p>You can look around and try changes in the preview, but publishing needs <code>ADMIN_GITHUB_TOKEN</code> on Vercel (a fine-grained GitHub token with <i>Contents: Read and write</i> on this repository). Add it and redeploy.</p></section>` : ''}
    ${SECTIONS.map((sec) => `
    <section class="ad-card ad-sec" id="sec-${sec.key}" data-sec="${sec.key}">
      <header class="ad-sec__h">
        <span class="ad-kj ad-kj--lg" aria-hidden="true">${sec.kj}</span>
        <div><h2>${esc(sec.title)}</h2><p class="ad-muted">${esc(sec.desc)}</p></div>
        ${sec.noEdit ? '' : `<button class="ad-icon ad-icon--pen" type="button" data-edit="${sec.key}" aria-label="Edit ${esc(sec.title)}">✎</button>`}
      </header>
      <div class="ad-sec__b">${summary(sec)}</div>
    </section>`).join('')}
    <p class="ad-foot ad-muted">Changes save in this browser as you type. Publishing puts them in the site’s code on GitHub: visitors see them within seconds, and Vercel rebuilds the pages (for search engines and the AI clone) in about a minute.</p>`;
  box.scrollTop = y;
  loadInbox(); loadHistory();
}

/* ---------------- the editor drawer ---------------- */
function fieldHTML(path, label, type, o = {}) {
  const v = get(S.site, path);
  const id = `f-${path.replace(/\W/g, '-')}`;
  const hint = o.hint ? `<small class="ad-hint">${esc(o.hint)}</small>` : o.rich ? '<small class="ad-hint">*word* shows in the accent colour.</small>' : '';
  const count = o.max ? ` maxlength="${o.max}"` : '';
  switch (type) {
    case 'area': return `<label class="ad-field"><span>${esc(label)}</span><textarea id="${id}" data-path="${path}" rows="3"${count}>${esc(v)}</textarea>${hint}</label>`;
    case 'lines': return `<label class="ad-field"><span>${esc(label)}</span><textarea id="${id}" data-path="${path}" data-type="lines" rows="${Math.min(10, Math.max(3, (v || []).length + 1))}">${esc((v || []).join('\n'))}</textarea>${hint || '<small class="ad-hint">One per line.</small>'}</label>`;
    case 'tags': return `<div class="ad-field"><span>${esc(label)}</span><div class="ad-chips" data-chips="${path}">${chipsHTML(v)}</div>${hint || '<small class="ad-hint">Type one and press Enter. × removes it.</small>'}</div>`;
    case 'num': return `<label class="ad-field ad-field--s"><span>${esc(label)}</span><span class="ad-num"><button type="button" class="ad-icon ad-icon--s" data-step="-${o.step || 1}" aria-label="Minus ${o.step || 1}">−</button><input id="${id}" type="number" step="${o.step || 'any'}" data-path="${path}" data-type="num" value="${esc(v ?? '')}" /><button type="button" class="ad-icon ad-icon--s" data-step="${o.step || 1}" aria-label="Plus ${o.step || 1}">＋</button></span>${hint}</label>`;
    case 'bool': return `<label class="ad-check"><input type="checkbox" data-path="${path}" data-type="bool"${v ? ' checked' : ''} /><span>${esc(label)}</span></label>`;
    case 'color': return `<label class="ad-field ad-field--s"><span>${esc(label)}</span><span class="ad-color"><input type="color" data-path="${path}" value="${esc(v || '#e0182d')}" /><input data-path="${path}" value="${esc(v || '')}" maxlength="7" /></span></label>`;
    case 'select': return `<label class="ad-field ad-field--s"><span>${esc(label)}</span><select data-path="${path}">${o.choices.map((c) => `<option${c === v ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select></label>`;
    case 'img': case 'file': {
      const isImg = type === 'img';
      return `<div class="ad-field ad-file" data-file="${path}"><span>${esc(label)}</span>
        <div class="ad-file__row">${isImg ? `<span class="ad-file__th">${v ? `<img src="${esc(src(v))}" alt="" />` : '<i>No photo</i>'}</span>` : `<span class="ad-file__name">${v ? esc(v.split('/').pop()) : 'No file'}</span>`}
        <span class="ad-file__acts"><label class="ad-btn ad-btn--ghost ad-btn--sm">Upload<input type="file" accept="${isImg ? 'image/*' : esc(o.accept || '*/*')}" data-upload="${path}" data-max="${o.max || 2000}" hidden /></label>${v ? `<a class="ad-link" href="${esc(src(v))}" target="_blank" rel="noopener">Open</a>` : ''}</span></div>
        <input class="ad-file__path" data-path="${path}" value="${esc(v || '')}" aria-label="${esc(label)}: file path" placeholder="uploads/…" />${hint}</div>`;
    }
    default: return `<label class="ad-field"><span>${esc(label)}</span><input id="${id}" type="${type === 'url' ? 'url' : type === 'email' ? 'email' : 'text'}" data-path="${path}" value="${esc(v)}"${count} />${hint}</label>`;
  }
}
const groupHTML = (title, fields, base = '') => `<fieldset class="ad-group"><legend>${esc(title)}</legend>${fields.map(([p, l, t, o]) => fieldHTML(base ? `${base}.${p}` : p, l, t, o)).join('')}</fieldset>`;

// is this item in the 3D village: every stat, project and role up to the village's room, and the photos marked for the grove
const in3d = (L, it, i) => (L.grove ? !!it?.grove : L.in3d ? i < (CAP3D[L.path] || 0) : false);
const chipsHTML = (v) => `${(v || []).map((x, i) => `<span class="ad-chip">${esc(x)}<button type="button" data-unchip="${i}" aria-label="Remove ${esc(x)}">×</button></span>`).join('')}<input class="ad-chips__in" data-chipin placeholder="Add one…" aria-label="Add one" />`;

function listHTML(L) {
  const items = get(S.site, L.path) || [];
  const min = MIN[L.path] || 0;
  const max = MAX[L.path] || 99, cap = CAP3D[L.path], grove = items.filter((x) => x.grove).length;
  return `<fieldset class="ad-group ad-list" data-list="${L.path}"><legend>${esc(L.label)}
    <span class="ad-step"><button type="button" class="ad-icon ad-icon--s" data-sub="${L.path}" aria-label="Remove the last one"${items.length <= min ? ' disabled' : ''}>−</button><b>${items.length}</b><button type="button" class="ad-icon ad-icon--s" data-add="${L.path}" aria-label="Add one"${items.length >= max ? ' disabled' : ''}>＋</button></span></legend>
    ${L.in3d ? `<p class="ad-hint">Each one also stands in the 3D village: ＋ adds one there too, − takes the last one away, and the village makes room by itself (up to ${cap}).${min ? ` Keep at least ${min}.` : ''}</p>` : ''}
    ${L.grove ? `<p class="ad-hint">Every photo shows on the 2D site. Tap <b>3D</b> on a photo to hang it in the village’s photo grove too: ${grove} of ${CAP3D.grove} hung.</p>` : ''}
    ${L.multi ? `<label class="ad-btn ad-btn--red ad-btn--sm ad-multi">＋ Add photos<input type="file" accept="image/*" multiple data-multi="${L.path}" hidden /></label>` : ''}
    <ol class="ad-li${L.grid ? ' ad-li--grid' : ''}">${items.map((it, i) => `
      <li class="ad-li__it" draggable="true" data-i="${i}">
        ${L.grid ? `<div class="ad-li__ph"><img src="${esc(src(it.src))}" alt="" />${L.grove ? `<button type="button" class="ad-3d ad-3d--tog" data-grove aria-pressed="${!!it.grove}" title="${it.grove ? 'In the 3D grove: tap to take it out' : 'Tap to hang it in the 3D grove'}">3D</button>` : ''}</div>` : ''}
        <details${L.grid ? '' : ''}><summary><span class="ad-grip" aria-hidden="true">⋮⋮</span>${!L.grid && in3d(L, it, i) ? '<i class="ad-3d">3D</i>' : ''}<span class="ad-li__t">${esc(String(L.title(it) || 'Untitled').replace(/\*/g, ''))}</span>
          <span class="ad-li__acts"><button type="button" class="ad-icon ad-icon--s" data-move="-1" aria-label="Move up">↑</button><button type="button" class="ad-icon ad-icon--s" data-move="1" aria-label="Move down">↓</button><button type="button" class="ad-icon ad-icon--s" data-dup aria-label="Duplicate">⧉</button><button type="button" class="ad-icon ad-icon--s ad-icon--del" data-del aria-label="Delete">✕</button></span></summary>
          <div class="ad-li__body">${L.item.map(([p, l, t, o]) => fieldHTML(`${L.path}.${i}.${p}`, l, t, o)).join('')}</div>
        </details>
      </li>`).join('')}</ol>
    <button type="button" class="ad-btn ad-btn--ghost ad-btn--sm" data-add="${L.path}">＋ Add</button>
  </fieldset>`;
}

function layoutHTML() {
  const s = S.site;
  s.layout ||= { order: [], hidden: [] };
  s.customBlocks ||= [];
  const hidden = new Set(s.layout.hidden || []);
  return `<fieldset class="ad-group"><legend>Sections of the 2D site</legend>
    <p class="ad-hint">Drag to reorder. The opening screen stays first and the closing card last. Hidden sections are left out of the page (and its menu).</p>
    <ol class="ad-li" data-order>${s.layout.order.map((k, i) => {
      const b = k.startsWith('cb:') ? s.customBlocks.find((x) => `cb:${x.id}` === k) : null;
      const bi = b ? s.customBlocks.indexOf(b) : -1;
      return `<li class="ad-li__it${hidden.has(k) ? ' is-off' : ''}" draggable="true" data-i="${i}" data-k="${esc(k)}">
        <details><summary><span class="ad-grip" aria-hidden="true">⋮⋮</span><span class="ad-li__t">${b ? `✦ ${esc(String(b.title || 'Block').replace(/\*/g, ''))}` : esc(LAYOUT_NAMES[k] || k)}</span>
        <span class="ad-li__acts"><button type="button" class="ad-icon ad-icon--s" data-move="-1" aria-label="Move up">↑</button><button type="button" class="ad-icon ad-icon--s" data-move="1" aria-label="Move down">↓</button><button type="button" class="ad-icon ad-icon--s" data-hide aria-pressed="${hidden.has(k)}" aria-label="${hidden.has(k) ? 'Show' : 'Hide'}">${hidden.has(k) ? '◌' : '◉'}</button>${b ? '<button type="button" class="ad-icon ad-icon--s ad-icon--del" data-delblock aria-label="Delete block">✕</button>' : ''}</span></summary>
        ${b ? `<div class="ad-li__body">${[['kicker', 'Small label', 'text'], ['title', 'Title', 'text', { rich: true }], ['text', 'Text', 'area', { rich: true }], ['image', 'Photo (optional)', 'img'], ['alt', 'Photo description', 'text'], ['imageSide', 'Photo side', 'select', { choices: ['right', 'left'] }], ['button.label', 'Button text (optional)', 'text'], ['button.href', 'Button link', 'url'], ['menu', 'Name in the menu (optional)', 'text'], ['menuJp', 'Kanji in the menu', 'text']].map(([p, l, t, o]) => fieldHTML(`customBlocks.${bi}.${p}`, l, t, o)).join('')}</div>` : '<div class="ad-li__body"><p class="ad-hint">A built-in section. Edit its words in its own card.</p></div>'}
        </details></li>`;
    }).join('')}</ol>
    <button type="button" class="ad-btn ad-btn--red ad-btn--sm" data-addblock>＋ Add a block</button>
  </fieldset>`;
}

function openDrawer(key, keep = false) {
  const sec = SECTIONS.find((s) => s.key === key);
  if (!sec || sec.noEdit) return;
  S.open = key;
  const box = $('#dr-box'), dr = $('#drawer');
  const y = keep ? box.querySelector('.ad-drawer__b')?.scrollTop || 0 : 0;
  const openItems = keep ? $$('details[open]', box).map((d) => d.closest('[data-i]')?.dataset.i + '|' + d.closest('[data-list],[data-order]')?.dataset.list) : [];
  box.innerHTML = `<header class="ad-drawer__h"><span class="ad-kj ad-kj--lg">${sec.kj}</span><div><h2 id="dr-h">${esc(sec.title)}</h2><p class="ad-muted">${esc(sec.desc)}</p></div><button type="button" class="ad-icon" data-close aria-label="Close">✕</button></header>
    <div class="ad-drawer__b" id="dr-b">${sec.custom === 'layout' ? layoutHTML() : ''}${(sec.groups || []).map(([t, fs]) => groupHTML(t, fs)).join('')}${sec.list ? listHTML(sec.list) : ''}${(sec.extra || []).map(([t, fs]) => groupHTML(t, fs)).join('')}<div class="ad-errs" id="dr-errs"></div></div>
    <footer class="ad-drawer__f"><button type="button" class="ad-btn ad-btn--ghost" data-close>Done</button><button type="button" class="ad-btn ad-btn--red" data-publish>Publish…</button></footer>`;
  dr.hidden = false;
  document.body.classList.add('is-drawer');
  if (keep) {
    $('#dr-b').scrollTop = y;
    openItems.forEach((k) => { const [i, l] = k.split('|'); const li = $(`${l !== 'undefined' ? `[data-list="${l}"]` : '[data-order]'} [data-i="${i}"] details`, box); if (li) li.open = true; });
  } else { history.replaceState(null, '', `#${key}`); box.querySelector('input, textarea')?.focus({ preventScroll: true }); }
  showErrs();
}
function closeDrawer() {
  $('#drawer').hidden = true; S.open = null;
  document.body.classList.remove('is-drawer');
  history.replaceState(null, '', location.pathname);
}
function showErrs() {
  const box = $('#dr-errs');
  if (!box) return;
  const sec = SECTIONS.find((s) => s.key === S.open);
  const errs = validate(S.site).filter((e) => sectionOf(e.path) === sec);
  $$('.ad-field.is-bad').forEach((f) => f.classList.remove('is-bad'));
  errs.forEach((e) => $(`[data-path="${CSS.escape(e.path)}"]`)?.closest('.ad-field')?.classList.add('is-bad'));
  box.innerHTML = errs.length ? `<p class="ad-err">${errs.map((e) => `${esc(e.path)}: ${esc(e.msg)}`).join('<br />')}</p>` : '';
}

/* ---------------- uploads ---------------- */
async function shrink(file, max) {
  if (!/^image\/(jpeg|png|webp|avif|bmp)$/.test(file.type)) return file;
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise((r) => c.toBlob(r, 'image/webp', 0.86));
    return out && out.size < file.size * 1.1 ? new File([out], file.name.replace(/\.\w+$/, '.webp'), { type: 'image/webp' }) : file;
  } catch { return file; }
}
async function upload(file, max = 2000) {
  const f = await shrink(file, max);
  if (f.size > 4 * 1024 * 1024) { toast(`${file.name} is over 4 MB, even after shrinking`); return null; }
  const r = await api('upload', { method: 'POST', raw: f, headers: { 'Content-Type': f.type || 'application/octet-stream', 'x-name': file.name } });
  if (!r.ok) { toast(r.error || 'Upload failed'); return null; }
  S.uploads[r.path] = { sha: r.sha, url: URL.createObjectURL(f) };
  return r.path;
}

/* ---------------- preview ---------------- */
function writePreview(now = false) {
  if (!S.site) return;
  // files uploaded since the last publish aren't on the live site yet: the preview shows them from this tab
  const swap = (v) => (typeof v === 'string' ? (S.uploads[v]?.url || v) : Array.isArray(v) ? v.map(swap) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v);
  if (!store.set('sv-admin-draft', swap(S.site))) toast('The preview can’t keep this much in the browser');
  if (!S.pv.on) return;
  clearTimeout(pvT);
  pvT = setTimeout(() => {
    const f = $('#pv-if');
    if (!f) return;
    const url = S.pv.page === '3d' ? '/world?preview=1' : '/?site=2d&preview=1';
    // keep the 2D preview near where it was scrolled
    let y = 0;
    try { y = f.contentWindow?.scrollY || 0; } catch { /* not loaded */ }
    f.onload = () => { if (y && S.pv.page === '2d') setTimeout(() => { try { f.contentWindow.lenis?.scrollTo(y, { immediate: true, force: true }); } catch { /* ignore */ } }, 1800); };
    f.src = `${url}&t=${Date.now()}`;
  }, now ? 0 : 900);
}
function setPv(p) {
  Object.assign(S.pv, p);
  store.set('sv-admin-pv', S.pv);
  $('#ad').classList.toggle('has-pv', S.pv.on);
  $('#btn-pv').setAttribute('aria-pressed', S.pv.on);
  $$('[data-pvp]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.pvp === S.pv.page));
  $$('[data-pvd]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.pvd === S.pv.device));
  $('#pv-frame').dataset.device = S.pv.device;
  if (S.pv.on) writePreview(true);
}

/* ---------------- publish ---------------- */
function openPublish() {
  if (S.readOnly) return toast('Connect GitHub first (see the card at the top)');
  const paths = diff(S.pub, S.site);
  const errs = validate(S.site);
  const secs = [...new Set(paths.map((p) => sectionOf(p)?.title || 'Other'))];
  const m = $('#modal');
  m.innerHTML = `<div class="ad-modal__scrim" data-mclose></div><section class="ad-card ad-modal__box" role="dialog" aria-modal="true" aria-labelledby="pub-h">
    <p class="ad-kicker">公開 · Publish</p><h2 id="pub-h">${paths.length ? `${paths.length} change${paths.length === 1 ? '' : 's'} in ${secs.length} section${secs.length === 1 ? '' : 's'}` : 'Nothing to publish'}</h2>
    <ul class="ad-changes">${paths.slice(0, 40).map((p) => `<li><b>${esc(sectionOf(p)?.title || 'Other')}</b> <code>${esc(p)}</code></li>`).join('')}${paths.length > 40 ? `<li class="ad-muted">and ${paths.length - 40} more</li>` : ''}</ul>
    ${errs.length ? `<div class="ad-err"><b>Fix these first:</b><ul>${errs.map((e) => `<li><button type="button" class="ad-link" data-jump="${esc(sectionOf(e.path)?.key || '')}">${esc(e.path)}</button>: ${esc(e.msg)}</li>`).join('')}</ul></div>` : ''}
    <label class="ad-field"><span>What changed (saved with the version)</span><input id="pub-msg" value="${esc(`Update ${secs.join(', ').toLowerCase()}`)}" maxlength="120" /></label>
    <div class="ad-track" id="track" hidden></div>
    <div class="ad-modal__f"><button type="button" class="ad-btn ad-btn--ghost" data-mclose>Cancel</button><button type="button" class="ad-btn ad-btn--red" id="pub-go"${errs.length || !paths.length ? ' disabled' : ''}>Publish now</button></div>
  </section>`;
  m.hidden = false;
  $('#pub-go').onclick = () => publish();
}

async function publish(force = false) {
  const go = $('#pub-go');
  go.disabled = true; go.textContent = 'Publishing…';
  const uploads = Object.entries(S.uploads).filter(([, u]) => u.sha).map(([path, u]) => ({ path, sha: u.sha }));
  const r = await api('publish', { method: 'POST', body: { site: S.site, base: S.base, uploads, message: $('#pub-msg').value, force } });
  if (r.status === 409) {
    go.disabled = false; go.textContent = 'Publish anyway';
    go.onclick = () => publish(true);
    toast('The site changed since you opened the editor (another tab, or a code update). Publish anyway to overwrite it with yours.');
    return;
  }
  if (!r.ok) {
    go.disabled = false; go.textContent = 'Try again';
    if (r.errors) toast(`${r.errors.length} problem${r.errors.length === 1 ? '' : 's'} to fix first`);
    else toast(r.error || 'Publishing failed');
    return;
  }
  S.pub = clone(S.site); S.base = r.base;
  Object.values(S.uploads).forEach((u) => delete u.sha); // committed now; the preview keeps showing them from this tab
  store.del(WORK);
  renderStatus(); renderCards();
  go.hidden = true;
  const cl = $('#modal .ad-modal__f [data-mclose]'); if (cl) cl.textContent = 'Close';
  const tr = $('#track');
  tr.hidden = false;
  const step = (i, label) => `<li class="${i}"><i></i>${label}</li>`;
  const paint = (st, url) => {
    const s = { saved: 'is-done', build: st === 'building' ? 'is-on' : st === 'live' || st === 'failed' ? 'is-done' : '', live: st === 'live' ? 'is-done' : st === 'failed' ? 'is-bad' : '' };
    tr.innerHTML = `<ol class="ad-steps2">${step(s.saved, `Saved to the code${r.url ? ` · <a href="${esc(r.url)}" target="_blank" rel="noopener">commit ${esc((r.sha || '').slice(0, 7))}</a>` : ''}`)}${r.local ? '' : step('is-done', 'Live for visitors now ✓ <span class="ad-muted">(within a few seconds: open the site and refresh)</span> <a href="./?site=2d" target="_blank" rel="noopener">2D ↗</a> <a href="./world" target="_blank" rel="noopener">3D ↗</a>')}${step(s.build, 'Rebuilding the pages for search engines and link previews')}${step(s.live, st === 'failed' ? 'The rebuild failed. Visitors still see your change; check Vercel → Deployments.' : st === 'live' ? `Rebuilt everywhere ✓ ${url ? `<a href="${esc(url)}" target="_blank" rel="noopener">Open ↗</a>` : ''}` : 'Rebuilt')}</ol>`;
  };
  if (r.local) { paint('live'); tr.insertAdjacentHTML('beforeend', '<p class="ad-hint">Local mode: content/site.json on this computer was updated. Restart <code>npm run dev</code> or rebuild to see it.</p>'); return; }
  paint('building');
  const t0 = Date.now();
  const poll = async () => {
    const st = await api('status', { query: `&sha=${r.sha}` });
    const state = st.state === 'success' ? 'live' : ['failure', 'error'].includes(st.state) ? 'failed' : 'building';
    paint(state, st.url);
    if (state === 'building' && Date.now() - t0 < 8 * 60e3) setTimeout(poll, 5000);
    if (state === 'live') { toast('Rebuilt. Every page now carries your change.'); loadHistory(true); }
  };
  setTimeout(poll, 6000);
}

/* ---------------- inbox and history ---------------- */
async function loadInbox() {
  const box = $('#inbox-body');
  if (!box || loadInbox.busy) return;
  if (loadInbox.html) { box.innerHTML = loadInbox.html; return; }
  loadInbox.busy = true;
  const r = await api('inbox');
  loadInbox.busy = false;
  const html = !r.ok ? `<p class="ad-err">${esc(r.error)}</p>` : r.off ? '<p class="ad-muted">Messages are kept when Redis (Upstash) is connected on Vercel. Until then they reach you by email.</p>' : `
    <div class="ad-stats">${Object.entries(r.stats || {}).map(([k, v]) => `<div><b>${Number(v).toLocaleString('en-IN')}</b><span>${esc({ visits: 'Visits', kiai: 'Ki charges', resume: 'Résumé downloads', scrolls: 'Messages' }[k] || k)}</span></div>`).join('')}</div>
    <ul class="ad-inbox">${(r.inbox || []).map((m) => `<li><p><b>${esc(m.name || m.from || 'Someone')}</b> ${m.email ? `<a href="mailto:${esc(m.email)}">${esc(m.email)}</a>` : ''} <span class="ad-muted">${m.at || m.ts ? new Date(m.at || m.ts).toLocaleString('en-IN') : ''}</span></p><p>${esc(m.message || m.text || '')}</p></li>`).join('') || '<li class="ad-muted">No messages yet.</li>'}</ul>`;
  loadInbox.html = html;
  const b2 = $('#inbox-body');
  if (b2) b2.innerHTML = html;
}
async function loadHistory(fresh = false) {
  const box = $('#history-body');
  if (!box) return;
  if (loadHistory.html && !fresh) { box.innerHTML = loadHistory.html; return; }
  if (S.local || S.readOnly) { box.innerHTML = '<p class="ad-muted">Versions appear here once publishing goes through GitHub.</p>'; return; }
  const r = await api('history');
  const html = !r.ok ? `<p class="ad-err">${esc(r.error)}</p>` : `<ul class="ad-hist">${r.list.map((c, i) => `<li><div><b>${esc(c.message)}</b><span class="ad-muted">${new Date(c.date).toLocaleString('en-IN')} · <a href="${esc(c.url)}" target="_blank" rel="noopener">${c.sha.slice(0, 7)}</a>${i === 0 ? ' · live now' : ''}</span></div>${i ? `<span class="ad-hist__acts"><button type="button" class="ad-btn ad-btn--ghost ad-btn--sm" data-loadv="${c.sha}">Open in editor</button><button type="button" class="ad-btn ad-btn--ghost ad-btn--sm" data-restore="${c.sha}">Restore</button></span>` : ''}</li>`).join('')}</ul>`;
  loadHistory.html = html;
  const b2 = $('#history-body');
  if (b2) b2.innerHTML = html;
}

/* ---------------- events ---------------- */
function goto(key, edit = false) {
  const el = $(`#sec-${key}`);
  el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  el?.classList.add('is-flash'); setTimeout(() => el?.classList.remove('is-flash'), 1200);
  if (edit) openDrawer(key);
}

function setChips(w, arr) {
  snapshot();
  set(S.site, w.dataset.chips, arr);
  w.innerHTML = chipsHTML(arr);
  changed();
  clearTimeout(showErrs.t); showErrs.t = setTimeout(showErrs, 500);
}

function readInput(el) {
  const t = el.dataset.type;
  if (t === 'bool') return el.checked;
  if (t === 'num') return el.value === '' ? undefined : Number(el.value);
  if (t === 'tags') return el.value.split(',').map((x) => x.trim()).filter(Boolean);
  if (t === 'lines') return el.value.split('\n').map((x) => x.trim()).filter(Boolean);
  return el.value;
}

function wireApp() {
  const ad = $('#ad');
  ad.addEventListener('click', (e) => {
    const t = e.target.closest('button, a');
    if (!t) return;
    if (t.dataset.go) { e.preventDefault(); goto(t.dataset.go, !SECTIONS.find((s) => s.key === t.dataset.go).noEdit); }
    if (t.dataset.edit) openDrawer(t.dataset.edit);
    if (t.dataset.pvp) setPv({ page: t.dataset.pvp });
    if (t.dataset.pvd) setPv({ device: t.dataset.pvd });
    if (t.id === 'btn-pv') setPv({ on: !S.pv.on });
    if (t.id === 'pv-close') setPv({ on: false });
    if (t.id === 'pv-reload') writePreview(true);
    if (t.id === 'btn-pub') openPublish();
    if (t.id === 'btn-undo') undo();
    if (t.id === 'btn-out') signOut();
    if (t.dataset.restore) restore(t.dataset.restore);
    if (t.dataset.loadv) loadVersion(t.dataset.loadv);
  });

  // the drawer: typing changes the draft at once
  const dr = $('#drawer');
  let typingSnap = 0;
  dr.addEventListener('input', (e) => {
    const el = e.target;
    if (!el.dataset.path) return;
    if (Date.now() - typingSnap > 1500) snapshot();
    typingSnap = Date.now();
    const v = readInput(el);
    set(S.site, el.dataset.path, v);
    // a colour has two inputs: keep them together
    if (el.closest('.ad-color')) $$('input', el.closest('.ad-color')).forEach((x) => { if (x !== el && /^#[0-9a-f]{6}$/i.test(v)) x.value = v; });
    if (el.closest('.ad-file')) { const th = el.closest('.ad-file').querySelector('.ad-file__th'); if (th) th.innerHTML = v ? `<img src="${esc(src(v))}" alt="" />` : '<i>No photo</i>'; }
    const li = el.closest('.ad-li__it'), L = li && SECTIONS.find((s) => s.key === S.open)?.list;
    if (li && L && li.closest('[data-list]')) li.querySelector('.ad-li__t').textContent = String(L.title(get(S.site, `${L.path}.${li.dataset.i}`)) || 'Untitled').replace(/\*/g, '');
    changed();
    clearTimeout(showErrs.t); showErrs.t = setTimeout(showErrs, 500);
  });
  dr.addEventListener('change', async (e) => {
    const el = e.target;
    if (el.dataset.upload && el.files[0]) {
      const lab = el.closest('label'); lab.classList.add('is-busy');
      const path = await upload(el.files[0], +el.dataset.max || 2000);
      lab.classList.remove('is-busy');
      if (path) { snapshot(); set(S.site, el.dataset.upload, path); changed(); openDrawer(S.open, true); toast('Uploaded'); }
    }
    if (el.dataset.multi && el.files.length) {
      const lab = el.closest('label'); lab.classList.add('is-busy');
      snapshot();
      const list = get(S.site, el.dataset.multi);
      for (const f of el.files) { const path = await upload(f, 1600); if (path) list.push({ src: path, caption: f.name.replace(/\.\w+$/, '').replace(/[-_]+/g, ' ') }); }
      lab.classList.remove('is-busy');
      changed({ structural: true }); openDrawer(S.open, true); toast(`${el.files.length} photo${el.files.length === 1 ? '' : 's'} added`);
    }
  });
  dr.addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (e.target.closest('[data-close]')) return closeDrawer();
    if (!t) return;
    if (t.dataset.publish !== undefined) return openPublish();
    // − / ＋ on a number: step it, as if typed
    if (t.dataset.step) { e.preventDefault(); const inp = t.parentElement.querySelector('input'); const n = (Number(inp.value) || 0) + Number(t.dataset.step); inp.value = Math.round(n * 1000) / 1000; inp.dispatchEvent(new Event('input', { bubbles: true })); return; }
    // − on a list: take the last one away (undo brings it back)
    if (t.dataset.sub) {
      e.preventDefault();
      const arr = get(S.site, t.dataset.sub), min = MIN[t.dataset.sub] || 0;
      if (arr.length <= min) return toast(`Keep at least ${min}`);
      snapshot(); arr.pop(); changed({ structural: true }); openDrawer(S.open, true); toast('Removed the last one', { label: 'Undo', run: undo }); return;
    }
    // skills and tags: × removes one
    if (t.dataset.unchip !== undefined) { e.preventDefault(); const w = t.closest('[data-chips]'); const arr = [...(get(S.site, w.dataset.chips) || [])]; arr.splice(+t.dataset.unchip, 1); setChips(w, arr); return; }
    // a photo in or out of the 3D grove
    if (t.dataset.grove !== undefined) {
      e.preventDefault();
      const it = get(S.site, 'gallery')[+t.closest('.ad-li__it').dataset.i];
      if (!it.grove && get(S.site, 'gallery').filter((x) => x.grove).length >= CAP3D.grove) return toast(`The grove holds ${CAP3D.grove} photos: take one out first`);
      snapshot(); it.grove = !it.grove; if (!it.grove) delete it.grove; changed({ structural: true }); openDrawer(S.open, true); return;
    }
    const li = t.closest('.ad-li__it');
    const L = SECTIONS.find((s) => s.key === S.open)?.list;
    if (t.dataset.add && get(S.site, t.dataset.add).length >= (MAX[t.dataset.add] || 99)) { e.preventDefault(); return toast(`At most ${MAX[t.dataset.add]} here`); }
    if (t.dataset.add) { e.preventDefault(); snapshot(); get(S.site, t.dataset.add).push(L.add()); changed({ structural: true }); openDrawer(S.open, true); const last = $$(`[data-list="${t.dataset.add}"] .ad-li__it`).pop(); if (last) { last.querySelector('details').open = true; last.scrollIntoView({ block: 'center' }); } return; }
    if (t.dataset.addblock !== undefined) { snapshot(); const b = newBlock(); S.site.customBlocks.push(b); S.site.layout.order.push(`cb:${b.id}`); changed({ structural: true }); openDrawer(S.open, true); const last = $$('[data-order] .ad-li__it').pop(); if (last) last.querySelector('details').open = true; return; }
    if (!li) return;
    e.preventDefault();
    const i = +li.dataset.i;
    const order = li.closest('[data-order]');
    const arr = order ? S.site.layout.order : get(S.site, li.closest('[data-list]').dataset.list);
    if (t.dataset.move) { const j = i + +t.dataset.move; if (j < 0 || j >= arr.length) return; snapshot(); [arr[i], arr[j]] = [arr[j], arr[i]]; changed({ structural: true }); openDrawer(S.open, true); return; }
    if (t.dataset.dup !== undefined) { snapshot(); const c = clone(arr[i]); if (c.id) c.id = Math.random().toString(36).slice(2, 8); arr.splice(i + 1, 0, c); changed({ structural: true }); openDrawer(S.open, true); return; }
    if (t.dataset.del !== undefined && !order && arr.length <= (MIN[li.closest('[data-list]').dataset.list] || 0)) return toast(`Keep at least ${MIN[li.closest('[data-list]').dataset.list]}`);
    if (t.dataset.del !== undefined) { snapshot(); arr.splice(i, 1); changed({ structural: true }); openDrawer(S.open, true); toast('Deleted', { label: 'Undo', run: undo }); return; }
    if (t.dataset.hide !== undefined) { snapshot(); const k = li.dataset.k, h = S.site.layout.hidden ||= []; const at = h.indexOf(k); if (at >= 0) h.splice(at, 1); else h.push(k); changed({ structural: true }); openDrawer(S.open, true); return; }
    if (t.dataset.delblock !== undefined) { snapshot(); const k = li.dataset.k; S.site.layout.order = S.site.layout.order.filter((x) => x !== k); S.site.layout.hidden = (S.site.layout.hidden || []).filter((x) => x !== k); S.site.customBlocks = S.site.customBlocks.filter((b) => `cb:${b.id}` !== k); changed({ structural: true }); openDrawer(S.open, true); toast('Block deleted', { label: 'Undo', run: undo }); }
  });
  // skills and tags: Enter or a comma adds what was typed (a pasted list adds them all); leaving the box adds it too
  const addChips = (inp) => {
    const w = inp.closest('[data-chips]'), add = inp.value.split(',').map((x) => x.trim()).filter(Boolean);
    if (!add.length) return;
    const cur = get(S.site, w.dataset.chips) || [];
    setChips(w, [...cur, ...add.filter((x) => !cur.some((c) => c.toLowerCase() === x.toLowerCase()))]);
    w.querySelector('[data-chipin]')?.focus();
  };
  dr.addEventListener('keydown', (e) => {
    const inp = e.target.closest?.('[data-chipin]');
    if (!inp) return;
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addChips(inp); }
    if (e.key === 'Backspace' && !inp.value) { const w = inp.closest('[data-chips]'); const arr = [...(get(S.site, w.dataset.chips) || [])]; if (arr.length) { arr.pop(); setChips(w, arr); w.querySelector('[data-chipin]')?.focus(); } }
  });
  dr.addEventListener('focusout', (e) => { const inp = e.target.closest?.('[data-chipin]'); if (inp?.value.trim()) addChips(inp); });
  // drag to reorder (any list, and the layout)
  let drag = null;
  dr.addEventListener('dragstart', (e) => { const li = e.target.closest?.('.ad-li__it'); if (!li || e.target.closest('input, textarea')) return; drag = li; li.classList.add('is-drag'); e.dataTransfer.effectAllowed = 'move'; });
  dr.addEventListener('dragover', (e) => { const li = e.target.closest?.('.ad-li__it'); if (drag && li && li.parentElement === drag.parentElement) { e.preventDefault(); li.classList.add('is-over'); } });
  dr.addEventListener('dragleave', (e) => e.target.closest?.('.ad-li__it')?.classList.remove('is-over'));
  dr.addEventListener('drop', (e) => {
    const li = e.target.closest?.('.ad-li__it');
    if (!drag || !li || li === drag || li.parentElement !== drag.parentElement) return;
    e.preventDefault();
    const order = li.closest('[data-order]');
    const arr = order ? S.site.layout.order : get(S.site, li.closest('[data-list]').dataset.list);
    snapshot();
    const [x] = arr.splice(+drag.dataset.i, 1);
    arr.splice(+li.dataset.i, 0, x);
    drag = null;
    changed({ structural: true }); openDrawer(S.open, true);
  });
  dr.addEventListener('dragend', () => { $$('.is-drag, .is-over').forEach((x) => x.classList.remove('is-drag', 'is-over')); drag = null; });

  $('#modal').addEventListener('click', (e) => {
    if (e.target.closest('[data-mclose]')) { $('#modal').hidden = true; return; }
    const j = e.target.closest('[data-jump]');
    if (j?.dataset.jump) { $('#modal').hidden = true; openDrawer(j.dataset.jump); }
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); openPublish(); }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.target.closest('input, textarea')) { e.preventDefault(); undo(); }
    if (e.key === 'Escape') { if (!$('#modal').hidden) $('#modal').hidden = true; else if (S.open) closeDrawer(); }
  });
  window.addEventListener('beforeunload', (e) => { if (diff(S.pub, S.site).length && Object.values(S.uploads).some((u) => u.sha)) { e.preventDefault(); e.returnValue = ''; } });
}

async function signOut() {
  await api('logout', { method: 'POST' });
  try { localStorage.removeItem('sv-admin'); } catch { /* blocked */ }
  location.reload();
}
async function restore(sha) {
  if (!confirm('Put this version back on the live site? (Your current version stays in History.)')) return;
  const r = await api('restore', { method: 'POST', body: { sha } });
  if (!r.ok) return toast(r.error || 'Restore failed');
  toast('Restored. The site updates in about a minute.');
  const l = await api('load');
  if (l.ok) { S.pub = l.site; S.base = l.base; S.site = clone(l.site); store.del(WORK); renderStatus(); renderCards(); writePreview(); }
  loadHistory(true);
}
async function loadVersion(sha) {
  const r = await api('version', { query: `&sha=${sha}` });
  if (!r.ok) return toast(r.error || 'Couldn’t open that version');
  snapshot();
  S.site = r.site;
  changed({ structural: true });
  toast('That version is in the editor now. Check the preview, then Publish to put it back.', { label: 'Undo', run: undo });
}

boot();
