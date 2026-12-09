// The Arc in 3D: a hidden shinobi village at sunset. One canvas, one camera: scroll carries it along a rail from
// the great gate, down the main street, past the tower, over the village and into the exam stadium; Free roam
// hands it to the visitor (WASD + drag). The text is HTML over the world (see world.html).
import * as THREE from 'three';
import Lenis from 'lenis';
import { buildLand, heightAt, LAYOUT, FACE_X, FACE_Y, placeAt } from './land.js';
import { buildVillage } from './village.js';
import { buildForest, buildLeaves } from './nature.js';
import { buildArena, ARENA } from './arena.js';
import { createPost } from './post.js';
import { buildPlaces } from './places.js';
import { buildQuarter } from './quarter.js';
import { buildFeed, loadFeed, FEED } from './feed.js';
import { createRoom, HOST } from './room.js';
import { initResidents } from './residents.js';
import { initFounder } from './founder.js';
import { buildLife } from './life.js';
import { buildAtmos } from './atmos.js';
import { duskEnvironment } from './materials.js';
import { panelsHTML, wirePanels } from './panels.js';
import { guard } from '../ui/guard.js';
import { initScroll } from './scroll.js';
import { createAmbience } from './ambience.js';
import { stats, moves, dojos, gallery, NUM, rack, shelf, arc, ring, HALF, PHOTO_SHOTS } from './wdata.js';
import { site, PREVIEW, LIVE } from '../data.js';
import { bindDOM, word } from '../bind.js';

// the admin's preview frame: the page's own copy from the unsaved draft
if (PREVIEW || LIVE.on) bindDOM(site);
if (PREVIEW) document.documentElement.classList.add('is-preview');

guard();
const $ = (s) => document.querySelector(s);
const mobile = window.matchMedia('(max-width: 760px)').matches || window.matchMedia('(pointer: coarse)').matches;
const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const canvas = $('#w-canvas');


// ---------- loader ----------
const bars = document.querySelectorAll('.wl__bar i');
let loaded = 0;
const setLoad = (p) => { loaded = Math.max(loaded, p); bars.forEach((b) => (b.style.transform = `scaleX(${loaded})`)); };
setLoad(0.08);
const tick = () => new Promise((r) => setTimeout(r, 0));

// ---------- renderer, scene, camera, light ----------
// three needs WebGL 2; without it the full site is the world
let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch {
  window.location.replace('./?site=2d');
  throw new Error('no WebGL 2');
}
// A machine drawing WebGL in software (no GPU, or a blocked one) can't keep up at full resolution: render at
// three-quarter size there and let the browser scale the frame up. Everyone with a GPU gets the full one.
const soft = (() => {
  try {
    const gl = renderer.getContext();
    let name = gl.getParameter(gl.RENDERER) || '';
    if (/^webkit webgl$/i.test(name)) { const ext = gl.getExtension('WEBGL_debug_renderer_info'); if (ext) name = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || name; }
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
  } catch { return false; }
})();
// Dynamic resolution: the frame starts at the screen's own sharpness (within reason) and the render loop trades it
// for frame rate as it goes (see adapt()): a phone that struggles drops toward half resolution and the image stays
// smooth, one with headroom climbs back up. A software renderer starts low and stays there.
const PR_MAX = soft ? 0.75 : Math.min(window.devicePixelRatio || 1, mobile ? 1.6 : 1.75), PR_MIN = soft ? 0.6 : mobile ? 0.55 : 0.75;
let pr = soft ? 0.75 : Math.min(PR_MAX, mobile ? 1.25 : PR_MAX);
renderer.setPixelRatio(pr);
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xd8704e, mobile ? 320 : 420, mobile ? 1500 : 1900);
const camera = new THREE.PerspectiveCamera(mobile ? 60 : 48, 1, 0.5, 4000);
const post = createPost(renderer, { ao: soft ? 8 : mobile ? 6 : 12 });

// a low sun in the west-north-west: long warm light, cool violet shade
const sunDir = new THREE.Vector3(-0.62, 0.2, -0.5).normalize();
// (the light itself comes from a little higher than the sun's disc in the sky, so the shadows it casts are long but
// still fall within a street's width of the house that casts them)
const lightDir = new THREE.Vector3(-0.62, 0.34, -0.5).normalize();
const sun = new THREE.DirectionalLight(0xffc49a, 3.2);
sun.position.copy(lightDir).multiplyScalar(500);
scene.add(sun, new THREE.HemisphereLight(0xffa98a, 0x3a3a5a, 0.85), new THREE.AmbientLight(0x6a4a6a, 0.28));
// the buildings are lit like real ones: the dusk sky reflected in their glass and tiles, and fill light from it
scene.environment = duskEnvironment(renderer, sunDir);
scene.environmentIntensity = 0.35;

// The sun's shadows: long, at this hour. One shadow map that travels with the camera, covering the ground ahead
// of it (wider the higher the camera flies), snapped to whole texels so the edges don't crawl as it moves. It is
// redrawn only when that window moves, and now and then for the things that move on their own. Not on a machine
// drawing in software (?hq forces them, to test).
const SHADOWS = !soft || /[?&]hq\b/.test(location.search);
if (/[?&]hq\b/.test(location.search)) window.__w = { renderer, scene, sun, camera, lights: scene.children.filter((o) => o.isLight) };
const shadow = (() => {
  if (!SHADOWS) return { update() {} };
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const size = mobile ? 1024 : 2048;
  sun.castShadow = true;
  sun.shadow.mapSize.set(size, size);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.5;
  sun.shadow.radius = 3;
  const sc = sun.shadow.camera;
  sc.near = 10; sc.far = 1800;
  scene.add(sun.target);
  const fwd = new THREE.Vector3(), c = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(up, lightDir).normalize(), lup = new THREE.Vector3().crossVectors(lightDir, right).normalize();
  let key = '', n = 0, f = 0;
  return {
    every: mobile ? 2 : 1, // redraw at most every this many frames (more, on a device that struggles: see adapt())
    update() {
      if (++f % this.every) return;
      camera.getWorldDirection(fwd);
      // the window: half-width from the camera's height, in steps (so it changes size rarely)
      const want = THREE.MathUtils.clamp(55 + camera.position.y * 1.3, 60, mobile ? 220 : 320);
      const half = Math.pow(1.25, Math.ceil(Math.log(want) / Math.log(1.25)));
      fwd.y = 0; if (fwd.lengthSq() < 1e-4) fwd.set(0, 0, -1); fwd.normalize();
      c.copy(camera.position).addScaledVector(fwd, half * 0.55);
      c.y = Math.max(0, camera.position.y - 40) * 0.3;
      // snap the centre to the shadow map's texels, in the light's own frame
      const tex = (2 * half) / size;
      const a = Math.round(c.dot(right) / tex) * tex, b = Math.round(c.dot(lup) / tex) * tex, d = c.dot(lightDir);
      c.copy(right).multiplyScalar(a).addScaledVector(lup, b).addScaledVector(lightDir, d);
      const k = `${a.toFixed(2)}|${b.toFixed(2)}|${half}`;
      if (k !== key || ++n > 8) {
        key = k; n = 0;
        sc.left = sc.bottom = -half; sc.right = sc.top = half;
        sc.updateProjectionMatrix();
        sun.target.position.copy(c);
        sun.position.copy(c).addScaledVector(lightDir, 900);
        sun.target.updateMatrixWorld();
        renderer.shadowMap.needsUpdate = true;
      }
    },
  };
})();

const portrait = new Promise((res, rej) => new THREE.TextureLoader().load(mobile ? 'img/hero-ink-m.webp' : 'img/hero-ink.webp', (t) => { t.colorSpace = THREE.SRGBColorSpace; res(t); }, undefined, rej));

let land, village, arena, leaves, places, quarter, life, atmos, feed;
loadFeed(); // GitHub, asked for while the village builds
async function build() {
  // painted signs use the site's fonts, so wait for them first
  // the land has no lettering: raise it while the fonts arrive
  const fonts = Promise.all([
    document.fonts.load('900 100px "Big Shoulders Display"'), document.fonts.load('100px "Dela Gothic One"', '作る戦略家一閃大会勝修行光伝巻力技戦影第章門'),
    document.fonts.load('500 20px "Azeret Mono"'), document.fonts.load('100px "Anton"'), document.fonts.load('700 20px "Archivo"'),
  ]).catch(() => {});
  land = await buildLand(scene, { mobile, sunDir });
  setLoad(0.3); performance.mark('w:land'); await tick();
  await fonts;
  setLoad(0.35); performance.mark('w:fonts');
  village = await buildVillage(scene, { mobile, portrait, heightAt });
  setLoad(0.55); performance.mark('w:village'); await tick();
  buildForest(scene, { mobile, heightAt });
  setLoad(0.7); await tick();
  arena = buildArena(scene, { mobile });
  await tick();
  places = buildPlaces(scene, { mobile });
  feed = buildFeed(scene, { mobile });
  await tick();
  quarter = await buildQuarter(scene, { mobile });
  life = buildLife(scene, { mobile });
  leaves = buildLeaves(scene, { mobile });
  atmos = buildAtmos(scene, { mobile, heightAt, colliders: village?.colliders });
  // everything lit takes the sun's shadows (what casts them is set where it's built: the buildings, the trees)
  scene.traverse((o) => { if (o.isMesh && (o.material?.isMeshToonMaterial || o.material?.isMeshStandardMaterial)) o.receiveShadow = true; });
  setLoad(0.82); performance.mark('w:built');
  resize();
  railPose(0, camera.position, camera.quaternion);
  // compile and link every shader up front, a part of the world at a time (so the page stays responsive), for the
  // target the world actually renders into: the post pass's buffer
  renderer.setRenderTarget(post.target);
  for (const part of scene.children.filter((o) => !o.isLight).flatMap((o) => (o.isGroup ? o.children : [o]))) {
    renderer.compile(part, camera, scene);
    renderer.info.programs.forEach((pr) => pr.getUniforms()); // waits for the link here, not in the first frame
    await tick();
  }
  renderer.setRenderTarget(null); performance.mark('w:compiled');
  await portrait.catch(() => {});
  // the grove's photographs: on the GPU before the curtain lifts, so none of them pops in later (but never hold the
  // world back for long on a slow connection)
  const pics = await Promise.race([places.ready, new Promise((r) => setTimeout(() => r([]), mobile ? 2500 : 4000))]);
  pics.forEach((t) => t && renderer.initTexture(t));
  setLoad(1);
}

