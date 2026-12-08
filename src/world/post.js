import * as THREE from 'three';

// The finishing pass, from the depth buffer: ambient occlusion (the soft darkening where a wall meets the street,
// under the eaves, round every window frame: what makes a model read as a real, solid building), fine ink lines
// (silhouettes from depth jumps, creases from changes in the surface's slope, kept light so it stays an illustrated
// world but not a cartoon), then a light grade: warm grain and a soft vignette. One render, one fullscreen pass.
const vert = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const frag = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uNear, uFar, uLine, uTime, uAO, uP11;
uniform vec3 uInk;
varying vec2 vUv;
float viewZ(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  return uNear * uFar / ((uFar - uNear) * d - uFar); // negative view-space z
}
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec3 col = texture2D(tColor, vUv).rgb;
  vec2 o = uTexel * uLine;
  float z = -viewZ(vUv);
  float zl = -viewZ(vUv - vec2(o.x, 0.0)), zr = -viewZ(vUv + vec2(o.x, 0.0));
  float zd = -viewZ(vUv - vec2(0.0, o.y)), zu = -viewZ(vUv + vec2(0.0, o.y));
  // silhouettes: a neighbour much nearer or farther than this pixel
  float jump = max(max(abs(zl - z), abs(zr - z)), max(abs(zd - z), abs(zu - z))) / z;
  float sil = smoothstep(0.012, 0.03, jump);
  // creases: 1/z is linear across a flat face, so its second difference only lights up where the slope turns
  float iz = 1.0 / z;
  float lap = abs(1.0 / zl + 1.0 / zr - 2.0 * iz) + abs(1.0 / zd + 1.0 / zu - 2.0 * iz);
  float crease = smoothstep(0.09, 0.2, lap / iz) * (1.0 - smoothstep(40.0, 200.0, z));
  // lines thin out into the haze
  float fade = 1.0 - smoothstep(280.0, 1100.0, z);
  float ink = max(sil * 0.8, crease * 0.38) * fade;
  if (z > uFar * 0.98) ink = 0.0; // the sky
  // ambient occlusion: samples in a disc about a metre across in the world; a sample nearer the camera than the
  // plane this pixel lies on (predicted from the slope of 1/z, which is linear across a flat face) is something
  // standing over it
  #if AO_N > 0
  if (uAO > 0.0 && z < 240.0) {
    float il = 1.0 / zl, ir = 1.0 / zr, id = 1.0 / zd, iu = 1.0 / zu;
    float gx = abs(ir - iz) < abs(iz - il) ? ir - iz : iz - il; // the gentler side, so an edge isn't taken for a slope
    float gy = abs(iu - iz) < abs(iz - id) ? iu - iz : iz - id;
    float rad = clamp(0.9 * uP11 / z * 0.5 / uTexel.y, 2.5, 70.0);
    float occ = 0.0, rot = h(gl_FragCoord.xy) * 6.2832;
    for (int i = 0; i < AO_N; i++) {
      float a = float(i) * 2.39996 + rot, rr = rad * sqrt((float(i) + 0.5) / float(AO_N));
      vec2 d = vec2(cos(a), sin(a)) * rr;
      float zs = -viewZ(vUv + d * uTexel);
      float izp = iz + (gx * d.x + gy * d.y) / uLine;
      float dz = (izp > 1e-6 ? 1.0 / izp : 1e6) - zs;
      occ += smoothstep(0.03, 0.3, dz) * (1.0 - smoothstep(1.4, 3.5, dz));
    }
    float ao = 1.0 - occ / float(AO_N) * uAO;
    col *= mix(1.0, ao, 1.0 - smoothstep(110.0, 240.0, z));
  }
  #endif
  col = mix(col, uInk, ink * 0.85);
  // grade: grain and vignette
  col += (h(vUv * 1000.0 + uTime) - 0.5) * 0.02;
  vec2 v = vUv - 0.5;
  col *= 1.0 - dot(v, v) * 0.55;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export function createPost(renderer, { scale = 1, ao = 12 } = {}) {
  const size = new THREE.Vector2();
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1), samples: 0 });
  rt.depthTexture.type = THREE.UnsignedIntType;
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag, depthTest: false, depthWrite: false, defines: { AO_N: ao },
    uniforms: {
      tColor: { value: rt.texture }, tDepth: { value: rt.depthTexture }, uTexel: { value: new THREE.Vector2() },
      uNear: { value: 0.5 }, uFar: { value: 4000 }, uLine: { value: 1 }, uTime: { value: 0 }, uAO: { value: ao ? 0.85 : 0 }, uP11: { value: 1 }, uInk: { value: new THREE.Color(0x1a0a0c) },
    },
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  const qs = new THREE.Scene();
  qs.add(quad);
  const qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  return {
    target: rt, // the world renders into this, so its shaders are compiled for it
    setSize(w, h) {
      renderer.getDrawingBufferSize(size);
      rt.setSize(Math.round(size.x * scale), Math.round(size.y * scale));
      mat.uniforms.uTexel.value.set(1 / (size.x * scale), 1 / (size.y * scale));
      mat.uniforms.uLine.value = Math.max(1, renderer.getPixelRatio() * scale * 0.9);
    },
    render(scene, camera, t) {
      mat.uniforms.uNear.value = camera.near; mat.uniforms.uFar.value = camera.far; mat.uniforms.uP11.value = camera.projectionMatrix.elements[5]; mat.uniforms.uTime.value = t % 100;
      renderer.setRenderTarget(rt);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(qs, qc);
    },
  };
}
