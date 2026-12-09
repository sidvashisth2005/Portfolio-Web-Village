import * as THREE from 'three';
import { fbm, smooth, rng, Bins, box, paint, place, gableRoof, breathe } from './kit.js';
import { buildingMaterials } from './materials.js';
import { triToon, textTexture } from './toon.js';
import { grass, rock } from './textures.js';


// The valley: a flat village floor ringed by forested hills, a great cliff to the north carved with the village
// crest, a river with an arched bridge, the village wall, and an anime sunset over all of it.
export const LAYOUT = {
  wallR: 300,
  wallH: 40, // the village wall stands well above the rooftops
  gateZ: 300,
  riverZ: 150,
  arena: new THREE.Vector3(470, 0, -60),
  cliffZ: -385,
  // the other stops on the journey: [x, ground, z] and the radius kept clear of houses and trees
  // scale: each place is modelled at 1:1 and built bigger, so it reads from across the valley
  shrine: { at: [-440, 16, -30], clear: 120, scale: 1.5 },
  library: { at: [-160, 0, -102], clear: 52, scale: 1.4 },
  training: { at: [65, 0, -178], clear: 58, scale: 1.35 },
  memorial: { at: [84, 0, 214], clear: 46, scale: 1.5, ry: Math.PI }, // turned so the photographs have the village and the cliff behind them, not the wall
  mast: { at: [70, 294, -385], scale: 1.5 },
  summit: { at: [12, 294, -385], scale: 1.3 },
  // the residents' quarter: a terrace on the hillside outside the south-west wall (see quarter.js)
  quarter: { at: [-232, 12, 390], clear: 125 },
};
// the carved portrait sits left of the headquarters as seen from the main street, so the crest disc never hides it
export const FACE_X = -64;
// the cliff is tall enough for the face to tower over the village; the carving's centre height
export const CLIFF_H = 290;
export const FACE_Y = 162;
// a point in a place's own frame (modelled at 1:1, then scaled, and turned by ry about its centre) to the world
export function placeAt(key, x, y, z) {
  const { at: c, scale: k, ry = 0 } = LAYOUT[key], co = Math.cos(ry), si = Math.sin(ry);
  return [c[0] + (x * co + z * si) * k, c[1] + y * k, c[2] + (-x * si + z * co) * k];
}
export const reserved = (x, z) => ['shrine', 'library', 'training', 'memorial', 'quarter'].some((k) => Math.hypot(x - LAYOUT[k].at[0], z - LAYOUT[k].at[2]) < LAYOUT[k].clear);

export function heightAt(x, z) {
  const r = Math.hypot(x, z);
  let h = fbm(x * 0.0035 + 3, z * 0.0035 - 7) * 70 + fbm(x * 0.013, z * 0.013) * 12;
  h *= smooth(320, 560, r); // the village floor is flat
  h += smooth(650, 1300, r) * 180 * (0.6 + 0.8 * fbm(x * 0.002, z * 0.002)); // the far ring of mountains
  h += smooth(-420, -700, z) * smooth(900, 200, Math.abs(x)) * 160; // the mountain the cliff belongs to
  const a = LAYOUT.arena;
  h *= smooth(130, 230, Math.hypot(x - a.x, z - a.z)); // a level pad for the stadium
  if (z > LAYOUT.gateZ - 20) h *= smooth(24, 90, Math.abs(x)); // the road out of the gate runs level through the hills
  const s = LAYOUT.shrine.at; // the shrine stands on a levelled terrace in the western hills
  const k = smooth(120, 70, Math.hypot(x - s[0], z - s[2]));
  h += (s[1] - h) * k;
  const q = LAYOUT.quarter.at; // and the residents' quarter on its own, a little lower, outside the south-west wall
  return h + (q[1] - h) * smooth(150, 104, Math.hypot(x - q[0], z - q[2]));
}

// a soft round glow, for embers and lamps seen from afar
let dot = null;
function glowDot() {
  if (dot) return dot;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
  dot = new THREE.CanvasTexture(c);
  return dot;
}

