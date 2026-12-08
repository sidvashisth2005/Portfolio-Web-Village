import * as THREE from 'three';
import { plaster, wood, stone, thatch, paving, gravel } from './textures.js';
import { roofTiles, latticeTex } from './kit.js';
import { glow } from './toon.js';

// The materials the village's buildings are made of. Real houses don't look like the clean boxes a modeller makes:
// plaster is never one flat colour, mud splashes up the foot of every wall, rain runs down from the sills and the
// eaves and leaves streaks, roofs gather dirt and moss, glass reflects the sky. So the buildings use lit, physically
// based surfaces (not the cel shading of the land and the trees) and every one is weathered in the shader by its
// position in the world: the same wall texture never repeats the same way twice, and nothing has to be painted per
// house. They take the sun's shadows and the dusk sky (scene.environment) as fill light.

// a little value noise in GLSL, on world positions
const NOISE = /* glsl */ `
float wH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wN(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(wH(i), wH(i + vec2(1.0, 0.0)), f.x), mix(wH(i + vec2(0.0, 1.0)), wH(i + vec2(1.0, 1.0)), f.x), f.y); }
float wF(vec2 p){ return wN(p) * 0.55 + wN(p * 2.13 + 7.1) * 0.3 + wN(p * 4.7 - 3.3) * 0.15; }
`;