// ---------- the rail ----------
// where the camera is and what it looks at, stop by stop (each stop gets an equal share of the scroll).
const G = LAYOUT.gateZ, A = ARENA;
// a point near one of the places, in its own 1:1 units (the places are built bigger by their scale)
const P = placeAt;
const [LX, , LZ] = LAYOUT.library.at, LK = LAYOUT.library.scale;
const LF = [-LX / Math.hypot(LX, LZ), -LZ / Math.hypot(LX, LZ)]; // the library's front, toward the heart
const LR = [LF[1], -LF[0]]; // to the right as you face into it
const PL = (f, r, y) => [LX + (LF[0] * f + LR[0] * r) * LK, y * LK, LZ + (LF[1] * f + LR[1] * r) * LK];
const CZ = LAYOUT.cliffZ;
// a point in the residents' quarter, in its own frame (see quarter.js: the lanes run along x, the gate at +x)
const QP = (x, y, z) => { const q = LAYOUT.quarter.at; return [q[0] + x, q[1] + y, q[2] + z]; };
const QUARTER = [
  [QP(104, 22, 72), QP(-6, 4, -12), 'quarter'], // low over the hillside path at golden hour: the roofs in rows against the forest
  [QP(66, 4.8, -21.5), QP(-30, 3.6, -31), 'lane'], // down the first lane from the plaza at a visitor's eye height: noren, gates, lanterns
];
// A close-up of a flat thing (a board, a plaque, a photograph) at c in a place's own units, facing along n (x, z): the
// camera stands d in front of it, and the subject sits off the centre of the frame by off (positive: on the left,
// leaving the right for a panel).
const face = (key, c, n, d, off, camY = c[1], lookY = c[1]) => {
  const [nx, nz] = n, rx = nz, rz = -nx; // the frame's right, as the camera sees it
  return [P(key, c[0] + nx * d, camY, c[2] + nz * d), P(key, c[0] + rx * off, lookY, c[2] + rz * off)];
};
// the shrine's two boards (see places.js): Strategist with its panel on the right, Builder with its panel on the left
const board = (k, z) => { const ry = Math.PI / 2 + k * 0.55; return face('shrine', [8, 9.5, z], [Math.sin(ry), Math.cos(ry)], 14, 4 * k, 9.4, 9.3); }; // inside the last torii
// the training ground's stage stones stand on an arc of radius 22, each turned to face the posts at (0, 10)
// the middle of a run of plaques on the rack (the rack hangs 4 left of the shrine's axis)
const rackMid = (from, to) => (rack.x(from) + rack.x(Math.max(from, to - 1))) / 2;
const stoneShot = (i) => {
  const ang = arc.ang(i), px = Math.cos(ang) * arc.r, pz = -Math.sin(ang) * arc.r, l = Math.hypot(px, 10 - pz), k = arc.scale;
  return face('training', [px, 1 + 4.4 * k, pz], [-px / l, (10 - pz) / l], (i === arc.n - 1 ? 12 : 14) * (0.4 + 0.6 * k), 4.2 * k, 6.2 * k, 5.2 * k);
};
// the grove's photographs hang on a half ring of radius 20 round the stone at (0, -4), each facing it
const photoShot = (c) => {
  const a = ring.ang(c), cx = Math.cos(a) * ring.r, cz = -Math.sin(a) * ring.r - 4;
  return face('memorial', [cx, 6.2 * ring.scale, cz], [-Math.cos(a), Math.sin(a)], 13 * (0.5 + 0.5 * ring.scale), 0, 6.4 * ring.scale, 4.6 * ring.scale);
};
const START = [
  // the great gate from the road, the portrait scroll on the left
  [mobile ? [-2, 4, 500] : [34, 4, 468], mobile ? [0, 32, 300] : [14, 30, 300], 'gate'], // low and wide: the gate and the wall tower over the road
  [[2, 11, G + 16], [0, 13, G - 60], 'through'], // through the gate
  [[0, 13, G - 50], [0, 20, 120], 'street'], // the main street: lanterns, signboards, shops
  [[0, 16, 190], [0, 22, 60], 'bridge'], // over the bridge
  [[6, 3, 92], [0, 54, 0], 'ahead'], // from the plaza's edge, looking up: the headquarters, the biggest thing in the valley
  [mobile ? [90, 70, 230] : [110, 64, 196], mobile ? [-40, 74, -120] : [-48, 76, -120], 'tower'], // the headquarters with the carved face behind it
  // up to the monument: the face carved into the cliff above the village
  [[FACE_X + 50, mobile ? 112 : 108, LAYOUT.cliffZ + (mobile ? 345 : 330)], [FACE_X + (mobile ? 0 : 22), FACE_Y + (mobile ? 2 : 0), LAYOUT.cliffZ + 30], 'monument'], // from behind the headquarters, looking up: the face and the cliff it's cut into
];
const STADIUM = [
  [[330, 110, 60], [A.x, 20, A.z], 'toStadium'], // over the forest to the stadium
  [[A.x + 60, 70, A.z + 70], [A.x, 6, A.z], 'rim'], // over the rim
  [[A.x + 30, mobile ? 22 : 20, A.z + 26], [A.x, mobile ? 2 : 7, A.z], 'bowl'], // into the bowl
  [[A.x - 4, 12, A.z + 25], [A.x, mobile ? 3 : 8.5, A.z], 'trophy'], // face to face with the trophy
];
// every device takes the whole journey: phones get wider lenses (lens()) and lighter buildings, not fewer places
const STOPS = [
  ...START,
  [[-120, 150, 160], [-300, 20, -40], 'overview'], // over the village, turning west to the hills
  [P('shrine', 70, 7, 7), P('shrine', 8, 9, -3), 'torii'], // the path of torii up to the shrine
  [P('shrine', 50, 22, 0), P('shrine', -4, 12, 0), 'sides'], // over the last torii: the two great boards either side of the path, the hall between
  // then each board in turn, a whip pan from one to the other
  [...board(1, 13), 'sideA'], [...board(-1, -13), 'sideB'],
  [P('shrine', -6, 3.8, 0), P('shrine', -6, 5.6, -24), 'stats'], // the ema rack, the whole row of plaques in the top half of the view
  // a sideways track along the rack, three plaques at a time
  [...face('shrine', [rackMid(0, HALF) - 4, 6.8, -23.5], [0, 1], 13, 0, 6.6, 4.6), 'statsL'], [...face('shrine', [rackMid(HALF, stats.length) - 4, 6.8, -23.5], [0, 1], 13, 0, 6.6, 4.6), 'statsR'],
  [PL(70, 8, 34), PL(0, 0, 8), 'toLibrary'], // back over the wall to the library
  // the live board out front: GitHub and LinkedIn
  // (on phones the panel is a sheet over the lower half, so the board sits high in the frame)
  (() => { const [bx, by, bz] = FEED.at, [nx, nz] = FEED.n, d = mobile ? 19 : 17, off = mobile ? 0 : -4.2;
    return [PL(bz + nz * d, bx + nx * d, by + (mobile ? 2.5 : 1.2)), PL(bz - nx * off, bx + nz * off, by - (mobile ? 6.5 : 0.4)), 'feed']; })(),
  [PL(8, 17, 10), PL(-10.6, -6, 9), 'moves'], // the four scrolls on the left, the panel on the right
  // walking the wall: each scroll in turn, on the left of the frame
  ...moves.map((m, i) => [PL(4.4 * (0.4 + 0.6 * shelf.scale), shelf.x(i) + 1.5 * shelf.scale, 9.8), PL(-10.6, shelf.x(i) + 5.2 * shelf.scale, 9.2), `scroll${i + 1}`]),
  [P('training', 45, 50, 48), P('training', -5, 2, -2), 'toTraining'], // the training ground from above
  // round the ring: each stage stone in turn, first to latest
  ...dojos.map((d, i) => [...stoneShot(i), `stage${i + 1}`]),
  [P('training', 26, 16, 36), P('training', -18, 4, -10), 'quests'],
  ...STADIUM,
  [[A.x + 10, 30, A.z + 20], [A.x + 40, 54, A.z - 88], 'awards'], // up to the great banner
  [[280, 90, 120], P('memorial', 0, 5, 0), 'overVillage'], // back over the village
  [P('memorial', -4, 7.6, -3), P('memorial', 15.6, 5.2, 11.2), 'memorial'], // inside the ring of photographs, the stone behind
  // a slow pan round the ring, a few photographs at a time
  ...PHOTO_SHOTS.map((g, k) => [...photoShot((g[0] + g[g.length - 1]) / 2), `photos${k + 1}`]),
  ...QUARTER,
  [[80, 170, 120], [-24, 222, CZ], 'rise'], // rising toward the cliff: the carved face and the clifftop above it
  [P('mast', -34, 26, 66), P('mast', 4, 11, 4), 'onair'], // the radio mast and the ON AIR hut, from out over the cliff's edge: the drop and the valley's far hills below it
  [P('summit', 0, 14, 32), [-10, 40, 200], 'summit'], // past the summit rail: the whole village at sunset
];
// Every stop is a shot, planned like a film: a lens (fov, degrees on desktop), a tilt of the horizon (roll, degrees),
// and what the camera does while it rests there: a slow push-in (push, metres along the view), an arc round the
// subject for parallax (arc, degrees about it), and a zoom against the push (zoom, degrees of fov: with a push in
// it's the dolly zoom, the subject holding its size while the world behind it stretches). And a caption.
const SHOT = {
  gate: { fov: 36, push: 7, arc: 3, cap: ['門', 'The great gate', 'The only way into the village. Scroll, or tap its doors, and they swing open.'] },
  through: { fov: 58, roll: -2, cap: ['入', 'Through the gate', 'Under the 一閃 plaque and into the village.'] },
  street: { fov: 44, push: 6, cap: ['道', 'Main street', 'Lanterns, signboards and shops: everyday life on the way to the centre.'] },
  bridge: { fov: 50, roll: 2, cap: ['橋', 'The red bridge', 'Over the river that cuts the village in two.'] },
  ahead: { fov: 50, push: 8, cap: ['本部', 'Headquarters', 'The biggest building in the valley, where the strategist works.'] },
  tower: { fov: 40, push: 6, arc: -5, cap: ['本部', 'Headquarters', 'Tiered roofs, thatch skirts, the 閃 crest on top.'] },
  monument: { fov: 46, push: 22, zoom: 6, cap: ['顔', 'The monument', 'His face, carved into the cliff that guards the village.'] },
  overview: { fov: 46, roll: -3, arc: 5, cap: ['里', 'The hidden village', mobile ? 'From above: the whole valley at sunset, the carved cliff behind it.' : 'From above: the whole valley at sunset, the shrine hills to the west.'] },
  torii: { fov: 40, push: 6, cap: ['鳥居', 'The path of torii', 'Red gates climbing the hill to the shrine.'] },
  sides: { fov: 44, push: 5, arc: -3, cap: ['二面', 'Two sides', 'Two great boards either side of the path: the strategist and the builder.'] },
  sideA: { fov: 58, push: 3, cap: ['略', 'Side A · The strategist', 'Market research, ROI, go-to-market and the pitch.'] },
  sideB: { fov: 58, push: 3, cap: ['技', 'Side B · The builder', 'Python and adversarial ML, Flutter, ARCore, IoT.'] },
  stats: { fov: 38, push: 1.2, cap: ['絵馬', 'The plaque rack', `${word(stats.length)} wooden plaques, each one a real number from the arc.`] },
  statsL: { fov: 40, push: 1.5, cap: ['絵馬', `Plaques 1 to ${HALF}`, stats.slice(0, HALF).map((x) => `${x.kanji} ${x.meaning}: ${x.type.toLowerCase()}`).join(' · ')] },
  statsR: { fov: 40, push: 1.5, cap: ['絵馬', `Plaques ${HALF + 1} to ${stats.length}`, stats.slice(HALF).map((x) => `${x.kanji} ${x.meaning}: ${x.type.toLowerCase()}`).join(' · ')] },
  toLibrary: { fov: 48, roll: 2, arc: 4, cap: ['書庫', 'The library', 'Where the village keeps its scrolls.'] },
  feed: { fov: 42, push: 2, cap: ['告', 'The live board', 'GitHub, pulled live on every visit, and LinkedIn beside it.'] },
  moves: { fov: 38, push: 3, cap: ['巻', `${word(moves.length)} scroll${moves.length === 1 ? '' : 's'}`, 'One scroll for each flagship project. The case files are linked.'] },
  toTraining: { fov: 46, roll: -2, arc: -5, cap: ['演習場', 'The training ground', `A ring of posts and ${word(dojos.length).toLowerCase()} stage stone${dojos.length === 1 ? '' : 's'}.`] },
  ...Object.fromEntries(moves.map((m, i) => [`scroll${i + 1}`, { fov: 44, push: 2, cap: [m.kanji, `Scroll ${i + 1} · ${m.title}`, `${m.category}: ${m.big} ${m.bigLabel}`] }])),
  ...Object.fromEntries([...dojos].reverse().map((d, i) => [`stage${i + 1}`, { fov: 44, push: 2, cap: [NUM[i], `Stage ${i + 1} · ${d.name || d.short}`, `${d.role}, ${d.period}`] }])),
  quests: { fov: 42, push: 4, cap: ['外伝', 'Side quests', 'The clubs, fests and teams run off the main path.'] },
  toStadium: { fov: 44, roll: -3, arc: 5, cap: ['闘技場', 'The exam stadium', 'Beyond the forest: HackNITR 7.0, 6,200+ participants from 20+ countries.'] },
  rim: { fov: 52, roll: 3, arc: -6, cap: ['闘技場', 'Over the rim', 'Every figure in the stands is one of the participants.'] },
  bowl: { fov: 56, push: 3, cap: ['会場', 'Into the arena', 'Down to the floor, where the final was decided.'] },
  trophy: { fov: 34, push: 3, zoom: 7, cap: ['優勝', 'Rank 1', 'The trophy. One team took the whole thing.'] },
  awards: { fov: 40, push: 4, cap: ['栄光', 'The honours', 'The great banner: the rest of the wins.'] },
  overVillage: { fov: 46, roll: 2, arc: 4, cap: ['回想', 'Back over the village', 'To the grove where the photographs hang.'] },
  memorial: { fov: 40, push: 3, cap: ['写真', 'Flashbacks', 'Real photographs from the arc, hung in a ring around the stone.'] },
  ...Object.fromEntries(PHOTO_SHOTS.map((g, k) => [`photos${k + 1}`, { fov: 42, push: 2, cap: ['写真', `Frames ${g[0] + 1} to ${g[g.length - 1] + 1}`, g.map((i) => gallery[i].caption).join(' · ')] }])),
  quarter: { fov: 38, roll: -2, push: 6, arc: -6, cap: ['住人街', 'The residents’ quarter', 'Twenty-four houses on the hill outside the wall, for the people who visit.'] },
  lane: { fov: 46, push: 4, cap: ['住', 'The lane', 'A lit window is someone living there. Tap any house to look inside.'] },
  rise: { fov: 48, roll: -2, cap: ['崖', 'Up the cliff', 'To the top of the rock, above the carved face.'] },
  onair: { fov: 38, push: 4, cap: ['放送', 'On air', 'The radio mast and the hut where the podcast is recorded.'] },
  summit: { fov: 44, push: 6, arc: 3, cap: ['頂上', 'The summit', 'The whole village at sunset. The next chapter starts with you.'] },
  sunset: { fov: 48, cap: ['夕日', 'Into the sunset', 'The rest of the story is in the full site.'] },
};
// the journey in chapters: a title card opens each one
const CHAPTERS = ([
  ['gate', '一', 'The village', 'A hidden village at sunset'], ['monument', '二', 'The monument', 'The face on the cliff'],
  ['overview', '三', 'The shrine', 'Two sides and six plaques'], ['toLibrary', '四', 'The library', 'Four projects, four scrolls'],
  ['toTraining', '五', 'The training ground', 'Where I levelled up'], ['toStadium', '六', 'The exam', 'HackNITR 7.0'],
  ['overVillage', '七', 'Flashbacks', 'Frames from the arc'], ['quarter', '八', 'The quarter', 'A house of your own'], ['rise', '九', 'On air', 'The podcast'],
  ['summit', '終', 'To be continued', 'The next arc starts with you'],
]).filter((c) => STOPS.some((s) => s[2] === c[0]));