const skyVert = 'varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const skyFrag = /* glsl */ `
uniform vec3 uTop, uMid, uLow, uSun, uSunDir;
uniform float uTime;
varying vec3 vDir;
float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += a * vn(p); p *= 2.07; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uLow, uMid, smoothstep(-0.05, 0.22, h));
  col = mix(col, uTop, smoothstep(0.2, 0.75, h));
  float sd = max(0.0, dot(d, uSunDir));
  // the sun: a flat disc, then a wide warm bloom along the horizon
  col += uSun * pow(sd, 18.0) * 0.55 + uSun * pow(sd, 3.0) * 0.18 * (1.0 - smoothstep(0.0, 0.4, h));
  col = mix(col, vec3(1.0, 0.93, 0.78), smoothstep(0.9975, 0.998, sd));
  // anime clouds: long flat banks, cut into hard bands of light and shade
  if (h > 0.0) {
    vec2 p = d.xz / (h + 0.18) * 0.7 + vec2(uTime * 0.003, 0.0);
    float n = fbm(p * vec2(0.45, 1.5));
    float c = smoothstep(0.6, 0.63, n);
    // each bank is lit along its lower, sunward edge and falls into dusky rose above
    float rim = smoothstep(0.6, 0.66, fbm(p * vec2(0.45, 1.5) + vec2(0.0, 0.06)));
    vec3 cShade = mix(uMid, vec3(0.75, 0.42, 0.45), 0.55);
    vec3 cLit = mix(uSun, vec3(1.0, 0.88, 0.72), 0.5);
    vec3 cc = mix(cLit, cShade, step(0.5, rim));
    cc = mix(cc, cLit, pow(sd, 4.0) * 0.6);
    col = mix(col, cc, c * smoothstep(0.02, 0.1, h) * (1.0 - smoothstep(0.35, 0.7, h)));
  }
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

