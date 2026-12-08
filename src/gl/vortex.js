import * as THREE from 'three';
import { makeRenderer, bentPlane, fitRenderer, isMobile, adopt, compileAsync } from './utils.js';
import { fitCover } from './orbit.js';

// A descending spiral tower of curved photo strips. Scroll spins it and lifts it past the camera while a cut-out of
// Siddhant free-falls through the middle.
// The helix wraps: a strip that rises off the top of the frame comes back in below it, so the spiral never runs out
// however far the pin goes (it used to end in an empty frame). The strips are opaque and the cut-out is drawn last,
// over everything, so nothing flickers in and out of depth order while it turns.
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

  // The faller: cut-out with a dark echo behind it, always in front of the spiral
  const fallerGroup = new THREE.Group();
  if (fallerTex) {
    const img = fallerTex.image;
    const wide = img.width > img.height;
    const h = wide ? 3.6 : 4.6, w = h * (img.width / img.height);
    const fg = new THREE.PlaneGeometry(w, h);
    const front = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ map: fallerTex, transparent: true, alphaTest: 0.02, side: THREE.DoubleSide, depthTest: false, depthWrite: false }));
    const echo = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ map: fallerTex, color: 0xe0182d, transparent: true, opacity: 0.55, alphaTest: 0.02, side: THREE.DoubleSide, depthTest: false, depthWrite: false }));
    echo.renderOrder = 10; front.renderOrder = 11;
    echo.position.set(0.12, -0.1, -0.08);
    echo.scale.setScalar(1.04);
    fallerGroup.add(echo, front);
  }
  scene.add(fallerGroup);

  // vis: 0..1, how present the spiral is. It gathers in as the section arrives and scatters before it leaves, so the
  // photos never slide in or out with the page's edge cutting through them.
  const state = adopt(shared, { progress: 0, current: 0, vis: 1 });
  state.v = state.vis;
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
      for (const pv of pivots) pv.position.y = wrap(pv.userData.base + lift);
      fallerGroup.position.set(Math.sin(p * 9 + time * 0.6) * 0.5, Math.sin(time * 1.2) * 0.25 - 0.4, 2.2);
      fallerGroup.rotation.set(Math.sin(time * 0.7) * 0.12, Math.sin(p * 6) * 0.35, Math.sin(time * 0.9 + p * 4) * 0.22);
      const k = (window.innerWidth < 900 ? 0.72 : 1) * (0.55 + 0.45 * e);
      tower.scale.setScalar(k);
      tower.position.y = -(1 - e) * 3;
      fallerGroup.scale.setScalar((window.innerWidth < 900 ? 0.62 : 0.9) * e);
      renderer.render(scene, camera);
    },
  };
}