const V = (a) => new THREE.Vector3(...a);
const railPos = new THREE.CatmullRomCurve3(STOPS.map((s) => V(s[0])), false, 'centripetal');
const railLook = new THREE.CatmullRomCurve3(STOPS.map((s) => V(s[1])), false, 'centripetal');
const N = STOPS.length - 1;
const stop = (name) => STOPS.findIndex((s) => s[2] === name);
const at = (name) => stop(name) / N; // scroll progress at a named stop
const shotOf = (i) => SHOT[STOPS[i][2]] || {};
// phones are narrow: the same shot needs a wider lens there
const lens = (i) => { const f = shotOf(i).fov || 46; return mobile ? THREE.MathUtils.clamp(f + 16, 52, 72) : f; };
const chapterAt = (i) => { let c = 0; CHAPTERS.forEach((ch, k) => { if (stop(ch[0]) <= i) c = k; }); return c; };
// each panel shows while the camera rests at its stop: [stop, before, after] in stops
const SHOW = {
  hero: ['gate', 0, 0.42], welcome: ['street', 0.3, 0.32], about: ['tower', 0.3, 0.36], monument: ['monument', 0.3, 0.36],
  tournament: ['toStadium', 0.3, 0.5], rank: ['trophy', 0.3, 0.36], end: ['sunset', 0.3, 0.1],
  sides: ['sides', 0.3, 0.34], stats: ['stats', 0.3, 0.34], feed: ['feed', 0.3, 0.34], moves: ['moves', 0.3, 0.36], training: ['toTraining', 0.3, 0.36], quests: ['quests', 0.3, 0.36],
  sideA: ['sideA', 0.3, 0.34], sideB: ['sideB', 0.3, 0.34], statsL: ['statsL', 0.3, 0.34], statsR: ['statsR', 0.3, 0.34],
  scroll1: ['scroll1', 0.3, 0.34], scroll2: ['scroll2', 0.3, 0.34], scroll3: ['scroll3', 0.3, 0.34], scroll4: ['scroll4', 0.3, 0.34],
  stage1: ['stage1', 0.3, 0.34], stage2: ['stage2', 0.3, 0.34], stage3: ['stage3', 0.3, 0.34], stage4: ['stage4', 0.3, 0.34],
  photos1: ['photos1', 0.3, 0.34], photos2: ['photos2', 0.3, 0.34], photos3: ['photos3', 0.3, 0.34],
  quarter: ['lane', 0.3, 0.36],
  awards: ['awards', 0.3, 0.36], flashbacks: ['memorial', 0.3, 0.36], onair: ['onair', 0.3, 0.36], contact: ['summit', 0.3, 0.1],
};

// ---------- scroll ----------
const ambience = createAmbience();
const lenis = reduce ? null : new Lenis({ lerp: 0.085, wheelMultiplier: 0.9, touchMultiplier: 1.4 });
let progress = 0;
const readProgress = () => {
  const max = document.documentElement.scrollHeight - window.innerHeight;
  return max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
};
lenis?.on('scroll', () => { progress = readProgress(); });
window.addEventListener('scroll', () => { if (!lenis) progress = readProgress(); }, { passive: true });