// river water: stylised ripples that drift downstream, catching the sunset
const waterVert = 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition; }';
const waterFrag = /* glsl */ `
uniform float uTime;
uniform vec3 uDeep, uShine;
varying vec3 vW;
float h21(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }
void main() {
  vec2 p = vW.xz * vec2(0.08, 0.35) + vec2(uTime * 0.25, 0.0);
  float n = vn(p) * 0.6 + vn(p * 2.3 + 4.0) * 0.4;
  float line = smoothstep(0.62, 0.66, n) * (1.0 - smoothstep(0.7, 0.74, n));
  vec3 col = mix(uDeep, uShine, line * 0.9);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export async function buildLand(scene, { mobile, sunDir }) {
  const g = new THREE.Group();
  scene.add(g);
  const updates = [];

  // sky
  const skyU = {
    uTop: { value: new THREE.Color(0x2a0d2a) }, uMid: { value: new THREE.Color(0xb3263a) }, uLow: { value: new THREE.Color(0xff8a4a) },
    uSun: { value: new THREE.Color(0xffb36a) }, uSunDir: { value: sunDir.clone() }, uTime: { value: 0 },
  };
  g.add(new THREE.Mesh(new THREE.SphereGeometry(2600, 48, 24), new THREE.ShaderMaterial({ vertexShader: skyVert, fragmentShader: skyFrag, side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU })));
  updates.push((t) => { skyU.uTime.value = t; });

  await breathe();
  // terrain, coloured by height and slope: meadow, forest floor, rock, a little snow on the far peaks
  const size = 3600, seg = mobile ? 140 : 220;
  const tg = new THREE.PlaneGeometry(size, size, seg, seg);
  tg.rotateX(-Math.PI / 2);
  const pos = tg.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, heightAt(pos.getX(i), pos.getZ(i)));
  tg.computeVertexNormals();
  const col = new Float32Array(pos.count * 3), nrm = tg.attributes.normal;
  const meadow = new THREE.Color(0x6f8f3a), floor = new THREE.Color(0x3b5a2a), rockC = new THREE.Color(0x6e5a52), snow = new THREE.Color(0xf1e6e0), dirt = new THREE.Color(0x9b7a52);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), steep = 1 - nrm.getY(i);
    const r = Math.hypot(x, z);
    c.copy(r < 300 ? meadow : floor).lerp(dirt, r < 300 ? 0.15 * fbm(x * 0.05, z * 0.05) : 0);
    c.lerp(rockC, smooth(0.25, 0.5, steep) + smooth(160, 240, y) * 0.6);
    c.lerp(snow, smooth(250, 300, y));
    col.set([c.r, c.g, c.b], i * 3);
  }
  tg.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const terrain = new THREE.Mesh(tg, triToon(grass(), 0.06));
  g.add(terrain);

  const bins = new Bins();
  const r = rng(77);

  await breathe();
  // the cliff: a wall of stratified rock, its face carved with the village crest
  const cz = LAYOUT.cliffZ;
  const CH = CLIFF_H, YS = 210 / CH;
  const cg = new THREE.BoxGeometry(640, CH, 80, 110, 48, 6);
  const cp = cg.attributes.position;
  for (let i = 0; i < cp.count; i++) {
    const x = cp.getX(i), y = cp.getY(i) * YS, z = cp.getZ(i); // y: the old 210-high cliff's units, so its shape keeps its proportions
    const front = z > 0 ? 1 : 0, foot = smooth(40, -90, y); // the face leans back and spreads at its foot
    const n = fbm(x * 0.03 + 9, y * 0.04) - 0.5;
    const crack = Math.pow(Math.abs(Math.sin(x * 0.11 + fbm(y * 0.02, x * 0.01) * 6)), 12); // vertical fissures
    let zz = z + front * (n * 26 + foot * 34 - crack * 6 - smooth(-20, 90, y) * 14) + (fbm(x * 0.008, 3) - 0.5) * 34;
    // a smoothed face in the middle of the cliff, where the portrait is carved
    // (and a second, smaller one to the right for the crest)
    const face = front * Math.max(smooth(128, 112, Math.abs(x - FACE_X)) * smooth(-80, -60, y) * (1 - smooth(78, 94, y)), smooth(64, 50, Math.abs(x - 140)) * smooth(-30, -14, y) * (1 - smooth(52, 66, y)));
    zz += (36 - zz) * face;
    cp.setZ(i, zz);
    cp.setX(i, x * (1 + foot * 0.12) + (fbm(y * 0.05, x * 0.01) - 0.5) * 12);
    if (y > 70) cp.setY(i, cp.getY(i) + (fbm(x * 0.018, 7) - 0.45) * 60);
  }
  cg.computeVertexNormals();
  const cc = new Float32Array(cp.count * 3);
  for (let i = 0; i < cp.count; i++) {
    const y = cp.getY(i) * YS, band = Math.floor((y + 90 + fbm(cp.getX(i) * 0.01, 1) * 20) / 13) % 4;
    c.set([0xb08a70, 0x9a7764, 0xc29c7e, 0x8c6c5c][band]);
    c.lerp(new THREE.Color(0x5f4a44), smooth(0.2, 0.0, cg.attributes.normal.getY(i) + 0.2) * 0.25);
    c.lerp(new THREE.Color(0x4f7a30), smooth(78, 100, y) * 0.85); // moss and grass on the crown
    cc.set([c.r, c.g, c.b], i * 3);
  }
  cg.setAttribute('color', new THREE.BufferAttribute(cc, 3));
  const cliff = new THREE.Mesh(cg, triToon(rock(), 0.022));
  cliff.position.set(0, CH / 2 - 2, cz);
  g.add(cliff);
  await breathe();
  // the crest: a ring cut by one slash, 一閃 down its side, painted into the stone
  const crest = textTexture((x, w, h) => {
    x.clearRect(0, 0, w, h);
    // carved: a dark cut with a light lip below it, as stone catches the low sun
    const carve = (draw) => { x.save(); x.translate(0, w * 0.008); x.strokeStyle = x.fillStyle = 'rgba(255,214,180,.35)'; draw(); x.restore(); x.strokeStyle = x.fillStyle = 'rgba(46,18,18,.85)'; draw(); };
    x.textAlign = 'center'; x.textBaseline = 'middle';
    carve(() => { x.lineWidth = w * 0.04; x.beginPath(); x.arc(w * 0.42, h * 0.5, w * 0.31, 0, Math.PI * 2); x.stroke(); });
    carve(() => { x.font = `${w * 0.36}px "Dela Gothic One", sans-serif`; x.fillText('閃', w * 0.42, h * 0.53); });
    x.fillStyle = 'rgba(224,24,45,.9)';
    x.font = `${w * 0.13}px "Dela Gothic One", sans-serif`;
    x.fillText('一', w * 0.88, h * 0.36); x.fillText('閃', w * 0.88, h * 0.6);
  }, 1024, 1024);
  const crestM = new THREE.Mesh(new THREE.PlaneGeometry(96, 96), new THREE.MeshBasicMaterial({ map: crest, transparent: true, depthWrite: false, fog: true }));
  crestM.position.set(140, CH / 2 - 2 + 21 / YS, cz + 37);
  g.add(crestM);

  await breathe();
  // the cliff's monument, made for this village: the portfolio's own face carved into the rock, as the anime's
  // villages carve their leaders. The likeness is his photograph (img/carve-skin.webp, toned to sandstone); the
  // depth is a smooth bust raised out of the rock where img/carve.webp's alpha says the head is, with only a soft
  // trace of its relief (red) on top, so the stone never fights the photograph. 作る戦略家 is cut down its left side.
  const carve = new THREE.Group();
  carve.position.set(FACE_X, FACE_Y, cz + 36.4);
  g.add(carve);
  const CW = 210, CD = 22, CS = mobile ? 150 : 260;
  const load = (src) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = src; });
  Promise.all([load('img/carve.webp'), load('img/carve-skin.webp')]).then(([img, skinImg]) => {
    const W = img.width, H = img.height;
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const cx = cv.getContext('2d', { willReadFrequently: true }); // read back on the CPU: a GPU canvas stalls the page here
    cx.drawImage(img, 0, 0);
    const px = cx.getImageData(0, 0, W, H).data;
    const R = new Float32Array(W * H), A = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) { R[i] = px[i * 4] / 255; A[i] = px[i * 4 + 3] / 255; }
    // a separable box blur, run a few times (close to a gaussian): the bust from the alpha, wide; the relief, gentle
    const blur = (src, r, passes) => {
      let a = src, b = new Float32Array(W * H);
      for (let n = 0; n < passes; n++) {
        for (let y = 0; y < H; y++) { let acc = 0; for (let x = -r; x <= r; x++) acc += a[y * W + Math.min(W - 1, Math.max(0, x))]; for (let x = 0; x < W; x++) { b[y * W + x] = acc / (2 * r + 1); acc += a[y * W + Math.min(W - 1, x + r + 1)] - a[y * W + Math.max(0, x - r)]; } }
        for (let x = 0; x < W; x++) { let acc = 0; for (let y = -r; y <= r; y++) acc += b[Math.min(H - 1, Math.max(0, y)) * W + x]; for (let y = 0; y < H; y++) { a[y * W + x] = acc / (2 * r + 1); acc += b[Math.min(H - 1, y + r + 1) * W + x] - b[Math.max(0, y - r) * W + x]; } }
      }
      return a;
    };
    const bust = blur(A.slice(), Math.round(W / 26), 3), rel = blur(R.slice(), Math.round(W / 170), 2);
    // the outline: an even dark line cut all round the silhouette (grown out from the head's alpha), painted into
    // the portrait, so it reads the same on both sides whatever the light
    const grown = blur(A.slice(), Math.max(2, Math.round(W / 140)), 2);
    const sc = document.createElement('canvas');
    sc.width = W; sc.height = H;
    const sx = sc.getContext('2d', { willReadFrequently: true });
    sx.drawImage(skinImg, 0, 0, W, H);
    const sd = sx.getImageData(0, 0, W, H), d = sd.data;
    const ss = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    for (let i = 0; i < W * H; i++) {
      // beyond the head the photograph's backdrop becomes plain stone (the vertex colour gives it the cliff's tone),
      // with a little grain, so the slope melts into the rock and only the thin carved line is left
      const out = 1 - ss(0.02, 0.5, A[i]);
      if (out > 0) {
        const g = 192 + ((i * 2654435761) >>> 24) % 18 - 9;
        d[i * 4] += (g - d[i * 4]) * out; d[i * 4 + 1] += (g - 8 - d[i * 4 + 1]) * out; d[i * 4 + 2] += (g - 16 - d[i * 4 + 2]) * out;
      }
      const line = ss(0.06, 0.32, grown[i]) * (1 - ss(0.5, 0.9, A[i])) * 0.72;
      if (line <= 0) continue;
      d[i * 4] += (58 - d[i * 4]) * line; d[i * 4 + 1] += (36 - d[i * 4 + 1]) * line; d[i * 4 + 2] += (28 - d[i * 4 + 2]) * line;
    }
    sx.putImageData(sd, 0, 0);
    const skin = new THREE.CanvasTexture(sc);
    skin.colorSpace = THREE.SRGBColorSpace;
    skin.anisotropy = 4;
    const sample = (arr, u, v) => arr[Math.min(H - 1, Math.max(0, Math.round((1 - v) * (H - 1)))) * W + Math.min(W - 1, Math.max(0, Math.round(u * (W - 1))))];
    // the bust rises from nothing at the silhouette (no step, so no wall that shows from one side), and well beyond
    // the outline the plane sinks gently under the rock
    const depth = (u, v) => { const b = sample(bust, u, v), k = ss(0.45, 1, b); return k * k * CD + k * sample(rel, u, v) * 4 - (1 - ss(0.14, 0.42, b)) * 5; };
    const geo = new THREE.PlaneGeometry(CW, CW, CS, CS);
    const p = geo.attributes.position, uv = geo.attributes.uv;
    const col = new Float32Array(p.count * 3), rockC = new THREE.Color(0xa88470), c2 = new THREE.Color(), white = new THREE.Color(0xf4ebe4); // (a touch of stone over the photograph's warmth)
    for (let i = 0; i < p.count; i++) {
      const u = uv.getX(i), v = uv.getY(i), a = sample(A, u, v);
      p.setZ(i, depth(u, v));
      // the portrait colours the bust; around it the plane takes the cliff's own stone
      c2.copy(rockC).lerp(white, a);
      col.set([c2.r, c2.g, c2.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.computeVertexNormals();
    // smooth light, not toon bands: the photograph carries the features, the bust's roundness the light and shade;
    // a share of the portrait's own light keeps it readable in the cliff's evening shadow
    const m = new THREE.MeshLambertMaterial({ map: skin, vertexColors: true, emissive: 0x7a6458, emissiveMap: skin, emissiveIntensity: 0.45 });
    const relief = new THREE.Mesh(geo, m);
    relief.receiveShadow = false;
    carve.add(relief);
    // the tilak: a red ember in the stone (its place found in the portrait when the maps were baked)
    const TU = 0.4884, TV = 0.7106;
    const ember = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowDot(), color: 0xff2a3d, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false }));
    ember.position.set((TU - 0.5) * CW, (TV - 0.5) * CW + 1, depth(TU, TV) + 1.5);
    ember.scale.set(6, 10, 1);
    carve.add(ember);
    updates.push((t) => { ember.material.opacity = 0.5 + Math.sin(t * 2.2) * 0.2; });
  }).catch(() => {});
  const cut = textTexture((x, w, h) => {
    x.clearRect(0, 0, w, h);
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `${w * 0.78}px "Dela Gothic One", sans-serif`;
    [...'作る戦略家'].forEach((ch, i) => {
      const y = h * (0.1 + i * 0.2);
      x.fillStyle = 'rgba(255,214,180,.3)'; x.fillText(ch, w / 2, y + w * 0.03);
      x.fillStyle = 'rgba(52,22,20,.85)'; x.fillText(ch, w / 2, y);
    });
  }, 160, 800);
  const cutM = new THREE.Mesh(new THREE.PlaneGeometry(18, 90), new THREE.MeshBasicMaterial({ map: cut, transparent: true, depthWrite: false, fog: true }));
  cutM.position.set(FACE_X - CW * 0.6, FACE_Y, cz + 37.2);
  g.add(cutM);

  await breathe();
  // river and banks
  const rz = LAYOUT.riverZ;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(1200, 18, 1, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    vertexShader: waterVert, fragmentShader: waterFrag,
    uniforms: { uTime: { value: 0 }, uDeep: { value: new THREE.Color(0x2c4f6a) }, uShine: { value: new THREE.Color(0xffc48a) } },
  }));
  water.position.set(0, 0.25, rz);
  g.add(water);
  updates.push((t) => { water.material.uniforms.uTime.value = t; });
  [-1, 1].forEach((s) => bins.add('stone', box(1200, 1.4, 2, 0x8d7d70, { at: [0, 0.5, rz + s * 10] })));

  // the arched bridge on the main street: a curved deck with red rails
  const span = 30, steps = 14;
  for (let i = 0; i < steps; i++) {
    const t0 = i / steps, t1 = (i + 1) / steps;
    const z0 = rz + span / 2 - t0 * span, z1 = rz + span / 2 - t1 * span;
    const y0 = Math.sin(t0 * Math.PI) * 3.4 + 1.2, y1 = Math.sin(t1 * Math.PI) * 3.4 + 1.2;
    const len = Math.hypot(z1 - z0, y1 - y0), ang = Math.atan2(y1 - y0, z0 - z1);
    bins.add('wood', box(13, 0.5, len + 0.1, 0x6b4630, { at: [0, (y0 + y1) / 2, (z0 + z1) / 2], rot: [ang, 0, 0] }));
    [-6.2, 6.2].forEach((x) => {
      bins.add('red', box(0.35, 0.35, len + 0.1, 0xc0262e, { at: [x, (y0 + y1) / 2 + 2.2, (z0 + z1) / 2], rot: [ang, 0, 0] }));
      if (i % 2 === 0) bins.add('red', box(0.4, 2.3, 0.4, 0xc0262e, { at: [x, y0 + 1.1, z0] }));
    });
  }

  await breathe();
  // the village wall: a great ring that towers over the rooftops. A battered stone footing, a plastered curtain
  // with a timber band and a tiled coping, buttresses at intervals and a watchtower every few hundred metres,
  // broken only at the gate (whose towers close the gap: see village.js)
  const W = LAYOUT.wallR, WH = LAYOUT.wallH, T = 12, SEG = mobile ? 180 : 320;
  const gapA = 0.125; // half the gate's opening, as an angle
  const offGate = (a) => Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2)));
  const at = (a, rOff, y, ry) => new THREE.Matrix4().compose(new THREE.Vector3(Math.cos(a) * (W + rOff), y, Math.sin(a) * (W + rOff)), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(1, 1, 1));
  // the wall is one true ring, not a string of straight panels: each face a slice of a cylinder (three.js measures
  // its angle from +z, where the gate is, so the slice simply leaves the gate's opening out)
  const T0 = gapA, TL = Math.PI * 2 - gapA * 2;
  const flip = (geo) => { // turn a face inside out: for the faces that look in toward the village
    const P = geo.attributes.position, Nn = geo.attributes.normal, U = geo.attributes.uv, C = geo.attributes.color;
    for (let i = 0; i < P.count; i += 3) for (const at2 of [P, Nn, U, C]) { if (!at2) continue; const k = at2.itemSize; for (let j = 0; j < k; j++) { const t = at2.array[(i + 1) * k + j]; at2.array[(i + 1) * k + j] = at2.array[(i + 2) * k + j]; at2.array[(i + 2) * k + j] = t; } }
    for (let i = 0; i < Nn.array.length; i++) Nn.array[i] = -Nn.array[i];
    return geo;
  };
  const band = (rTop, rBot, h, y, color, inward, tile) => {
    const geo = paint(new THREE.CylinderGeometry(rTop, rBot, h, SEG, 1, true, T0, TL).translate(0, y + h / 2, 0), color);
    if (tile) { const uv = geo.attributes.uv, around = (TL * (rTop + rBot)) / 2 / tile, up = Math.hypot(h, rTop - rBot) / tile; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * around, uv.getY(i) * up); }
    return inward ? flip(geo) : geo;
  };
  const ledge = (r0, r1, y, color) => paint(new THREE.RingGeometry(r0, r1, SEG, 1, -Math.PI / 2 + gapA, TL).rotateX(-Math.PI / 2).translate(0, y, 0), color);
  const F = T / 2 + 1.8; // the footing stands out from both faces
  bins.add('stone', band(W + F, W + F + 0.8, 11, 0, 0x6f625b)); // the footing, battered: a little wider at the foot
  bins.add('stone', band(W - F, W - F - 0.8, 11, 0, 0x6f625b, true));
  bins.add('stone', ledge(W - F, W + F, 11, 0x5a4f49));
  bins.add('plaster', band(W + T / 2, W + T / 2, WH - 11, 11, 0xe9dcc6)); // the plastered curtain, both faces
  bins.add('plaster', band(W - T / 2, W - T / 2, WH - 11, 11, 0xe9dcc6, true));
  [[WH - 5, 1.2, 0x4a2e22], [WH - 1.6, 1.6, 0x3a2418]].forEach(([y, h, c]) => { // the timber bands under the eaves
    bins.add('wood', band(W + T / 2 + 0.3, W + T / 2 + 0.3, h, y, c));
    bins.add('wood', band(W - T / 2 - 0.3, W - T / 2 - 0.3, h, y, c, true));
  });
  // the coping: a tiled roof all the way round, a rounded ridge on top, overhanging both faces
  const O = T / 2 + 2, RISE = 3.4;
  bins.add('roof', band(W + 0.6, W + O, RISE, WH, 0x4a4552, false, 0.9));
  bins.add('roof', band(W - 0.6, W - O, RISE, WH, 0x4a4552, true, 0.9));
  bins.add('roof', paint(new THREE.TorusGeometry(W, 0.9, 6, SEG, TL).rotateX(Math.PI / 2).rotateY(-(Math.PI / 2 + gapA)).translate(0, WH + RISE, 0).toNonIndexed(), 0x2a2228));
  // buttresses, on both faces, every twelve metres or so
  const nb = Math.round((2 * Math.PI * W) / 12);
  for (let i = 0; i < nb; i++) {
    const a = (i / nb) * Math.PI * 2;
    if (offGate(a) < gapA + 0.03) continue;
    const ry = -a + Math.PI / 2;
    [-1, 1].forEach((side) => bins.add('stone', box(3.2, WH - 4, 3.6, 0x7f6f66, { at: [Math.cos(a) * (W + side * (T / 2 + 1.6)), (WH - 4) / 2, Math.sin(a) * (W + side * (T / 2 + 1.6))], rot: [0, ry, 0] })));
  }
  // watchtowers: square keeps standing proud of the wall, two tiers of roof, a lit window toward the village
  const towers = mobile ? 10 : 14;
  for (let i = 0; i < towers; i++) {
    const a = Math.PI / 2 + ((i + 0.5) / towers) * Math.PI * 2;
    if (offGate(a) < gapA + 0.2) continue;
    const ry = -a + Math.PI / 2, TH = WH + 16, TW = 16;
    const put = (geo, y) => geo.applyMatrix4(at(a, 0, y, ry));
    bins.add('stone', put(box(TW + 4, 14, TW + 4, 0x6f625b), 7));
    bins.add('plaster', put(box(TW, TH - 14, TW, 0xe9dcc6), 14 + (TH - 14) / 2));
    bins.add('wood', put(box(TW + 0.6, 1.2, TW + 0.6, 0x4a2e22), WH - 4.5));
    bins.addAll(gableRoof(TW, TW, 3.2, 2.4, 0x3a3540).map((p) => ['roof', p]), at(a, 0, WH + 2, ry));
    bins.add('plaster', put(box(TW - 5, 8, TW - 5, 0xe9dcc6), WH + 8));
    bins.addAll(gableRoof(TW - 5, TW - 5, 3.6, 2, 0x3a3540).map((p) => ['roof', p]), at(a, 0, WH + 12, ry));
    bins.add('lit', put(box(3.4, 3.6, 0.3, 0xffc46a), WH + 8.2).applyMatrix4(new THREE.Matrix4().makeTranslation(-Math.cos(a) * (TW / 2 - 2.35), 0, -Math.sin(a) * (TW / 2 - 2.35))));
  }

  const bm = buildingMaterials();
  const mats = { stone: bm.stone, plaster: bm.plaster, wood: bm.wood, red: bm.wood, roof: bm.roof, lit: new THREE.MeshBasicMaterial({ vertexColors: true }) };
  bins.build(mats, g);
  return { group: g, mats, update: (t) => updates.forEach((f) => f(t)) };
}
