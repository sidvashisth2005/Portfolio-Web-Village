import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// Small modelling kit: coloured, placed pieces that merge into one mesh per material (few draw calls for a whole village).

// seeded random, so the village is the same on every visit
export function rng(seed = 1) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  // the state can be saved and restored, to replay a stretch of draws exactly
  r.save = () => s;
  r.load = (v) => { s = v; };
  return r;
}

// Building the world is a lot of work for one frame: long builders await breathe() as they go, which hands the main
// thread back to the browser (input, paint) whenever about 10ms of work has piled up since it last did.
let _since = 0;
export async function breathe() {
  const now = performance.now();
  if (!_since) _since = now;
  if (now - _since < 10) return;
  await new Promise((r) => setTimeout(r, 0));
  _since = performance.now();
}

// value noise and fbm for terrain and rock
const P = new Uint8Array(512);
{
  const r = rng(1234);
  const p = [...Array(256).keys()];
  for (let i = 255; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) P[i] = p[i & 255];
}
const fade = (t) => t * t * (3 - 2 * t);
export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const h = (i, j) => P[(P[(xi + i) & 255] + yi + j) & 255] / 255;
  const u = fade(xf), v = fade(yf);
  return (h(0, 0) * (1 - u) + h(1, 0) * u) * (1 - v) + (h(0, 1) * (1 - u) + h(1, 1) * u) * v;
}
export function fbm(x, y, oct = 4) {
  let a = 0.5, f = 1, s = 0, n = 0;
  for (let i = 0; i < oct; i++) { s += a * noise(x * f, y * f); n += a; a *= 0.5; f *= 2.03; }
  return s / n;
}
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// geometry pieces carry a vertex colour; transform then collect
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
export function paint(geo, color) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
export function place(geo, { at = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1] } = {}) {
  _m.compose(_p.set(...at), _q.setFromEuler(_e.set(...rot)), _s.set(...scale));
  geo.applyMatrix4(_m);
  return geo;
}

// a bin of pieces per material, merged at the end
export class Bins {
  constructor() { this.bins = new Map(); }
  add(key, geo) { if (!this.bins.has(key)) this.bins.set(key, []); this.bins.get(key).push(geo); return geo; }
  // add a whole group's pieces, transformed by a parent matrix (a house placed and turned on its lot)
  addAll(list, matrix) { list.forEach(([key, g]) => this.add(key, g.applyMatrix4(matrix))); }
  // shadows: the built meshes cast the sun's shadows and take them (cast: false for things too small to matter)
  build(materials, parent, { cast = true, receive = true } = {}) {
    for (const [key, list] of this.bins) {
      if (!list.length || !materials[key]) continue;
      const geo = mergeGeometries(list, false);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, materials[key]);
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = cast && key !== 'lit' && key !== 'glass';
      mesh.receiveShadow = receive && key !== 'lit';
      parent.add(mesh);
    }
    this.bins.clear();
  }
}

// pieces, built at the origin and placed later
export const box = (w, h, d, color, o) => place(paint(new THREE.BoxGeometry(w, h, d), color), o);
export const cyl = (rt, rb, h, seg, color, o) => place(paint(new THREE.CylinderGeometry(rt, rb, h, seg), color), o);
export const sphere = (r, color, o, ws = 10, hs = 8) => place(paint(new THREE.SphereGeometry(r, ws, hs), color), o);

// a pitched roof: two tiled slabs meeting at a ridge, overhanging the walls, with gable ends.
// UVs run in metres so a tile texture repeats at the same size on every roof.
export function gableRoof(w, d, rise, over, color, tile = 0.9) {
  const out = [];
  const half = w / 2 + over;
  const slope = Math.hypot(half, rise);
  const ang = Math.atan2(rise, half);
  for (const s of [-1, 1]) {
    const g = new THREE.BoxGeometry(slope, 0.35, d + over * 2);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * slope / tile, uv.getY(i) * (d + over * 2) / tile);
    out.push(place(paint(g, color), { at: [s * half / 2, rise / 2, 0], rot: [0, 0, -s * ang] }));
  }
  // ridge cap
  out.push(place(paint(new THREE.BoxGeometry(0.7, 0.5, d + over * 2 + 0.3), 0x2a2228), { at: [0, rise + 0.1, 0] }));
  return out;
}
// the triangle under a gable, as wall
export function gableEnd(w, rise, depth, color) {
  const sh = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, rise)]);
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  return paint(g, color);
}

// a tile texture: three rows of three clay tiles (kawara) to the 0.9 m repeat, each a rounded channel lit on one
// side, the row above overlapping it with a dark lip, every tile fired a little lighter or darker than the next and
// stained toward its lower edge; multiplied with each roof's colour
let tileTex = null;
export function roofTiles() {
  if (tileTex) return tileTex;
  const S = 192, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), d = img.data, r = rng(4242);
  const N = 3, T = S / N, shade = Array.from({ length: N * N }, () => 0.86 + r() * 0.2);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const row = Math.floor(y / T), off = (row % 2) * T * 0.5, col = Math.floor(((x + off) % S) / T);
    const u = (((x + off) % S) % T) / T, v = (y % T) / T;
    // the channel: brighter on the crown, dark in the joint between two tiles
    const crown = Math.sin(u * Math.PI);
    let k = 0.45 + 0.6 * Math.pow(crown, 0.6);
    k *= shade[row * N + col];
    k *= 1 - 0.22 * Math.pow(v, 3); // grime toward the lower edge
    if (v > 0.9) k *= 0.45 + (1 - v) * 3; // the lip of the next row down overlapping it
    if (v < 0.06) k *= 1.12; // the exposed top of the tile catches the light
    k *= 0.94 + r() * 0.1;
    const i = (y * S + x) * 4, val = Math.max(0, Math.min(255, 255 * k));
    d[i] = val; d[i + 1] = val * 0.985; d[i + 2] = val * 0.97; d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  tileTex = new THREE.CanvasTexture(c);
  tileTex.wrapS = tileTex.wrapT = THREE.RepeatWrapping;
  tileTex.colorSpace = THREE.SRGBColorSpace;
  tileTex.anisotropy = 8;
  return tileTex;
}

// a lattice (kōshi): one slat and one gap across u, the gap see-through (draw it with alphaTest), multiplied with the
// piece's colour, so dark wood slats over a shop window and white plaster slats over an upper window share it
let latTex = null;
export function latticeTex() {
  if (latTex) return latTex;
  const c = document.createElement('canvas');
  c.width = 32; c.height = 8;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 32, 8);
  const gr = g.createLinearGradient(0, 0, 20, 0);
  gr.addColorStop(0, '#bdbdbd'); gr.addColorStop(0.35, '#ffffff'); gr.addColorStop(1, '#9a9a9a');
  g.fillStyle = gr; g.fillRect(0, 0, 20, 8);
  latTex = new THREE.CanvasTexture(c);
  latTex.wrapS = latTex.wrapT = THREE.RepeatWrapping;
  latTex.colorSpace = THREE.SRGBColorSpace;
  latTex.magFilter = THREE.NearestFilter;
  return latTex;
}
// uv in metres: a texture keeps its size on any piece (tile rows, lattice slats)
export function metric(geo, w, h, unit) {
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / unit, uv.getY(i) * h / unit);
  return geo;
}