// ride the rail to a named stop ('end' is the last): the hero's "Enter the arc" goes to the end of the journey,
// a tap on the gate's doors starts it
let navTo = -1; // the stop the camera is gliding to, while it glides
let ffOn = false; // "Hire me" is fast-forwarding to the end (below)
const scrollMax = () => document.documentElement.scrollHeight - window.innerHeight;
function goTo(name, duration = 2.6) {
  const i = typeof name === 'number' ? name : name === 'end' ? N : stop(name);
  if (i < 0 || i > N) return;
  if (roaming) setRoam(false);
  navTo = i;
  const y = (i / N) * scrollMax();
  lenis ? lenis.scrollTo(y, { duration, force: true, easing: (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2), onComplete: () => { navTo = -1; } }) : window.scrollTo({ top: y, behavior: 'smooth' });
}

// the later stops' panels come from the portfolio's data; each panel shows over its stretch of the journey
$('#w-content').insertAdjacentHTML('beforeend', panelsHTML());
wirePanels();
// "Hire me" opens the contact form (after the panels exist, so their buttons are wired too)
const scrollDlg = initScroll({ lenis, onHire: (open) => hireMe(open) });
// scroll length: about three-quarters of a screen per stop (the camera rests for part of it at every shot); the whole
// journey used to be over forty screens long, and almost nobody reached the end of it
$('#w-content').style.height = `${(N + 1) * (mobile ? 70 : 78)}vh`;
const panels = [...document.querySelectorAll('.w-panel')].map((el) => {
  const sh = SHOW[el.dataset.key], i = sh ? stop(sh[0]) : -1;
  if (i < 0) { el.remove(); return null; } // not on this journey
  el.dataset.range = `${(i - sh[1]) / N},${(i + sh[2]) / N}`;
  return { el, r: [(i - sh[1]) / N, (i + sh[2]) / N], on: false };
}).filter(Boolean);
// Every panel must sit inside the frame, between the header bar and the bottom bar, on any screen: one that is
// too tall for the space it has (a short laptop window, a zoomed browser) is scaled down about its anchored edge
// until it fits, rather than running under the bars.
const barT = $('.w-bar--t'), barB = $('.w-bar--b');
function fitPanels() {
  // (the bottom edge is the chapter bar and its controls, which ride just above the caption bar)
  // (from layout, not its rect, which is somewhere else while it rides in: it sits on the caption bar, 13px down)
  const bb = barB.getBoundingClientRect().top, jr = document.getElementById('w-journey');
  const top = barT.getBoundingClientRect().bottom + 12, bottom = Math.min(bb, jr ? bb + 13 - jr.offsetHeight : bb) - 12;
  panels.forEach(({ el }) => {
    el.style.scale = '';
    // a centred panel grows to hold all of its content (its CSS cap would let the buttons spill out of the box), then
    // shrinks as a whole to fit
    if (el.matches('.w-panel--end, .w-panel--center')) el.style.maxHeight = 'none';
    const cs = getComputedStyle(el), ty = new DOMMatrixReadOnly(cs.transform === 'none' ? undefined : cs.transform).m42;
    const r = el.getBoundingClientRect(), t = r.top - ty, b = r.bottom - ty, h = b - t;
    if (!h || (t >= top && b <= bottom)) return;
    const fromBottom = cs.top === 'auto' || (cs.bottom !== 'auto' && parseFloat(cs.bottom) > 0 && !el.matches('.w-panel--right, .w-panel--left, .w-panel--center, .w-panel--end'));
    // (a centred panel shrinks about its centre, so it has twice the nearer of its two margins)
    const c = (t + b) / 2, centred = el.matches('.w-panel--end, .w-panel--center');
    const room = fromBottom ? b - top : el.matches('.w-panel--top') ? bottom - t : centred ? 2 * Math.min(c - top, bottom - c) : bottom - top;
    const k = Math.max(0.55, Math.min(1, room / h));
    if (k >= 0.999) return;
    const x = cs.right !== 'auto' && cs.left === 'auto' ? 'right' : cs.left !== 'auto' && cs.right === 'auto' && !el.matches('.w-panel--center, .w-panel--end, .w-panel--top, .w-panel--low') ? 'left' : 'center';
    el.style.transformOrigin = `${x} ${fromBottom ? 'bottom' : el.matches('.w-panel--top') ? 'top' : 'center'}`;
    el.style.scale = k.toFixed(3);
  });
}
let fitT = 0;
window.addEventListener('resize', () => { clearTimeout(fitT); fitT = setTimeout(fitPanels, 120); });
document.fonts?.ready.then(fitPanels);
fitPanels();
let unwrapped = false;
const unwrap = () => { if (!unwrapped) { unwrapped = true; document.body.classList.add('is-unwrapped'); } };
function updatePanels(p) {
  // reaching the last panel (Contact, and Part 2) opens the gift on the chapter bar, and it stays open
  const last = panels[panels.length - 1];
  if (last && p >= last.r[0]) unwrap();
  panels.forEach((x) => {
    const on = p >= x.r[0] && p < x.r[1];
    if (on !== x.on) {
      x.on = on; x.el.classList.toggle('is-on', on);
      document.body.classList.toggle('has-panel', panels.some((y) => y.on));
    }
  });
}

// ---------- the film: letterbox, a caption for every shot, a title card for every chapter ----------
const cap = $('#w-cap'), capK = $('#w-cap-k'), capT = $('#w-cap-t'), capL = $('#w-cap-l'), slate = $('#w-slate'), card = $('#w-chapter');
const pad = (n) => String(n).padStart(2, '0');
let capAt = -1, capOn = false, capOff = -1e9, chapter = -1, rolling = false;
// The title card: it comes up when the camera settles on a new chapter, and goes the moment the visitor scrolls on
// (or after a few seconds). While it is up, the chapter's text waits.
let cardOn = false, cardAt = 0, cardTimer = 0, still = 0;
function fillCard(c) {
  const [, no, title, sub] = CHAPTERS[c], fin = no === '終';
  card.querySelector('.w-chapter__kj').textContent = fin ? '終章' : `第${no}章`;
  card.querySelector('.w-chapter__n').textContent = fin ? 'Finale' : `Chapter ${pad(c + 1)}`;
  card.querySelector('.w-chapter__t').textContent = title;
  card.querySelector('.w-chapter__s').textContent = sub;
}
function showCard(c) {
  fillCard(c); shown = c;
  card.classList.remove('is-scroll');
  card.classList.add('is-on');
  document.body.classList.add('is-titling');
  cardOn = true; cardAt = progress;
  clearTimeout(cardTimer); cardTimer = setTimeout(hideCard, 2600);
}
function hideCard() {
  cardK = -1; // the scroll card redraws itself next frame
  if (!cardOn) return;
  cardOn = false;
  clearTimeout(cardTimer);
  card.classList.remove('is-on');
  document.body.classList.remove('is-titling');
}
// Every other chapter's card is tied to the scroll itself, not to a timer: it rises as the camera comes in to the
// chapter's first, wide shot, holds while the camera arrives there, and clears as that shot's own text comes in. So
// it is always at its place, however fast the visitor scrolls, and scrolling back brings it back.
const OPENERS = CHAPTERS.map((c, k) => [stop(c[0]), k]).filter(([s, k]) => k > 0 && s > 0);
const ramp = (x, a, b) => Math.min(1, Math.max(0, (x - a) / (b - a)));
let shown = -1, cardK = -1;
function updateCard(dt) {
  // the camera has settled: the scroll has stopped and the rail has caught up with it
  still = Math.abs(progress - smooth) < 0.02 / N ? still + dt : 0;
  // the opening card plays on its own, until the visitor scrolls
  if (cardOn) { if (Math.abs(progress - cardAt) > 0.4 / N / 100) hideCard(); return; }
  if (!rolling) return;
  const u = smooth * N;
  let k = 0, c = -1;
  for (const [s, ch] of OPENERS) {
    const v = ramp(u, s - 0.64, s - 0.5) * (1 - ramp(u, s - 0.18, s - 0.06));
    if (v > k) { k = v; c = ch; }
  }
  if (c >= 0 && c !== shown) { fillCard(c); shown = c; }
  if (Math.abs(k - cardK) < 0.002) return;
  cardK = k;
  card.style.setProperty('--k', k.toFixed(3));
  card.classList.toggle('is-scroll', k > 0.001);
  card.classList.toggle('is-on', k > 0.5);
  document.body.classList.toggle('is-titling', k > 0.3);
}
function updateFilm(i, d) {
  // swap the caption only once the old one has faded out
  if (i !== capAt && performance.now() - capOff > 450) {
    const c = shotOf(i).cap;
    if (c) { capK.textContent = c[0]; capT.textContent = c[1]; capL.textContent = c[2]; }
    capAt = i;
  }
  const on = capAt === i && Math.abs(d) < 0.36 && !!shotOf(i).cap;
  if (on !== capOn) { capOn = on; cap.classList.toggle('is-on', on); if (!on) capOff = performance.now(); }
  const ch = chapterAt(i);
  if (ch !== chapter) {
    chapter = ch;
    markChapter(ch);
    slate.innerHTML = `<b>${CHAPTERS[ch][1] === '終' ? 'Finale' : `Ch. ${pad(ch + 1)}`}</b> ${CHAPTERS[ch][2]}<span>Shot ${pad(i + 1)} / ${pad(N + 1)}</span>`;
  } else slate.lastChild && (slate.lastChild.textContent = `Shot ${pad(i + 1)} / ${pad(N + 1)}`);
}

