// 告 · The live board: a lit notice board on two posts in front of the library. The left of it is GitHub, pulled live
// on every visit (api/github): the last half-year of contributions as a grid of squares, the year's total, the
// streak, the latest push. The right is LinkedIn: LinkedIn has no public feed to pull from, so it shows the profile,
// the posts listed in data.js (linkedinPosts) and, until there are some, the latest honours.
import * as THREE from 'three';
import { LAYOUT } from './land.js';
import { toon } from './toon.js';
import { profile, awards, linkedinPosts, headline } from '../data.js';

// where it stands, in the library's own units (see places.js: the open front faces +z), and which way it faces
export const FEED = { at: [20, 9.5, 18], n: [-0.3, 0.954], w: 14, h: 7 };

let pending = null;
// one request for the board and the study's desk
export function loadFeed() {
  pending ||= fetch('api/github').then((r) => r.json()).then((r) => (r?.ok ? r : null)).catch(() => null);
  return pending;
}

const GH = new Path2D('M12 .3a12 12 0 0 0-3.8 23.38c.6.11.82-.26.82-.58v-2.03c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.33-1.76-1.33-1.76-1.09-.74.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5 1 .1-.78.42-1.31.76-1.61-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.14-.3-.54-1.52.1-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6 0c2.28-1.55 3.29-1.23 3.29-1.23.64 1.66.24 2.88.12 3.18a4.65 4.65 0 0 1 1.23 3.22c0 4.61-2.8 5.62-5.48 5.92.42.36.81 1.1.81 2.22v3.29c0 .32.21.7.82.58A12 12 0 0 0 12 .3');
const IN = new Path2D('M20.45 20.45h-3.55v-5.57c0-1.33-.03-3.04-1.85-3.04-1.85 0-2.14 1.45-2.14 2.94v5.67H9.35V9h3.41v1.56h.05c.48-.9 1.64-1.85 3.37-1.85 3.6 0 4.27 2.37 4.27 5.46v6.28zM5.34 7.43a2.06 2.06 0 1 1 0-4.13 2.06 2.06 0 0 1 0 4.13zM7.12 20.45H3.56V9h3.56v11.45z');
const C = { bg: '#0d0a0e', line: 'rgba(244,242,238,.14)', paper: '#f4f2ee', soft: '#b9b2ab', dim: '#7d7570', red: '#e0182d', hot: '#ff4a5c', ki: '#ffd60a' };
const HEAT = ['#231c23', '#561523', '#8e1829', '#c8172c', '#ff4a5c'];
const F = { display: '"Anton", "Big Shoulders Display", Impact, sans-serif', body: '"Archivo", system-ui, sans-serif', mono: '"Azeret Mono", ui-monospace, monospace', jp: '"Dela Gothic One", sans-serif' };

export const ago = (iso) => {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  const d = Math.round(s / 86400);
  return d < 31 ? `${d}d ago` : `${Math.round(d / 30)}mo ago`;
};
const fmt = (n) => Number(n).toLocaleString('en-IN');

