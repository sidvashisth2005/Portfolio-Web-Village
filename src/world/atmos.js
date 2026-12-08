import * as THREE from 'three';
import { rng } from './kit.js';

// The air of the village at dusk: smoke rising from the kitchens' vents and drifting with the wind, and fireflies
// over the fields and the river banks. Each is one draw call of points, moved entirely in the vertex shader (so
// they cost the CPU nothing per frame), and both take the scene's fog like everything else.
const VERT_FOG = /* glsl */ `
  #include <fog_pars_vertex>
`;
function pointsMaterial({ vertex, fragment, uniforms, blending = THREE.NormalBlending }) {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, uniforms]),
    vertexShader: VERT_FOG + vertex,
    fragmentShader: '#include <fog_pars_fragment>\n' + fragment,
    transparent: true, depthWrite: false, fog: true, blending,
  });
}

// smoke: from vents at [x, y, z], each a column of puffs that rise, swell and thin out, leaning with the wind
function smoke(sources, { mobile }) {
  const PER = mobile ? 10 : 16;
  const n = sources.length * PER;
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  sources.forEach(([x, y, z], s) => {
    for (let k = 0; k < PER; k++) { const i = s * PER + k; pos.set([x, y, z], i * 3); seed[i] = k / PER + s * 0.137; }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const m = pointsMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 1 } },
    vertex: /* glsl */ `
      attribute float seed;
      uniform float uTime, uScale;
      varying float vA;
      void main() {
        float ph = fract(uTime * 0.045 + seed);
        vec3 p = position;
        p.y += ph * 26.0;
        p.x += ph * ph * 16.0 + sin(uTime * 0.4 + seed * 20.0) * ph * 2.0; // the wind off the cliff, west to east
        p.z += ph * 5.0;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); vec4 mv = mvPosition;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = min(70.0, (6.0 + ph * 26.0) * uScale * (300.0 / -mv.z)); // close to the lens a puff would fill the frame
        vA = smoothstep(0.0, 0.12, ph) * (1.0 - ph);
        #include <fog_vertex>
      }`,
    fragment: /* glsl */ `
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * vA * 0.32;
        if (a < 0.004) discard;
        gl_FragColor = vec4(vec3(0.86, 0.8, 0.78), a);
        #include <fog_fragment>
      }`,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  return p;
}

// fireflies: they wander a little round their spot and pulse on and off, each in its own time
function fireflies(spots, { mobile }) {
  const n = spots.length;
  const pos = new Float32Array(n * 3), seed = new Float32Array(n);
  spots.forEach((s, i) => { pos.set(s, i * 3); seed[i] = (i * 0.618) % 1; });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const m = pointsMaterial({
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uScale: { value: mobile ? 1.3 : 1 } },
    vertex: /* glsl */ `
      attribute float seed;
      uniform float uTime, uScale;
      varying float vA;
      void main() {
        float t = uTime * (0.3 + seed * 0.3) + seed * 40.0;
        vec3 p = position + vec3(sin(t) * 2.5, sin(t * 1.7) * 0.8, cos(t * 0.8) * 2.5);
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); vec4 mv = mvPosition;
        gl_Position = projectionMatrix * mv;
        gl_PointSize = 5.0 * uScale * (200.0 / -mv.z) + 1.5;
        vA = pow(max(0.0, sin(uTime * (0.8 + seed) + seed * 30.0)), 3.0);
        #include <fog_vertex>
      }`,
    fragment: /* glsl */ `
      varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * vA;
        if (a < 0.01) discard;
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.4) * a, a);
        #include <fog_fragment>
      }`,
  });
  const p = new THREE.Points(g, m);
  p.frustumCulled = false;
  return p;
}

export function buildAtmos(scene, { mobile, heightAt, colliders = [] }) {
  const r = rng(1907);
  const group = new THREE.Group();
  // a vent on one house in four (not the big halls, which are the bigger colliders), from its ridge
  const vents = colliders.filter((c, i) => c[2] < 14 && i % (mobile ? 7 : 4) === 0).slice(0, mobile ? 40 : 110).map(([x, z, , h]) => [x, h + 0.5, z]);
  const sm = vents.length ? smoke(vents, { mobile }) : null;
  // fireflies over the fields between the houses and the forest, and along the river
  const spots = [];
  const N = mobile ? 220 : 520;
  for (let i = 0; i < N; i++) {
    const a = r() * Math.PI * 2, d = 90 + r() * 330, x = Math.cos(a) * d, z = Math.sin(a) * d;
    spots.push([x, heightAt(x, z) + 1 + r() * 5, z]);
  }
  const ff = fireflies(spots, { mobile });
  if (sm) group.add(sm);
  group.add(ff);
  scene.add(group);
  return {
    update(t) {
      if (sm) sm.material.uniforms.uTime.value = t;
      ff.material.uniforms.uTime.value = t;
    },
  };
}