// ---------- free roam ----------
const roamBtn = $('#w-roam'), tourBtn = $('#w-tourmode'), roamHint = $('#w-roamhint'), touchPad = $('#w-pad');
const coarse = window.matchMedia('(pointer: coarse)').matches;
// things the visitor has already found, remembered so the hints stop asking
const seen = (k) => { try { localStorage.setItem(`sv-seen-${k}`, '1'); } catch { /* private mode */ } };
const hasSeen = (k) => { try { return localStorage.getItem(`sv-seen-${k}`) === '1'; } catch { return false; } };
if (hasSeen('roam')) $('#w-new').hidden = true;
const keys = new Set();
let roaming = false, yaw = 0, pitch = 0, back = 0;
const roamPos = new THREE.Vector3(), backFrom = new THREE.Vector3(), backQ = new THREE.Quaternion();
function setRoam(on) {
  if (on === roaming) return;
  roaming = on;
  hideCard();
  document.body.classList.toggle('is-roaming', on);
  resize(); // the frame opens to the full window while roaming, and closes to the letterbox again after
  roamBtn.setAttribute('aria-pressed', String(on));
  tourBtn.setAttribute('aria-pressed', String(!on));
  roamHint.hidden = !on;
  touchPad.hidden = !(on && coarse);
  if (on) { playTour(false); seen('roam'); $('#w-new').hidden = true; ambience.setPlace('village'); }
  if (travel) travel.hidden = !on;
  if (on) {
    lenis?.stop();
    roamPos.copy(camera.position);
    const e = new THREE.Euler().setFromQuaternion(camera.quaternion, 'YXZ');
    yaw = e.y; pitch = e.x;
  } else {
    // glide back onto the rail from wherever the visitor went
    backFrom.copy(camera.position); backQ.copy(camera.quaternion); back = 1;
    lenis?.start();
    keys.clear();
  }
}
roamBtn.addEventListener('click', () => setRoam(!roaming));
tourBtn.addEventListener('click', () => setRoam(false));
// free roam: jump to any place on the journey (the camera glides there)
const TRAVEL = [['gate', 'The gate'], ['tower', 'Headquarters'], ['monument', 'The monument'], ['sides', 'Two sides'], ['stats', 'Battle stats'],
  ['moves', 'Special moves'], ['toTraining', 'Training arc'], ['trophy', 'HackNITR 7.0'], ['memorial', 'Flashbacks'], ['lane', 'Residents'], ['onair', 'On air'], ['summit', 'Contact']];
const travel = $('#w-travel');
if (travel) {
  travel.innerHTML = `<p class="label muted">Travel to</p>${TRAVEL.filter(([k]) => stop(k) >= 0).map(([k, n]) => `<button type="button" class="w-chip" data-stop="${k}">${n}</button>`).join('')}`;
  travel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-stop]');
    if (!b) return;
    const st = STOPS[stop(b.dataset.stop)];
    roamPos.set(...st[0]);
    const d = V(st[1]).sub(V(st[0]));
    yaw = Math.atan2(-d.x, -d.z); pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  });
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && roaming) { setRoam(false); return; }
  if (!roaming) return;
  const k = e.key.toLowerCase();
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'shift', 'q', 'e'].includes(k)) { keys.add(k); e.preventDefault(); }
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
let drag = null;
canvas.addEventListener('pointerdown', (e) => { if (!roaming || inside) return; drag = { x: e.clientX, y: e.clientY }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!roaming || inside || !drag) return;
  yaw -= (e.clientX - drag.x) * 0.0032; pitch -= (e.clientY - drag.y) * 0.0032;
  pitch = Math.max(-1.3, Math.min(1.3, pitch));
  drag = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('wheel', (e) => { if (!roaming || inside) return; e.preventDefault(); roamPos.addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion), -e.deltaY * 0.05); }, { passive: false });

// the touch stick: its offset from the centre is the direction to walk
const stick = { x: 0, y: 0 };
let flyDir = 0;
{
  const el = $('#w-stick'), knob = el.querySelector('i');
  const move = (e) => {
    const r = el.getBoundingClientRect(), R = r.width / 2 - 12;
    let dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2;
    const l = Math.hypot(dx, dy); if (l > R) { dx *= R / l; dy *= R / l; }
    stick.x = dx / R; stick.y = dy / R;
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  const end = () => { stick.x = stick.y = 0; knob.style.transform = ''; };
  el.addEventListener('pointerdown', (e) => { el.setPointerCapture(e.pointerId); move(e); });
  el.addEventListener('pointermove', (e) => { if (el.hasPointerCapture(e.pointerId)) move(e); });
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  touchPad.querySelectorAll('[data-fly]').forEach((b) => {
    b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); flyDir = +b.dataset.fly; });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => b.addEventListener(t, () => { flyDir = 0; }));
  });
}
const fwd = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), mv = new THREE.Vector3(), roamQ = new THREE.Quaternion(), eul = new THREE.Euler();
function roamStep(dt) {
  fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  right.set(Math.cos(yaw), 0, -Math.sin(yaw));
  mv.set(0, 0, 0);
  if (keys.has('w') || keys.has('arrowup')) mv.add(fwd);
  if (keys.has('s') || keys.has('arrowdown')) mv.sub(fwd);
  if (keys.has('d') || keys.has('arrowright')) mv.add(right);
  if (keys.has('a') || keys.has('arrowleft')) mv.sub(right);
  if (keys.has(' ') || keys.has('e')) mv.add(up);
  if (keys.has('shift') || keys.has('q')) mv.sub(up);
  if (stick.x || stick.y) mv.addScaledVector(fwd, -stick.y).addScaledVector(right, stick.x);
  if (flyDir) mv.addScaledVector(up, flyDir);
  if (mv.lengthSq()) roamPos.addScaledVector(mv.normalize(), 40 * dt);
  roamPos.x = THREE.MathUtils.clamp(roamPos.x, -1300, 1300);
  roamPos.z = THREE.MathUtils.clamp(roamPos.z, -1300, 1300);
  roamPos.y = THREE.MathUtils.clamp(roamPos.y, heightAt(roamPos.x, roamPos.z) + 2.5, 420);
  // buildings are solid: step out through the nearest side, or stand on the roof
  for (const [x, z, rad, h] of [...(village?.colliders || []), ...(places?.colliders || []), ...(quarter?.colliders || [])]) {
    const dx = roamPos.x - x, dz = roamPos.z - z, d = Math.hypot(dx, dz), m = rad + 1.5;
    if (d >= m || roamPos.y >= h + 1.5) continue;
    if (h + 1.5 - roamPos.y < m - d) roamPos.y = h + 1.5;
    else { const k = m / (d || 1); roamPos.x = x + (dx || 1) * k; roamPos.z = z + dz * k; }
  }
  camera.position.lerp(roamPos, 1 - Math.exp(-dt * 10));
  camera.quaternion.slerp(roamQ.setFromEuler(eul.set(pitch, yaw, 0, 'YXZ')), 1 - Math.exp(-dt * 14));
}

// ---------- the gate's doors ----------
// at the opening shot the doors are a button: the pointer shows it, and a tap (not a drag) walks through them
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const atGate = () => !roaming && !inside && rail.i === 0 && smooth < 0.4 / N;
function onDoor(e) {
  if (!village?.doorMeshes || !atGate()) return false;
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.intersectObjects(village.doorMeshes, false).length > 0;
}
let tapAt = null;
canvas.addEventListener('pointerdown', (e) => { tapAt = [e.clientX, e.clientY]; });
canvas.addEventListener('click', (e) => {
  const moved = tapAt && Math.hypot(e.clientX - tapAt[0], e.clientY - tapAt[1]) > 8;
  if (moved) return;
  if (onDoor(e)) { goTo('through'); return; }
  const h = onHouse(e);
  if (h >= 0) { residents.plotClick(h); return; }
  if (onHQ(e)) founder.enter();
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || inside) return;
  const h = onHouse(e), hq = h < 0 && onHQ(e);
  quarter?.hover(h);
  residents.hover(h, e.clientX, e.clientY);
  if (hq) {
    const tp = document.getElementById('w-tip');
    tp.innerHTML = '<span class="whome__crest" style="--c:#b8232c" lang="ja">閃</span><span><b>Siddhant’s study</b><em>In the headquarters · tap to step inside</em></span>';
    tp.style.transform = `translate(${Math.min(e.clientX + 18, innerWidth - 300)}px, ${e.clientY + 18}px)`;
    tp.hidden = false;
  }
  if (!roaming) canvas.style.cursor = h >= 0 || hq || onDoor(e) ? 'pointer' : '';
}, { passive: true });
canvas.addEventListener('pointerleave', () => { quarter?.hover(-1); residents.hover(-1); });

// ---------- the residents' quarter: pointing at a house, going inside ----------
// the houses answer the pointer at the quarter's own shots, and anywhere in free roam, when they're near enough
const quarterShot = () => ['quarter', 'lane'].includes(STOPS[rail.i]?.[2]) && Math.abs(rail.d) < 0.4;
function onHouse(e) {
  if (!quarter || inside || !(roaming || quarterShot())) return -1;
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const { id, dist } = quarter.pick(ray.ray);
  return dist < 260 ? id : -1;
}
// the headquarters is Siddhant's own house: at its shots (and in free roam) it opens his study
const hqBall = new THREE.Sphere(new THREE.Vector3(0, 40, 0), 52);
const hqShot = () => ['ahead', 'tower'].includes(STOPS[rail.i]?.[2]) && Math.abs(rail.d) < 0.4;
function onHQ(e) {
  if (inside || !(roaming || hqShot())) return false;
  const r = canvas.getBoundingClientRect();
  ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  return ray.ray.intersectsSphere(hqBall) && ray.ray.distanceToPoint(hqBall.center) < 400 + hqBall.radius;
}
let room = null, inside = false, ui = null;
// the ink portrait, for the scroll in Siddhant's alcove
const portraitImage = () => portrait.then((t) => t.image, () => null);
const fadeEl = () => document.getElementById('w-fade');
const fade = (on) => { fadeEl().classList.toggle('is-on', on); return new Promise((r) => setTimeout(r, reduce ? 0 : 420)); };
// going inside a house, whoever's it is: the room is the same, the panel beside it (ui) is the residents' or his
const homeHooks = {
    async enter(h, items, by = residents) {
      ui = by;
      await fade(true);
      room ||= createRoom({ mobile });
      room.setHouse(h.founder ? { ...h, portrait: await portraitImage() } : h, items);
      room.reset();
      inside = true;
      setTags(items, !!h.founder);
      hideCard();
      document.body.classList.add('is-home');
      playTour(false); ambience.setPlace('indoors');
      sized = ''; resize();
      setTimeout(() => fade(false), 120);
    },
    async exit() {
      await fade(true);
      inside = false;
      room.hover(null);
      setTags([], false);
      document.body.classList.remove('is-home');
      lastPlace = '';
      sized = ''; resize();
      setTimeout(() => fade(false), 120);
    },
    update(h, items) { room?.setHouse(h, items); },
    focus(id) { room?.focus(id); },
};
const residents = initResidents({ lenis, quarter: null, hooks: homeHooks });
const founder = initFounder({ hooks: homeHooks, scroll: scrollDlg });


