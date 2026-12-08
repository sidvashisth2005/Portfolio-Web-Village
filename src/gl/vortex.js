import * as THREE from 'three';
import { makeRenderer, bentPlane, fitRenderer, isMobile, adopt, compileAsync } from './utils.js';
import { fitCover } from './orbit.js';

// A descending spiral tower of curved photo strips. Scroll spins it and lifts it past the camera while a cut-out of
// Siddhant floats in the middle: inside the spiral, so the near strips pass in front of him and the far ones behind.
// The helix wraps: a strip that rises off the top of the frame comes back in below it, so the spiral never runs out
// however far the pin goes (it used to end in an empty frame). The strips are opaque and the cut-out is drawn last,
// inside it with a depth test (cut out by alpha, so there is no sorting to flicker).
const STEP_Y = 0.5; // each strip sits this far below the one before
// the helix's height before it repeats: taller than the frame on every screen, so the wrap is never seen; 52 strips
// turn almost exactly six times round, so the strip that wraps lands where the helix would have put it anyway
const SPAN = 26;
const LIFT = 14; // how far the whole helix rises over the pin
export function createVortex(canvas, textures, fallerTex, shared) {
  const renderer = makeRenderer(canvas, { alpha: true, antialias: !isMobile() });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(0, 1.2, 12.5);
  camera.lookAt(0, 0, 0);

  const radius = 4.2;
  const tower = new THREE.Group();
  scene.add(tower);
  const pw = 2.9, ph = 1.9;
  const geo = bentPlane(pw, ph, radius, isMobile() ? 12 : 24);
  const count = Math.round(SPAN / STEP_Y);
  // one material per photo, shared by its strips
  const mats = textures.map((src) => {
    const t = src.clone(); t.needsUpdate = true; fitCover(t, pw / ph);
    return new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide });
  });
  const pivots = [];
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(geo, mats[i % mats.length]);
    const pivot = new THREE.Group();
    // each strip covers pw / radius radians of the circle; step just past that so neighbours never overlap
    pivot.rotation.y = i * (pw / radius + 0.035);
    pivot.userData.base = SPAN / 2 - i * STEP_Y;
    m.position.z = radius;
    pivot.add(m);
    tower.add(pivot);
    pivots.push(pivot);
  }

  // The faller: cut-out with a red echo behind it, in the middle of the spiral. The photo ends in a hard edge at the
  // waist, so it melts away toward the bottom instead.
  const fallerGroup = new THREE.Group();
  if (fallerTex?.image) {
    const src = fallerTex.image, c = document.createElement('canvas');
    c.width = src.width; c.height = src.height;
    const x = c.getContext('2d');
    x.drawImage(src, 0, 0);
    x.globalCompositeOperation = 'destination-in';
    // an ImageBitmap arrives already flipped (flipY false): its picture's bottom is the canvas's top row
    const up = fallerTex.flipY === false;
    const gr = up ? x.createLinearGradient(0, c.height, 0, 0) : x.createLinearGradient(0, 0, 0, c.height);
    gr.addColorStop(0, '#000'); gr.addColorStop(0.62, '#000'); gr.addColorStop(0.97, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, c.width, c.height);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = fallerTex.colorSpace; tex.flipY = fallerTex.flipY; tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    fallerTex = tex;
    const img = c;
    const wide = img.width > img.height;
    const h = wide ? 3.6 : 4.6, w = h * (img.width / img.height);
    const fg = new THREE.PlaneGeometry(w, h);
    const front = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ map: fallerTex, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide }));
    const echo = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ map: fallerTex, color: 0xe0182d, transparent: true, opacity: 0.45, alphaTest: 0.02, side: THREE.DoubleSide, depthWrite: false }));
    echo.renderOrder = 10; front.renderOrder = 11;
    echo.position.set(0.12, -0.1, -0.08);
    echo.scale.setScalar(1.04);
    fallerGroup.add(echo, front);
  }
  scene.add(fallerGroup);

  // vis: 0..1, how present the spiral is. It gathers in as the section arrives and scatters before it leaves, so the
  // photos never slide in or out with the page's edge cutting through them.
  const state = adopt(shared, { progress: 0, current: 0, vis: 1, end: 0 });
  state.v = state.vis;
  let endS = 0; // the ending, eased like the rest
  function resize() {
    fitRenderer(renderer, camera, canvas);
    tower.scale.setScalar(window.innerWidth < 900 ? 0.72 : 1);
    fallerGroup.scale.setScalar(window.innerWidth < 900 ? 0.62 : 0.9);
  }
  resize();
  window.addEventListener('resize', resize);

  const wrap = (y) => ((((y + SPAN / 2) % SPAN) + SPAN) % SPAN) - SPAN / 2;
  let last = 0;
  return {
    state,
    compile: () => compileAsync(renderer, scene, camera),
    render(time) {
      // ease toward the scroll at the same speed whatever the screen's refresh rate
      const dt = last ? Math.min(0.1, Math.max(0, time - last)) : 0.016;
      last = time;
      state.current += (state.progress - state.current) * (1 - Math.exp(-dt * 6));
      const p = state.current;
      state.v += (state.vis - state.v) * (1 - Math.exp(-dt * 8));
      const v = state.v, e = v * v * (3 - 2 * v);
      canvas.style.opacity = Math.min(1, v * 1.6).toFixed(3);
      if (v < 0.002) { renderer.clear(); return; }
      tower.rotation.y = p * Math.PI * 3.2 + time * 0.05 - (1 - e) * 2.4;
      const lift = p * LIFT;
      // the ending: the helix rises up and out of the frame for good (no wrapping round), then he steps forward
      endS += (state.end - endS) * (1 - Math.exp(-dt * 6));
      const sm = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
      const rise = sm(endS / 0.7) * 24, pop = sm((endS - 0.3) / 0.7), calm = 1 - pop;
      for (const pv of pivots) pv.position.y = wrap(pv.userData.base + lift) + rise;
      fallerGroup.position.set(Math.sin(p * 9 + time * 0.6) * 0.35 * calm, (Math.sin(time * 1.2) * 0.2 - 0.3) * calm + pop * 0.2, 0.6 + pop * 3.2);
      fallerGroup.rotation.set(Math.sin(time * 0.7) * 0.08 * calm, Math.sin(p * 6) * 0.25 * calm + Math.sin(time * 0.8) * 0.06 * pop, Math.sin(time * 0.9 + p * 4) * 0.12 * calm);
      const k = (window.innerWidth < 900 ? 0.72 : 1) * (0.55 + 0.45 * e);
      tower.scale.setScalar(k);
      tower.position.y = -(1 - e) * 3;
      fallerGroup.scale.setScalar((window.innerWidth < 900 ? 0.62 : 0.9) * e * (1 + pop * 0.12));
      renderer.render(scene, camera);
    },
  };
}
