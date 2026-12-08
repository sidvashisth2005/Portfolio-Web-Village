import * as THREE from 'three';

// Cel shading for the whole world: three flat tones from one light, ink outlines from inverted hulls.
export const PAL = {
  void: 0x060608, ink: 0x0c0c10, steel: 0x1c1a22, wine: 0x2a0b12,
  crimson: 0xe0182d, hot: 0xff4a5c, deep: 0x8e0e1c, ki: 0xffd60a, paper: 0xf4f2ee,
  fog: 0x1a050b,
};

let grad = null;
// three hard steps: shadow, mid, lit
export function gradientMap() {
  if (grad) return grad;
  grad = new THREE.DataTexture(new Uint8Array([70, 150, 255]), 3, 1, THREE.RedFormat);
  grad.minFilter = grad.magFilter = THREE.NearestFilter;
  grad.generateMipmaps = false;
  grad.needsUpdate = true;
  return grad;
}

export const toon = (color, opts = {}) => new THREE.MeshToonMaterial({ color, gradientMap: gradientMap(), ...opts });

// A toon material whose surface texture is applied by world position (triplanar): the texture's colour multiplies
// the piece's vertex colour, at `scale` repeats per metre, the same density on any wall, roof or rock.
export function triToon(tex, scale = 0.25, opts = {}) {
  const m = new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true, gradientMap: gradientMap(), ...opts });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.tTri = { value: tex };
    sh.uniforms.uTri = { value: scale };
    sh.vertexShader = 'varying vec3 vTriP;\nvarying vec3 vTriN;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vec4 triW = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        triW = instanceMatrix * triW;
      #endif
      triW = modelMatrix * triW;
      vTriP = triW.xyz;
      vTriN = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = 'uniform sampler2D tTri;\nuniform float uTri;\nvarying vec3 vTriP;\nvarying vec3 vTriN;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      vec3 triB = pow(abs(normalize(vTriN)), vec3(4.0));
      triB /= (triB.x + triB.y + triB.z);
      vec3 triT = texture2D(tTri, vTriP.zy * uTri).rgb * triB.x + texture2D(tTri, vTriP.xz * uTri).rgb * triB.y + texture2D(tTri, vTriP.xy * uTri).rgb * triB.z;
      diffuseColor.rgb *= triT;`);
  };
  // the texture and scale are uniforms, so every triplanar material shares one shader program
  m.customProgramCacheKey = () => 'tri';
  return m;
}

// Outline: a back-face copy pushed out along its normals and drawn in ink (works on smooth meshes)
const hulls = new Map();
export function hullMaterial(thickness = 0.08, color = 0x000000) {
  const key = `${thickness}|${color}`;
  if (hulls.has(key)) return hulls.get(key);
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `vec3 transformed = position + normal * ${thickness.toFixed(4)};`);
  };
  m.customProgramCacheKey = () => `hull${thickness}`;
  hulls.set(key, m);
  return m;
}
export function outline(mesh, thickness = 0.08, color = 0x000000) {
  const h = new THREE.Mesh(mesh.geometry, hullMaterial(thickness, color));
  h.raycast = () => {};
  mesh.add(h);
  return mesh;
}

// toon mesh with an outline, positioned
export function part(geo, color, { at = [0, 0, 0], rot = [0, 0, 0], line = 0.08, emissive, mat } = {}) {
  const m = new THREE.Mesh(geo, mat || toon(color, emissive ? { emissive, emissiveIntensity: 1 } : {}));
  m.position.set(...at);
  m.rotation.set(...rot);
  if (line) outline(m, line);
  return m;
}

// unlit glowing material (neon, lamps, screens)
export const glow = (color, opts = {}) => new THREE.MeshBasicMaterial({ color, toneMapped: false, fog: true, ...opts });

// a canvas texture with text, for signs and screens
// Text painted on a sign must never run off its edges, whatever the font's real width turns out to be: any line
// wider than the room it has (inside a margin of the canvas, measured from where it is anchored) is drawn at a
// smaller size instead. Only plain, untransformed text is fitted; a sign that rotates or mirrors its context lays
// itself out.
function fitted(x, w) {
  const fill = x.fillText.bind(x), stroke = x.strokeText.bind(x);
  const pad = w * 0.075;
  const fit = (draw) => (text, cx, cy, maxW) => {
    const m = x.getTransform();
    if (m.a !== 1 || m.b !== 0 || m.c !== 0 || m.d !== 1) return draw(text, cx, cy, maxW);
    const ax = cx + m.e, al = x.textAlign;
    const room = al === 'center' ? 2 * Math.min(ax, w - ax) - 2 * pad : al === 'right' || al === 'end' ? ax - pad : w - ax - pad;
    const tw = x.measureText(text).width, lim = Math.min(room, maxW ?? Infinity);
    if (!(tw > lim) || lim <= 0) return draw(text, cx, cy, maxW);
    const font = x.font, k = lim / tw;
    x.font = font.replace(/([\d.]+)px/, (_, n) => `${(n * k).toFixed(2)}px`);
    draw(text, cx, cy);
    x.font = font;
  };
  x.fillText = fit(fill); x.strokeText = fit(stroke);
  return x;
}
export function textTexture(draw, w = 512, h = 512) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(fitted(c.getContext('2d'), w), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