// ---------- finding the way: the chapter map, the tour's controls, the index, the keys ----------
// A visitor should never have to guess: the hero names three ways in (scroll, play, free roam), the lower letterbox
// carries every chapter on one bar with play / back / next beside it, the index holds the whole portfolio in two
// taps, and the keys do what they look like they do.
let fresh = true;
function unfresh() { if (!fresh) return; fresh = false; document.body.classList.remove('is-fresh'); }
// a long way is a cut (a fade to black and back), a short one a glide along the rail
function fly(i) {
  if (i < 0) return;
  unfresh();
  const from = navTo >= 0 ? navTo : Math.round(progress * N);
  if (Math.abs(i - from) <= 3 && !roaming) { goTo(i, 1.4 + 0.5 * Math.abs(i - from)); return; }
  cutTo(i);
}
async function cutTo(i) {
  await fade(true);
  if (roaming) { setRoam(false); back = 0; }
  const y = (i / N) * scrollMax();
  lenis ? lenis.scrollTo(y, { immediate: true, force: true }) : window.scrollTo(0, y);
  progress = smooth = i / N; navTo = -1;
  setTimeout(() => fade(false), 80);
}
const here = () => Math.round(navTo >= 0 ? navTo : progress * N);
const step = (d) => { unfresh(); const i = Math.max(0, Math.min(N, here() + d)); if (i !== here() || navTo < 0) goTo(i, 1.9); };

// the chapter map: one mark per chapter, spaced by how much of the journey it takes
const map = $('#w-map');
CHAPTERS.forEach(([key, kj, title], c) => {
  const a = stop(key), b = c + 1 < CHAPTERS.length ? stop(CHAPTERS[c + 1][0]) : N;
  map.insertAdjacentHTML('beforeend', `<button type="button" class="w-map__ch" style="flex:${b - a} 1 0" data-ch="${c}" aria-label="Chapter ${c + 1}: ${title}"><span><b lang="ja">${kj}</b>${title}</span></button>`);
});
// ...and at its far end, the surprise: wrapped until you get there
map.insertAdjacentHTML('beforeend', '<button type="button" class="w-map__gift" data-gift aria-label="Part 2, at the end of the path"><span>Part 2</span></button>');
const marks = [...map.querySelectorAll('.w-map__ch')];
map.addEventListener('click', (e) => {
  if (e.target.closest('[data-gift]')) { skipToEnd(); return; }
  const b = e.target.closest('[data-ch]'); if (b) { playTour(false); fly(stop(CHAPTERS[+b.dataset.ch][0])); }
});
function markChapter(ch) {
  marks.forEach((m, k) => { m.classList.toggle('is-on', k === ch); m.classList.toggle('is-past', k < ch); if (k === ch) m.setAttribute('aria-current', 'step'); else m.removeAttribute('aria-current'); });
  idxList?.querySelectorAll('.w-toc__ch').forEach((b, k) => b.classList.toggle('is-on', +b.dataset.c === ch));
}

// ▶ the tour plays itself: the camera glides to each shot and holds it long enough to read, a title card at every
// chapter, until the end; any scroll, swipe or key hands control back
const playBtn = $('#w-play-tour');
const hasPanel = new Set(Object.values(SHOW).map((x) => stop(x[0])));
let playing = false, held = 0, titleAt = -1;
function playTour(on = !playing) {
  if (on === playing) return;
  playing = on;
  document.body.classList.toggle('is-playing', on);
  playBtn.setAttribute('aria-pressed', String(on));
  playBtn.setAttribute('aria-label', on ? 'Pause the tour' : 'Play the tour');
  playBtn.querySelector('.w-ctl__t').textContent = on ? 'Pause' : 'Play';
  held = 0; titleAt = -1;
  if (on) {
    unfresh(); seen('play');
    if (roaming) setRoam(false);
    if (here() >= N) cutTo(0);
    else if (here() === 0) { held = 99; }
  }
}
function updateTour(dt) {
  if (!playing) return;
  if (inside || lenis?.isStopped || document.hidden) return;
  if (navTo >= 0 || cardOn || still < 0.15) { if (held < 50) held = 0; return; }
  held += dt;
  // a new chapter: the tour stops first where its title card is up, then moves on to the shot itself
  if (titleAt >= 0) { if (held >= 2.2) { const s = titleAt; titleAt = -1; held = 0; goTo(s, 1.1); } return; }
  const i = here();
  if (i >= N) { playTour(false); return; }
  const hold = hasPanel.has(i) ? 4.2 : 1.8; // long enough to read a panel; a passing shot just breathes
  if (held >= hold) {
    held = 0;
    if (OPENERS.some(([s]) => s === i + 1)) { titleAt = i + 1; goTo(i + 1 - 0.34, 2.2); } else goTo(i + 1, 2.2);
  }
}
playBtn.addEventListener('click', () => playTour());
$('#w-prev').addEventListener('click', () => { playTour(false); step(-1); });
$('#w-next').addEventListener('click', () => { playTour(false); step(1); });
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-play]')) { e.preventDefault(); playTour(true); }
  else if (e.target.closest('[data-next]')) { e.preventDefault(); playTour(false); step(1); }
  else if (e.target.closest('[data-roam]')) { e.preventDefault(); setRoam(true); }
});
// the visitor's own hand stops the tour
const takeOver = () => { if (playing) playTour(false); navTo = -1; unfresh(); };
window.addEventListener('wheel', (e) => { if (!e.target.closest?.('[data-lenis-prevent]')) takeOver(); }, { passive: true });
window.addEventListener('touchstart', (e) => { if (!e.target.closest?.('button, a, [data-lenis-prevent]')) takeOver(); }, { passive: true });

// 目次 the index: the portfolio at a glance, and a way to every place
const idx = $('#w-toc'), idxBtn = $('#w-toc-btn');
const INDEX = [
  [0, 'Who I am', 'tower', [['The gate', 'gate'], ['Main street', 'street'], ['About me', 'tower'], ['The monument', 'monument']]],
  [2, 'Two sides · stats', 'sides', [['The strategist', 'sideA'], ['The builder', 'sideB'], ['Battle stats', 'stats']]],
  [3, 'Projects', 'moves', moves.map((m, i) => [m.title, `scroll${i + 1}`])],
  [4, 'Experience', 'toTraining', [...[...dojos].reverse().map((d, i) => [d.name || d.short || d.company.replace(/ Pvt\. Ltd\./, ''), `stage${i + 1}`]), ['Side quests', 'quests']]],
  [5, 'HackNITR · awards', 'toStadium', [['Rank 1 trophy', 'trophy'], ['All the honours', 'awards']]],
  [6, 'Flashbacks', 'memorial', []],
  [7, 'Residents', 'quarter', [['Walk the lane', 'lane']]],
  [8, 'Podcast', 'onair', []],
  [9, 'Contact', 'summit', []],
].filter((x) => stop(x[2]) >= 0 && CHAPTERS[x[0]]);
const idxList = $('#w-toc-list');
idxList.innerHTML = INDEX.map(([c, t, k, subs]) => `<li><button type="button" class="w-toc__ch" data-c="${c}" data-stop="${k}"><span class="w-kj" aria-hidden="true">${CHAPTERS[c][1]}</span><b>${t}</b><em>Ch. ${pad(c + 1)}</em></button>${subs.filter((x) => stop(x[1]) >= 0).length ? `<ul class="w-toc__subs">${subs.filter((x) => stop(x[1]) >= 0).map(([n, sk]) => `<li><button type="button" data-stop="${sk}">${n.replace(/[<>&"]/g, '')}</button></li>`).join('')}</ul>` : ''}</li>`).join('');
let idxOpen = false;
function setIndex(on) {
  if (on === idxOpen) return;
  idxOpen = on;
  idxBtn.setAttribute('aria-expanded', String(on));
  if (on) {
    playTour(false); unfresh(); seen('index');
    idx.hidden = false; lenis?.stop();
    requestAnimationFrame(() => { idx.classList.add('is-open'); idx.querySelector('.wdlg__x').focus({ preventScroll: true }); });
  } else {
    idx.classList.remove('is-open'); lenis?.start();
    setTimeout(() => { if (!idxOpen) idx.hidden = true; }, 380);
    idxBtn.focus({ preventScroll: true });
  }
}
idxBtn.addEventListener('click', () => setIndex(!idxOpen));
idx.addEventListener('click', (e) => {
  if (e.target.closest('[data-index-close]')) { setIndex(false); return; }
  const b = e.target.closest('[data-stop]');
  if (b) { setIndex(false); fly(stop(b.dataset.stop)); return; }
  // its other buttons (Hire me, Meet me, the résumé) do their own thing; the drawer steps aside for them
  if (e.target.closest('[data-me], [data-scroll-open]')) setIndex(false);
});

// ---------- "Hire me": no need to walk the whole path first ----------
// From anywhere on the journey the camera fast-forwards to the end, the village streaming past in a few seconds
// (no stops, no captions), and the contact form opens there. Inside a room, or already at the end, it just opens.
const ffEl = document.createElement('div');
ffEl.className = 'w-ff';
ffEl.setAttribute('role', 'status');
ffEl.innerHTML = '<span class="w-ff__ic" aria-hidden="true"></span><span class="w-ff__t">Taking you to the contact form</span><button type="button" class="w-ff__skip">Skip</button>';
document.body.append(ffEl);
let ffDone = null;
function hireMe(open, label = 'Taking you to the contact form') {
  if (inside || ffOn) { if (!ffOn) open(); return; }
  ffEl.querySelector('.w-ff__t').textContent = label;
  if (roaming) setRoam(false);
  playTour(false); unfresh();
  if (here() >= N - 1 || !lenis) { if (here() >= N - 1) open(); else cutTo(N).then(() => setTimeout(open, 300)); return; }
  const dist = N - progress * N;
  const duration = Math.min(4.5, 1.4 + dist * 0.08); // four or five seconds for the whole village
  ffOn = true; navTo = N;
  hideCard();
  document.body.classList.add('is-ff');
  ffDone = () => {
    if (!ffOn) return;
    ffOn = false; navTo = -1; ffDone = null;
    document.body.classList.remove('is-ff');
    setTimeout(open, 450);
  };
  lenis.scrollTo(scrollMax(), { duration, force: true, easing: (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2), onComplete: () => ffDone?.() });
}
ffEl.querySelector('.w-ff__skip').addEventListener('click', () => {
  if (!ffOn) return;
  lenis.scrollTo(scrollMax(), { immediate: true, force: true });
  progress = smooth = 1;
  ffDone?.();
});