// patch a material: world position and normal into the fragment shader, an optional triplanar texture, then the
// weathering: { tri, scale, ground, grime (mud at the foot), streak (rain), mottle (blotches), moss (on up-facing) }
function weathered(m, { tri = null, scale = 0.2, ground = 0, grime = 0.3, streak = 0.18, mottle = 0.12, moss = 0, key }) {
  const u = { tTri: { value: tri }, uTri: { value: scale }, uGround: { value: ground }, uW: { value: new THREE.Vector4(grime, streak, mottle, moss) } };
  m.userData.weather = u;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = 'varying vec3 vWP;\nvarying vec3 vWN;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 wp4 = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4;
      #endif
      wp4 = modelMatrix * wp4;
      vWP = wp4.xyz;
      vWN = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = `uniform sampler2D tTri;\nuniform float uTri, uGround;\nuniform vec4 uW;\nvarying vec3 vWP;\nvarying vec3 vWN;\n${NOISE}\n` +
      sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      vec3 wn = normalize(vWN);
      ${tri ? `vec3 tb = pow(abs(wn), vec3(4.0)); tb /= (tb.x + tb.y + tb.z);
      diffuseColor.rgb *= texture2D(tTri, vWP.zy * uTri).rgb * tb.x + texture2D(tTri, vWP.xz * uTri).rgb * tb.y + texture2D(tTri, vWP.xy * uTri).rgb * tb.z;` : ''}
      float wy = vWP.y - uGround;
      float wall = 1.0 - smoothstep(0.35, 0.8, abs(wn.y)); // 1 on a wall, 0 on a floor or a roof
      vec2 wa = abs(wn.x) > abs(wn.z) ? vWP.zy : vWP.xy; // along the wall, and up
      // blotches: the plaster patched and repainted over the years, lighter and darker, a little warmer or cooler
      float bl = wF(vWP.xz * 0.11 + vWP.y * 0.07);
      diffuseColor.rgb *= 1.0 + (bl - 0.5) * 2.0 * uW.z;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.04, 0.98, 0.9), (wN(vWP.xz * 0.05) - 0.3) * uW.z * 3.0);
      // rain streaks: running down the walls from every ledge, in columns
      float col = wN(vec2(wa.x * 2.3, 0.0)) * wN(vec2(wa.x * 0.7 + 4.0, wa.y * 0.12));
      float st = smoothstep(0.35, 0.75, col) * smoothstep(0.2, 0.9, wN(vec2(wa.x * 5.0, wa.y * 0.35)));
      diffuseColor.rgb *= 1.0 - st * uW.y * wall;
      // the foot of the wall: mud splashed up from the street, highest in patches, fading upward
      float splash = 0.55 + wF(wa * vec2(0.8, 0.0) + 2.0) * 1.1;
      float g = (1.0 - smoothstep(0.0, splash, wy)) * (0.75 + 0.25 * wN(wa * 6.0));
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.55, 0.48, 0.42), g * uW.x * wall);
      // moss and soot where water sits: on the up-facing slopes, in patches
      float up = smoothstep(0.3, 0.8, wn.y);
      float mo = smoothstep(0.55, 0.8, wF(vWP.xz * 0.35)) * up;
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.62, 0.7, 0.45), mo * uW.w);
      diffuseColor.rgb *= 1.0 - smoothstep(0.6, 0.95, wF(vWP.xz * 0.9 + 11.0)) * uW.w * 0.5 * up;`);
  };
  m.customProgramCacheKey = () => `weather:${key}:${tri ? 1 : 0}`;
  return m;
}

const std = (o) => new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, metalness: 0, ...o });

// lit windows: every room a little different, a warm lamp in one, a cooler screen in the next, one half drawn
// curtain, brighter at the top where the ceiling light hangs
function rooms() {
  const m = glow(0xffc070);
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 wp4 = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4;
      #endif
      vWP = (modelMatrix * wp4).xyz;`);
    sh.fragmentShader = `varying vec3 vWP;\n${NOISE}\n` + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      vec3 cell = floor(vWP / vec3(2.6, 3.2, 2.6));
      float r1 = wH(cell.xz + cell.y * 17.0), r2 = wH(cell.zx * 1.7 + cell.y * 3.0 + 9.0);
      vec3 lamp = r1 < 0.6 ? vec3(1.0, 0.72, 0.4) : r1 < 0.85 ? vec3(1.0, 0.86, 0.62) : vec3(0.72, 0.82, 1.0);
      diffuseColor.rgb = lamp * (0.55 + 0.6 * r2);
      float fy = fract(vWP.y / 3.2);
      diffuseColor.rgb *= 0.75 + 0.45 * smoothstep(0.2, 0.9, fy);
      // a curtain drawn across part of it: darker, warmer
      float cx = fract((vWP.x + vWP.z) * 0.9);
      if (r2 > 0.55 && cx < 0.38) diffuseColor.rgb *= vec3(0.55, 0.32, 0.22);`);
  };
  m.customProgramCacheKey = () => 'rooms';
  return m;
}

// unlit windows: glass that mirrors the dusk sky (strongest at a glancing angle), and behind it a dark room: in some
// a curtain drawn, in some a paper blind, in some a lamp left on deep inside
function windows() {
  const m = new THREE.MeshStandardMaterial({ color: 0x9aa0b0, roughness: 0.08, metalness: 0.75, envMapIntensity: 1.1 });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 wp4 = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        wp4 = instanceMatrix * wp4;
      #endif
      vWP = (modelMatrix * wp4).xyz;`);
    sh.fragmentShader = `varying vec3 vWP;\n${NOISE}\n` + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      vec3 cell = floor(vWP / vec3(2.2, 3.2, 2.2));
      float r1 = wH(cell.xz + cell.y * 13.0), r2 = wH(cell.zx * 2.3 + cell.y * 5.0 + 3.0);
      float along = fract((vWP.x + vWP.z) * 0.8), up = fract(vWP.y / 3.2);
      vec3 room = vec3(0.025, 0.022, 0.03);
      if (r1 < 0.3) room = mix(vec3(0.42, 0.36, 0.3), vec3(0.3, 0.34, 0.42), r2) * (along < 0.45 || along > 0.8 ? 0.55 : 0.08); // curtains
      else if (r1 < 0.45) room = vec3(0.55, 0.5, 0.42) * (0.35 + 0.3 * up); // a paper blind
      else if (r1 > 0.92) room = vec3(0.5, 0.3, 0.12) * smoothstep(0.1, 0.6, up) * 0.6; // a lamp deep in the room
      totalEmissiveRadiance += room;
      metalnessFactor *= r1 < 0.45 ? 0.55 : 1.0;`);
  };
  m.customProgramCacheKey = () => 'windows';
  return m;
}

// the sky the glass and the wet tiles reflect: the dusk gradient, the sun's glow low in the west
export function duskEnvironment(renderer, sunDir) {
  const sc = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uSun: { value: sunDir.clone().normalize() } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform vec3 uSun; varying vec3 vD;
      void main(){
        float y = vD.y;
        vec3 top = vec3(0.32, 0.26, 0.42), mid = vec3(0.95, 0.55, 0.38), low = vec3(0.55, 0.36, 0.3), ground = vec3(0.22, 0.17, 0.15);
        vec3 c = y > 0.0 ? mix(mid, top, pow(y, 0.6)) : mix(low, ground, smoothstep(0.0, 0.3, -y));
        c += vec3(1.0, 0.62, 0.35) * pow(max(dot(vD, uSun), 0.0), 8.0) * 1.6;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  sc.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat));
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(sc, 0.02).texture;
  pm.dispose(); mat.dispose();
  return env;
}

// one set per ground level (the village floor, the quarter on its terrace), shared by everything built on it; all
// the sets share the same few shader programs
const sets = new Map();
export function buildingMaterials({ ground = 0 } = {}) {
  if (sets.has(ground)) return sets.get(ground);
  const rough = (r) => ({ roughness: r });
  const set = {
    plaster: weathered(std(rough(0.93)), { ground, tri: plaster(), scale: 0.16, grime: 0.55, streak: 0.22, mottle: 0.1, key: 'w' }),
    red: weathered(std(rough(0.9)), { ground, tri: plaster(), scale: 0.08, grime: 0.4, streak: 0.15, mottle: 0.08, key: 'w' }),
    wood: weathered(std(rough(0.82)), { ground, tri: wood(), scale: 0.32, grime: 0.35, streak: 0.1, mottle: 0.14, key: 'w' }),
    stone: weathered(std(rough(0.95)), { ground, tri: stone(), scale: 0.2, grime: 0.3, streak: 0.12, mottle: 0.16, moss: 0.5, key: 'w' }),
    thatch: weathered(std(rough(1)), { ground, tri: thatch(), scale: 0.26, grime: 0, streak: 0, mottle: 0.2, moss: 0.4, key: 'w' }),
    roof: weathered(std({ roughness: 0.62, map: roofTiles(), envMapIntensity: 0.8 }), { ground, grime: 0, streak: 0, mottle: 0.16, moss: 0.55, key: 'r' }),
    tank: weathered(std({ roughness: 0.55, metalness: 0.15 }), { ground, grime: 0.25, streak: 0.25, mottle: 0.08, key: 'r' }),
    yard: weathered(std(rough(0.97)), { ground, tri: gravel(), scale: 0.16, grime: 0, streak: 0, mottle: 0.25, moss: 0.5, key: 'w' }),
    glass: windows(),
    lit: rooms(),
    lattice: std({ roughness: 0.8, map: latticeTex(), alphaTest: 0.5 }),
    cloth: std({ roughness: 1, side: THREE.DoubleSide }),
  };
  sets.set(ground, set);
  return set;
}

// paved streets and plazas: worn slabs, blotched by feet and weather, moss in the joints; they take the shadows
const paveCache = new Map();
export function paved(color, scale = 0.09) {
  const k = `${color}|${scale}`;
  if (!paveCache.has(k)) paveCache.set(k, weathered(new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0 }), { tri: paving(), scale, grime: 0, streak: 0, mottle: 0.22, moss: 0.25, key: 'p' }));
  return paveCache.get(k);
}
// mark meshes as taking the sun's shadows (the ground, the streets)
export const receive = (...meshes) => { meshes.forEach((m) => { m.receiveShadow = true; }); return meshes[0]; };