// text that never runs past its box: shrunk to fit, or cut with an ellipsis
function fit(x, text, maxW, size, weight, family) {
  let s = size;
  x.font = `${weight} ${s}px ${family}`;
  while (x.measureText(text).width > maxW && s > size * 0.6) { s -= 2; x.font = `${weight} ${s}px ${family}`; }
  if (x.measureText(text).width <= maxW) return text;
  let t = text;
  while (t.length > 1 && x.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}
function wrap(x, text, maxW, lines) {
  const words = String(text).split(/\s+/), out = [];
  let cur = '';
  for (const w of words) {
    const t = cur ? `${cur} ${w}` : w;
    if (x.measureText(t).width <= maxW) { cur = t; continue; }
    if (cur) out.push(cur);
    cur = w;
    if (out.length === lines) break;
  }
  if (out.length < lines && cur) out.push(cur);
  if (out.length === lines && words.join(' ').length > out.join(' ').length) {
    let last = out[lines - 1];
    while (last.length > 1 && x.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
    out[lines - 1] = `${last.trimEnd()}…`;
  }
  return out;
}
const label = (x, t, X, Y, color = C.dim, size = 24) => { x.font = `500 ${size}px ${F.mono}`; x.fillStyle = color; x.letterSpacing = '4px'; const s = t.toUpperCase(), w = x.measureText(s).width; x.fillText(s, X, Y); x.letterSpacing = '0px'; return w; };

function draw(x, W, H, data, state) {
  x.textBaseline = 'alphabetic'; x.textAlign = 'left';
  x.fillStyle = C.bg; x.fillRect(0, 0, W, H);
  // the top strip: what this is, and that it's live
  x.fillStyle = '#16060a'; x.fillRect(0, 0, W, 92);
  x.fillStyle = C.red; x.fillRect(0, 88, W, 4);
  x.font = `400 44px ${F.jp}`; x.fillStyle = C.hot; x.fillText('告', 56, 62);
  x.font = `700 34px ${F.body}`; x.fillStyle = C.paper; x.letterSpacing = '6px'; x.fillText('THE LIVE BOARD', 126, 58); x.letterSpacing = '0px';
  x.textAlign = 'right';
  const live = state === 'live';
  const lw = label(x, live ? `Live · pulled ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}` : state === 'loading' ? 'Connecting…' : 'Live feed resting', W - 56, 58, live ? C.ki : C.dim, 26);
  x.textAlign = 'left';
  if (live) { x.fillStyle = C.ki; x.beginPath(); x.arc(W - 56 - lw - 24, 49, 9, 0, Math.PI * 2); x.fill(); }

  // ---------- GitHub: the left three-fifths ----------
  const L = 64, R = 1176, cal = data?.calendar;
  x.save(); x.translate(L, 126); x.scale(2.3, 2.3); x.fillStyle = C.paper; x.fill(GH); x.restore();
  x.font = `700 40px ${F.body}`; x.fillStyle = C.paper; x.letterSpacing = '4px'; x.fillText('GITHUB', L + 76, 168); x.letterSpacing = '0px';
  label(x, `@${data?.user || 'sidvashisth2005'}`, L + 290, 166, C.soft, 26);
  // the year's total, big
  const total = cal?.total != null ? fmt(cal.total) : data?.publicRepos != null ? fmt(data.publicRepos) : '—';
  x.font = `400 200px ${F.display}`; x.fillStyle = C.paper; x.fillText(total, L - 6, 398);
  const tw = x.measureText(total).width;
  x.font = `700 34px ${F.body}`; x.fillStyle = C.hot; x.letterSpacing = '3px';
  x.fillText(cal?.total != null ? 'CONTRIBUTIONS' : 'PUBLIC REPOS', L + tw + 26, 336);
  x.fillStyle = C.soft; x.fillText(cal?.total != null ? 'IN THE LAST YEAR' : 'ON GITHUB', L + tw + 26, 382); x.letterSpacing = '0px';
  // half a year of squares, a column per week, the newest at the right
  const days = cal?.days || [];
  const first = days.length ? new Date(`${days[0][0]}T00:00:00Z`).getUTCDay() : 0;
  const cells = Math.max(26 * 7, days.length + first), cols = Math.ceil(cells / 7);
  const top = 432, pitch = Math.min((R - L) / cols, 300 / 7), sz = pitch * 0.84;
  for (let k = 0; k < cols * 7; k++) {
    const i = k - first, d = days[i];
    const cx = L + Math.floor(k / 7) * pitch, cy = top + (k % 7) * pitch;
    x.fillStyle = d ? HEAT[Math.min(4, d[2])] : i < 0 || !days.length ? HEAT[0] : 'rgba(0,0,0,0)';
    x.beginPath(); x.roundRect(cx, cy, sz, sz, 5); x.fill();
  }
  // three numbers under the grid
  const sy = top + 7 * pitch + 40;
  const st = cal ? [['Streak', `${cal.streak} ${cal.streak === 1 ? 'day' : 'days'}`], ['This week', fmt(cal.week)], ['Best day', cal.best ? fmt(cal.best.c) : '—']]
    : [['Public repos', data?.publicRepos != null ? fmt(data.publicRepos) : '—'], ['Followers', data?.followers != null ? fmt(data.followers) : '—'], ['Languages', data?.languages?.length ? String(data.languages.length) : '—']];
  st.forEach(([k, v], j) => {
    const X = L + j * 300;
    label(x, k, X, sy + 6, C.dim, 22);
    x.font = `400 64px ${F.display}`; x.fillStyle = j === 0 && cal?.streak ? C.ki : C.paper; x.fillText(v, X, sy + 76);
  });
  // the latest push
  const lt = data?.latest, ly = sy + 138;
  x.fillStyle = C.line; x.fillRect(L, ly - 34, R - L, 2);
  if (lt) {
    label(x, fit(x, `Last push · ${ago(lt.at)} · ${lt.repo}`, R - L, 24, 500, F.mono), L, ly + 4, C.ki, 24);
    x.fillStyle = C.paper; x.fillText(fit(x, lt.message || lt.repo, R - L, 36, 600, F.body), L, ly + 52);
  } else {
    label(x, state === 'loading' ? 'Pulling the latest activity…' : 'Everything is on the profile', L, ly + 4, C.dim, 24);
    x.font = `600 36px ${F.body}`; x.fillStyle = C.soft; x.fillText('github.com/sidvashisth2005', L, ly + 52);
  }

  // ---------- LinkedIn: the right two-fifths ----------
  x.fillStyle = C.line; x.fillRect(1236, 128, 2, H - 176);
  const P = 1296, PR = W - 64, PW = PR - P;
  x.fillStyle = '#0a66c2'; x.beginPath(); x.roundRect(P, 124, 56, 56, 10); x.fill();
  x.save(); x.translate(P + 9, 133); x.scale(1.6, 1.6); x.fillStyle = '#fff'; x.fill(IN); x.restore();
  x.font = `700 40px ${F.body}`; x.fillStyle = C.paper; x.letterSpacing = '4px'; x.fillText('LINKEDIN', P + 76, 168); x.letterSpacing = '0px';
  x.fillStyle = C.paper; x.fillText(fit(x, profile.name.toUpperCase(), PW, 88, 400, F.display), P, 286);
  x.fillStyle = C.soft; x.fillText(fit(x, headline, PW, 34, 500, F.body), P, 336);
  label(x, fit(x, 'Open to BD · growth · product, Q4 2026', PW, 22, 500, F.mono), P, 380, C.ki, 22);
  const posts = (linkedinPosts || []).slice(0, 3);
  let y = 454;
  label(x, posts.length ? 'Latest posts' : 'Latest honours', P, y, C.dim, 22);
  y += 22;
  const items = posts.length ? posts.map((p) => [p.date ? new Date(p.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Post', p.text])
    : awards.slice(0, 3).map((a) => [a.scope, a.title.replace(' · ', ' — ')]);
  for (const [k, t] of items) {
    x.fillStyle = C.line; x.fillRect(P, y + 6, PW, 2);
    label(x, k, P, y + 46, C.hot, 20);
    x.font = `600 32px ${F.body}`; x.fillStyle = C.paper;
    const lines = wrap(x, t, PW, posts.length ? 2 : 1);
    lines.forEach((ln, j) => x.fillText(ln, P, y + 90 + j * 38));
    y += 104 + (lines.length - 1) * 38;
  }
  label(x, fit(x, 'linkedin.com/in/siddhant-vashisth', PW, 22, 500, F.mono), P, H - 60, C.dim, 22);
}

export function buildFeed(scene, { mobile } = {}) {
  const { at, scale: k } = LAYOUT.library;
  const lf = Math.atan2(-at[0], -at[2]);
  const g = new THREE.Group();
  g.position.set(...at); g.scale.setScalar(k); g.rotation.y = lf;
  scene.add(g);
  const b = new THREE.Group();
  b.position.set(FEED.at[0], 0, FEED.at[2]);
  b.rotation.y = Math.atan2(FEED.n[0], FEED.n[1]);
  g.add(b);
  const { w, h } = FEED, cy = FEED.at[1];
  const wood = toon(0x3a2418), dark = toon(0x1a1416);
  // two posts, a frame, a little roof against the rain
  [-1, 1].forEach((s) => { const p = new THREE.Mesh(new THREE.BoxGeometry(0.7, cy + h / 2 + 0.6, 0.7), wood); p.position.set(s * (w / 2 - 1.2), (cy + h / 2 + 0.6) / 2, -0.45); p.castShadow = true; b.add(p); });
  const frame = new THREE.Mesh(new THREE.BoxGeometry(w + 0.7, h + 0.7, 0.5), dark);
  frame.position.set(0, cy, -0.3); frame.castShadow = true; b.add(frame);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 1.8, 0.45, 2), toon(0x2c2830));
  roof.position.set(0, cy + h / 2 + 0.75, 0.1); roof.rotation.x = -0.12; roof.castShadow = true; b.add(roof);
  const trim = new THREE.Mesh(new THREE.BoxGeometry(w + 1.9, 0.18, 2.05), toon(0xb8232c));
  trim.position.set(0, cy + h / 2 + 0.5, 0.12); trim.rotation.x = -0.12; b.add(trim);

  const W = 2048, H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const x = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = mobile ? 4 : 8;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, fog: false }));
  face.position.set(0, cy, 0.0);
  b.add(face);
  const paint = (data, state) => { draw(x, W, H, data, state); tex.needsUpdate = true; };
  paint(null, 'loading');
  return {
    group: g,
    // where the board is in the world, and the way it faces (for the camera and the free-roam colliders)
    update(data) { paint(data, data ? 'live' : 'resting'); },
  };
}