// the live board's panel: one line of what GitHub said, in words
function paintFeedPanel(d) {
  const el = document.getElementById('w-feed-line');
  if (!el) return;
  const c = d?.calendar;
  if (c?.total != null) el.textContent = `${c.total.toLocaleString('en-IN')} contributions in the last year${c.streak ? `, a ${c.streak}-day streak running` : ''}${d.latest ? `. Last push ${agoText(d.latest.at)} to ${d.latest.repo}.` : '.'}`;
  else if (d?.latest) el.textContent = `Last push ${agoText(d.latest.at)} to ${d.latest.repo}. ${d.publicRepos} public repos.`;
}
function agoText(iso) { const h = (Date.now() - new Date(iso)) / 3.6e6; return h < 1 ? 'within the hour' : h < 24 ? `${Math.round(h)} hours ago` : `${Math.round(h / 24)} days ago`; }

// ⇥ the same fast-forward without the form: from anywhere on the path straight to the summit (and Part 2)
function skipToEnd() { if (inside) return; hireMe(() => {}, 'Skipping to the end'); }
document.getElementById('w-end').addEventListener('click', skipToEnd);

// ---------- part 2: at the end of the path, scrolling on walks you into the full site ----------
// The last panel says so and has the button; a visitor who just keeps scrolling gets there too: a ring fills while
// they push past the end, and lets go again if they stop.
const portal = document.createElement('div');
portal.className = 'w-portal';
portal.setAttribute('aria-hidden', 'true');
portal.innerHTML = '<i class="w-portal__ring"><svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" pathLength="1"/></svg><b>2</b></i><span><b>Entering Part 2</b><em>keep going</em></span>';
document.body.append(portal);
let push = 0, pushAt = 0, leaving = false;
const atEnd = () => !roaming && !inside && !ffOn && !idxOpen && progress >= 0.999 && smooth > 1 - 0.1 / N && !document.querySelector('.wdlg:not([hidden])');
function nudge(d) {
  if (leaving || !atEnd()) return;
  unwrap();
  push = Math.min(1, push + d); pushAt = performance.now();
  portal.style.setProperty('--p', push.toFixed(3));
  portal.classList.add('is-on');
  if (push >= 1) {
    leaving = true;
    fade(true).then(() => { window.location.href = './?site=2d&from=world'; });
  }
}
function pushDecay(dt) {
  if (!push || leaving || performance.now() - pushAt < 650) return;
  push = Math.max(0, push - dt * 0.9);
  portal.style.setProperty('--p', push.toFixed(3));
  if (!push) portal.classList.remove('is-on');
}
window.addEventListener('wheel', (e) => { if (e.deltaY > 0) nudge(Math.min(e.deltaY, 120) / 560); }, { passive: true });
let touchY = null;
window.addEventListener('touchstart', (e) => { touchY = e.touches[0].clientY; }, { passive: true });
window.addEventListener('touchmove', (e) => { if (touchY == null) return; const dy = touchY - e.touches[0].clientY; touchY = e.touches[0].clientY; if (dy > 0) nudge(dy / 420); }, { passive: true });
// coming back from part 2 with the browser's back button: the page is as it was, not mid-fade
window.addEventListener('pageshow', (e) => { if (e.persisted) { leaving = false; push = 0; portal.classList.remove('is-on'); fade(false); } });

// the keys: ↓ / space / page down next, ↑ / page up back, Home / End, P play, I index, R free roam, M sound
window.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t.closest?.('input, textarea, select, [contenteditable]')) return;
  if (e.key === 'Escape' && idxOpen) { setIndex(false); return; }
  if (inside || idxOpen || document.querySelector('.wdlg:not([hidden])')) return;
  const k = e.key.toLowerCase();
  if (k === 'i') { setIndex(true); return; }
  if (k === 'm') { soundBtn.click(); return; }
  if (k === 'r') { setRoam(!roaming); return; }
  if (roaming) return;
  const onBtn = t.closest?.('button, a');
  if (k === 'p') { playTour(); return; }
  if (['arrowdown', 'pagedown'].includes(k) || (k === ' ' && !e.shiftKey && !onBtn)) { e.preventDefault(); playTour(false); if (atEnd()) nudge(0.34); else step(1); }
  else if (['arrowup', 'pageup'].includes(k) || (k === ' ' && e.shiftKey && !onBtn)) { e.preventDefault(); playTour(false); step(-1); }
  else if (k === 'home') { e.preventDefault(); playTour(false); fly(0); }
  else if (k === 'end') { e.preventDefault(); skipToEnd(); }
});

// 音 the village's sound: off until asked for; remembered, and back on with the first touch next time
const soundBtn = $('#w-sound');
const showSound = () => soundBtn.setAttribute('aria-pressed', String(ambience.on));
soundBtn.addEventListener('click', async () => { await ambience.toggle(); showSound(); });
if (ambience.remembered()) {
  const go = async () => { ['pointerdown', 'keydown'].forEach((t) => window.removeEventListener(t, go, true)); if (!ambience.on) { await ambience.set(true); showSound(); } };
  ['pointerdown', 'keydown'].forEach((t) => window.addEventListener(t, go, true));
}
// the podcast clip plays over a quieter village
const clip = document.getElementById('w-audio');
clip?.addEventListener('play', () => ambience.duck(true));
clip?.addEventListener('pause', () => ambience.duck(false));
// the mix follows the camera
const PLACE = { monument: 'cliff', rise: 'cliff', onair: 'cliff', summit: 'cliff', toStadium: 'stadium', rim: 'stadium', bowl: 'stadium', trophy: 'stadium', awards: 'stadium', torii: 'shrine', sides: 'shrine', sideA: 'shrine', sideB: 'shrine', stats: 'shrine', statsL: 'shrine', statsR: 'shrine', gate: 'gate', through: 'gate' };
let lastPlace = '';
function updatePlace(i) {
  const pl = PLACE[STOPS[i]?.[2]] || 'village';
  if (pl !== lastPlace) { lastPlace = pl; ambience.setPlace(pl); }
}
// inside: every thing wears a small name tag, so the room explains itself before you touch anything; a tag is a button
// (it opens that thing's story). In his own study Siddhant says hello from across the table until you pick something.
const tagLayer = document.createElement('div');
tagLayer.className = 'w-tags';
tagLayer.setAttribute('aria-hidden', 'true'); // the panel's list is the accessible way to the same things
document.body.append(tagLayer);
let tagEls = [], hello = null;
const short = (t) => (t.length > 26 ? `${t.slice(0, 24).replace(/[\s·,]+$/, '')}…` : t);
function pickThing(id) {
  if (!id) return;
  room.focus(id);
  if (id === HOST) ui?.hostPick?.(); else ui?.itemPick(id);
  if (hello) hello.classList.add('is-mini');
}
function setTags(items, founder) {
  tagLayer.textContent = '';
  tagEls = items.map((it) => {
    const b = document.createElement('button');
    b.type = 'button'; b.tabIndex = -1; b.className = 'w-tag';
    b.textContent = it.tag || short(it.title || '');
    b.addEventListener('click', () => pickThing(it.id));
    tagLayer.append(b);
    return [it.id, b];
  });
  hello = null;
  if (founder) {
    hello = document.createElement('button');
    hello.type = 'button'; hello.tabIndex = -1; hello.className = 'w-hello';
    hello.innerHTML = '<b>Hey, I’m Siddhant 👋</b><span>Everything in this room is real. Tap a tag to hear its story, or tap me to ask anything.</span><i>👋 Ask me anything</i>';
    const h = hello;
    setTimeout(() => h.classList.add('is-mini'), 9000); // then it shrinks to a chip, out of the way of the shelves
    hello.addEventListener('click', () => pickThing(HOST));
    tagLayer.append(hello);
    tagEls.push([HOST, hello]);
  }
}
const tagV = new THREE.Vector3();
function placeTags() {
  if (!tagEls.length) return;
  const r = canvas.getBoundingClientRect();
  // on a wide screen the panel covers the right of the frame: tags stop at its edge
  const pane = document.querySelector('.whome.is-open')?.getBoundingClientRect();
  const wide = innerWidth > 760;
  const right = pane && wide ? Math.min(r.right, pane.left - 4) : r.right;
  const bottom = pane && !wide ? pane.top - 4 : r.bottom; // (a phone's sheet)
  for (const [id, el] of tagEls) {
    const p = room.anchor(id, tagV);
    if (!p) { el.style.visibility = 'hidden'; continue; }
    p.project(room.camera);
    const sx = r.left + ((p.x + 1) / 2) * r.width;
    const sy = r.top + ((1 - p.y) / 2) * r.height;
    const off = p.z > 1 || p.x < -1.02 || sx > right - 8 || p.y > 1.02 || sy > bottom; // (or behind the panel)
    el.style.visibility = off ? 'hidden' : '';
    // kept wholly on screen: a tag at the frame's edge slides in rather than being cut
    const half = (el._w ||= el.offsetWidth) / 2;
    const x = Math.min(Math.max(sx, r.left + half + 6), right - half - 6);
    if (!off) el.style.transform = `translate3d(${x.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -100%)`;
    if (el === hello) { const m = el.classList.contains('is-mini'); if (el._mini !== m) { el._mini = m; el._w = 0; } }
  }
}

// inside: drag to look round the room, point at a thing to see what it is, tap it to turn to it
let peer = null;
canvas.addEventListener('pointerdown', (e) => { if (inside) { peer = { x: e.clientX, y: e.clientY, moved: 0 }; canvas.setPointerCapture(e.pointerId); } });
canvas.addEventListener('pointermove', (e) => {
  if (!inside) return;
  if (peer) { const dx = e.clientX - peer.x, dy = e.clientY - peer.y; peer.moved += Math.abs(dx) + Math.abs(dy); room.turn(dx * 0.004, dy * 0.004); peer.x = e.clientX; peer.y = e.clientY; return; }
  const r = canvas.getBoundingClientRect();
  const id = room.pick(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1));
  room.hover(id);
  ui?.itemHover(id, e.clientX, e.clientY);
  canvas.style.cursor = id ? 'pointer' : 'grab';
});
canvas.addEventListener('pointerup', (e) => {
  if (!inside || !peer) return;
  const tap = peer.moved < 8;
  peer = null;
  if (!tap) return;
  const r = canvas.getBoundingClientRect();
  const id = room.pick(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1));
  pickThing(id);
});

// ---------- loop ----------
const look = new THREE.Vector3(), target = new THREE.Vector3(), lookM = new THREE.Matrix4(), railQ = new THREE.Quaternion();
const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
window.addEventListener('pointermove', (e) => { mouse.x = e.clientX / window.innerWidth - 0.5; mouse.y = e.clientY / window.innerHeight - 0.5; }, { passive: true });
const prog = $('#w-prog');
let smooth = 0, last = performance.now(), roamFade = 0;
// The camera rests at every stop for HOLD of a stop's scroll either side, then cranes to the next one, easing out of
// the old shot and into the new. While it rests it keeps a slow push-in and a faint handheld breath, so a held
// shot is never a still frame.
const HOLD = 0.2;
const rollQ = new THREE.Quaternion(), zAxis = new THREE.Vector3(0, 0, 1), dolly = new THREE.Vector3(), arcV = new THREE.Vector3();
const lerp = THREE.MathUtils.lerp, sm = THREE.MathUtils.smootherstep, D2R = Math.PI / 180;
const rail = { fov: lens(0), i: 0, d: 0 };
function railPose(p, outPos, outQ, t = 0) {
  p = p > 0 ? Math.min(1, p) : 0; // (and NaN to the start)
  // (fast-forwarding, the camera sweeps straight through: no rest at each stop)
  const u = p * N, i = Math.min(N - 1, Math.floor(u)), g = ffOn ? u - i : sm(u - i, HOLD, 1 - HOLD);
  railPos.getPoint((i + g) / N, outPos);
  railLook.getPoint((i + g) / N, look);
  const k = Math.round(u), d = u - k, near = 1 - sm(Math.abs(d), HOLD, 0.5);
  const sh = shotOf(k);
  // the push-in: from half a push short of the mark to half a push past it, over the rest
  const hold = THREE.MathUtils.clamp(d / HOLD, -1, 1) * 0.5 * near; // -0.5 → 0.5 across the rest at this stop
  if (sh.arc) { arcV.subVectors(outPos, look).applyAxisAngle(up, sh.arc * D2R * hold); outPos.copy(look).add(arcV); }
  dolly.subVectors(look, outPos).normalize();
  outPos.addScaledVector(dolly, (sh.push || 2) * hold);
  if (!reduce) {
    const breath = 0.18 * near;
    outPos.x += Math.sin(t * 0.61) * breath; outPos.y += Math.sin(t * 0.83 + 1.3) * breath * 0.6;
    look.x += Math.sin(t * 0.47 + 2.1) * breath * 1.5; look.y += Math.sin(t * 0.71) * breath;
  }
  look.x += mouse.sx * 14; look.y -= mouse.sy * 8; // a touch of parallax from the pointer
  lookM.lookAt(outPos, look, up);
  outQ.setFromRotationMatrix(lookM);
  const roll = lerp(shotOf(i).roll || 0, shotOf(i + 1).roll || 0, g);
  if (roll) outQ.multiply(rollQ.setFromAxisAngle(zAxis, roll * D2R));
  rail.fov = lerp(lens(i), lens(i + 1), g) + (sh.zoom || 0) * hold;
  rail.i = k; rail.d = d;
}
const ss = THREE.MathUtils.smoothstep;
// measure the frame rate over a second or so; two slow seconds in a row and the resolution steps down, three fast
// ones and it steps up (so it settles instead of see-sawing)
const perf = { t: 0, n: 0, slow: 0, fast: 0, from: performance.now() + 4000 };
function adapt(dtRaw, now) {
  if (now < perf.from || dtRaw > 0.25) return; // ignore the opening, and a tab coming back from the background
  perf.t += dtRaw; perf.n++;
  if (perf.t < 1.1) return;
  const avg = perf.t / perf.n;
  perf.t = perf.n = 0;
  perf.slow = avg > 1 / 42 ? perf.slow + 1 : 0;
  perf.fast = avg < 1 / 57 ? perf.fast + 1 : 0;
  let next = pr;
  if (perf.slow >= 2) {
    next = Math.max(PR_MIN, pr - 0.15);
    // already as low as it goes: redraw the shadows less often too
    if (pr <= PR_MIN + 0.01 && shadow.every < 8) { shadow.every *= 2; perf.slow = 0; }
  }
  else if (perf.fast >= 3) next = Math.min(PR_MAX, pr + 0.1);
  if (Math.abs(next - pr) < 0.01) return;
  pr = next; perf.slow = perf.fast = 0;
  renderer.setPixelRatio(pr);
  sized = ''; resize();
}
function frame(now) {
  const dtRaw = (now - last) / 1000;
  const dt = Math.min(0.05, dtRaw);
  last = now;
  adapt(dtRaw, now);
  const t = now / 1000;
  lenis?.raf(now);
  mouse.sx += (mouse.x - mouse.sx) * (1 - Math.exp(-dt * 3));
  mouse.sy += (mouse.y - mouse.sy) * (1 - Math.exp(-dt * 3));
  if (inside) {
    room.update(t, dt);
    post.render(room.scene, room.camera, t);
    placeTags();
    requestAnimationFrame(frame);
    return;
  }
  if (roaming) roamStep(dt);
  else {
    smooth += (progress - smooth) * (1 - Math.exp(-dt * (reduce ? 30 : ffOn ? 14 : 6)));
    pushDecay(dt);
    railPose(smooth, target, railQ, t);
    if (back > 0) {
      back = Math.max(0, back - dt / 1.1);
      const k = THREE.MathUtils.smootherstep(1 - back, 0, 1);
      camera.position.lerpVectors(backFrom, target, k);
      camera.quaternion.slerpQuaternions(backQ, railQ, k);
    } else {
      camera.position.copy(target);
      camera.quaternion.copy(railQ);
    }
    updatePanels(smooth);
    updateFilm(rail.i, rail.d);
    updateCard(dt);
    updateTour(Math.min(dtRaw, 0.25)); // wall-clock time: a slow frame rate mustn't stretch the holds
    if (fresh && smooth > 0.25 / N) unfresh();
    updatePlace(rail.i);
    prog.style.transform = `scaleX(${smooth})`;
  }
  // each shot has its own lens; free roam goes back to the standard one
  const fov = roaming ? (mobile ? 60 : 48) : rail.fov;
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov += (fov - camera.fov) * (roaming || back > 0 ? 1 - Math.exp(-dt * 4) : 1); camera.updateProjectionMatrix(); }
  // the gate opens as the journey starts; the crowd rises as the camera drops into the bowl
  const p = roaming ? 1 : smooth;
  land?.update(t);
  village?.update(t, ss(p, 0.005, (1 / N) * 0.9));
  // (on the long journey they settle again once the camera has left the stadium)
  const settle = stop('overVillage') > 0 ? ss(p, at('awards') + 0.02, at('overVillage')) : 0;
  arena?.update(t, roaming ? 0.3 : ss(p, at('rim'), at('bowl')) * (1 - settle));
  roamFade += ((roaming ? 1 : 0) - roamFade) * (1 - Math.exp(-dt * 4));
  places?.update(t, camera.position, roamFade);
  quarter?.update(t);
  life?.update(t, camera.position);
  leaves?.update(t, camera.position);
  atmos?.update(t);
  shadow.update();
  post.render(scene, camera, t);
  requestAnimationFrame(frame);
}

let sized = '';
function resize() {
  // the world renders only inside the letterbox, so nothing in a shot is hidden under the bars
  const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
  if (sized === `${w}x${h}`) return;
  sized = `${w}x${h}`;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  post.setSize(w, h);
  room?.resize(w, h);
}
window.addEventListener('resize', resize);

// ---------- go ----------
// size the frame before the build, while nothing is queued for the GPU (resizing later waits on all of it)
resize();
window.history.scrollRestoration = 'manual';
// for the screenshot checks: the stops by name, and a jump straight to a point of the journey
window.__rail = {
  N, names: STOPS.map((x) => x[2]),
  state: () => ({ progress, smooth, push, atEnd: atEnd(), roaming, inside, ffOn, idxOpen }),
  jump(p) { lenis?.scrollTo(p * (document.documentElement.scrollHeight - window.innerHeight), { immediate: true }); progress = smooth = p; },
  // free roam, standing at pos and looking at look
  view(pos, look) {
    setRoam(true);
    roamPos.set(...pos); camera.position.set(...pos);
    const d = V(look).sub(V(pos));
    yaw = Math.atan2(-d.x, -d.z); pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
  },
};
window.scrollTo(0, 0);
build().then(() => {
  residents.attach(quarter);
  loadFeed().then((d) => { feed?.update(d); paintFeedPanel(d); });
  requestAnimationFrame(frame);
  // the cut opens the world
  setTimeout(() => {
    const wl = $('#wl');
    wl.classList.add('is-cut');
    document.body.classList.remove('is-loading');
    // the opening title card plays first, as the halves part; the name comes in after it
    rolling = true;
    showCard(0);
    setTimeout(() => wl.remove(), 1600);
  }, 60);
});
