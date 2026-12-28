// 생물 모델 읽기, 생물 재질(단색 x 빛), 헤엄 동작. 물에 의한 색 변화는 water.js가 거리로 계산한다.
import * as THREE from 'three';

const VERT = `
varying vec3 vCol, vN, vW;
#ifdef FISH
attribute vec3 aSwim; // 박자, 힘, 도는 정도
#endif
#include <skinning_pars_vertex>
void main(){
  vCol = color;
  #include <skinbase_vertex>
  #include <beginnormal_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec3 n = objectNormal;
  #ifdef FISH
    float s = position.x + 0.45, k = s * 4.2, amp = aSwim.y * (0.018 + 0.105 * s * s), b = max(0.0, s - 0.3);
    transformed.z += sin(aSwim.x - k) * amp + aSwim.z * b * b * 0.55;
    n.x -= (-4.2 * cos(aSwim.x - k) * amp + aSwim.z * b * 1.1) * n.z;
  #endif
  vec4 w = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    w = instanceMatrix * w; n = mat3(instanceMatrix) * n;
  #endif
  w = modelMatrix * w; vN = mat3(modelMatrix) * n; vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = `
varying vec3 vCol, vN, vW; uniform vec3 uSun; uniform sampler2D tCaustic; uniform float uTile;
void main(){
  vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;
  float l = dot(N, uSun) * 0.5 + 0.5;
  // 그늘로 갈수록 어두워지는 대신 청록 -> 파랑 -> 보라로 돈다
  vec3 r = mix(vec3(0.361, 0.445, 0.823), vec3(0.397, 0.565, 0.905), smoothstep(0.10, 0.38, l));
  r = mix(r, vec3(0.445, 0.761, 0.965), smoothstep(0.38, 0.62, l));
  r = mix(r, vec3(0.640, 0.990, 1.000), smoothstep(0.62, 0.90, l));
  float warm = clamp((vCol.r - vCol.b) * 1.3, 0.0, 1.0); // 노랑과 주황은 색을 살린다
  vec3 c = vCol * mix(mix(vec3(1.0), r, 0.88), mix(vec3(0.62, 0.50, 0.62), vec3(1.06), smoothstep(0.08, 0.75, l)), warm);
  // 수면에서 꺾여 들어온 햇빛 무늬. 해 방향으로 수면까지 거슬러 올라가 읽는다
  float k = texture2D(tCaustic, (vW.xz - uSun.xz / uSun.y * vW.y) / uTile, 0.6).r;
  float sun = smoothstep(-0.05, 0.75, dot(N, uSun)) * exp(vW.y * 0.03);
  c *= mix(1.0, 0.70 + 0.52 * min(k, 4.5), sun);
  c *= 0.72 + 0.62 * exp(vW.y * 0.07); // 깊을수록 햇빛이 준다
  gl_FragColor = vec4(c, 1.0);
}`;

export function skinMaterial(uniforms, defines = {}) {
  return new THREE.ShaderMaterial({ uniforms, defines, vertexShader: VERT, fragmentShader: FRAG, vertexColors: true, side: THREE.DoubleSide });
}

// ---------- 모델 ----------
function geometryOf(d) {
  const color = d.c.map((c) => new THREE.Color().setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace));
  const seen = new Map(), pos = [], nor = [], col = [], si = [], sw = [], idx = [];
  for (let k = 0; k < d.t.length; k += 6) for (let j = 0; j < 3; j++) {
    const v = d.t[k + j], c = d.t[k + 3 + j], key = v * 1024 + c;
    let i = seen.get(key);
    if (i === undefined) {
      seen.set(key, (i = pos.length / 3));
      pos.push(d.v[v * 3] / 1e4 - 0.45, d.v[v * 3 + 1] / 1e4, d.v[v * 3 + 2] / 1e4);
      nor.push(d.n[v * 3] / 100, d.n[v * 3 + 1] / 100, d.n[v * 3 + 2] / 100);
      col.push(color[c].r, color[c].g, color[c].b);
      if (d.w) for (let q = 0; q < 4; q++) {
        si.push((d.w[v][q * 2] ?? 1) - 1);
        sw.push((d.w[v][q * 2 + 1] ?? 0) / 100);
      }
    }
    idx.push(i);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (d.w) {
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  }
  g.setIndex(idx);
  return g;
}

export async function loadModels(names, progress) {
  const out = {};
  let n = 0;
  await Promise.all(names.map(async (name) => {
    const res = await fetch(`models/${name}.json`);
    if (!res.ok) throw new Error(`${name} ${res.status}`);
    const d = await res.json();
    out[name] = { geometry: geometryOf(d), bones: d.b };
    progress(++n / names.length);
  }));
  return out;
}

export function rigged(model, material, len) {
  const bones = model.bones.map((b) => Object.assign(new THREE.Bone(), { name: b[0] }));
  const at = model.bones.map((b) => new THREE.Vector3(b[2] / 1e4 - 0.45, b[3] / 1e4, b[4] / 1e4));
  model.bones.forEach((b, i) => {
    bones[i].position.copy(at[i]);
    if (b[1]) { bones[i].position.sub(at[b[1] - 1]); bones[b[1] - 1].add(bones[i]); }
  });
  const mesh = new THREE.SkinnedMesh(model.geometry, material);
  mesh.add(bones[model.bones.findIndex((b) => !b[1])]);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.frustumCulled = false;
  mesh.scale.setScalar(len);
  mesh.rotation.order = 'YXZ';
  return mesh;
}

// ---------- 뼈로 헤엄치기 (art/swim.luau와 같은 값) ----------
// 각도는 도 단위 [비틀기 X, 좌우 Y, 위아래 Z]. lag: 앞 관절보다 늦는 박자.
const STYLE = {
  humpback: { period: 4.6, sharp: 0.12, joints: [
    ['Root', [0, 0, 1.6], 0], ['Head', [0, 0, -3.2], 0.02, [0, 11, 0], [0, 0, -9]], ['Spine1', [0, 0, 3.5], 0.06, [0, -10, 0], [0, 0, 7]],
    ['Spine2', [0, 0, 6.5], 0.13, [0, -11, 0], [0, 0, 8]], ['Tail1', [0, 0, 9], 0.20, [0, -10, 0], [0, 0, 8]], ['Tail2', [0, 0, 11], 0.28, [0, -8, 0], [0, 0, 6]],
    ['Fluke', [0, 0, 17], 0.38, [6, -4, 0]], ['FlukeTipL', [7, 0, 5], 0.52], ['FlukeTipR', [-7, 0, 5], 0.52],
    ['FlipperL', [7, 3, 0], 0.30, [8, 6, 0], [0, 0, 10]], ['FlipperTipL', [8, 2, 0], 0.44], ['FlipperR', [-7, -3, 0], 0.30, [8, 6, 0], [0, 0, 10]], ['FlipperTipR', [-8, -2, 0], 0.44]] },
  dolphin: { period: 0.95, sharp: 0.08, joints: [
    ['Root', [0, 0, 2.2], 0], ['Head', [0, 0, -3.5], 0.02, [0, 13, 0], [0, 0, -11]], ['Spine1', [0, 0, 3], 0.06, [0, -12, 0], [0, 0, 8]],
    ['Spine2', [0, 0, 7], 0.13, [0, -12, 0], [0, 0, 9]], ['Tail1', [0, 0, 11], 0.21, [0, -10, 0], [0, 0, 8]], ['Tail2', [0, 0, 13], 0.29, [0, -8, 0]],
    ['Fluke', [0, 0, 19], 0.40], ['FlukeTipL', [6, 0, 4], 0.52], ['FlukeTipR', [-6, 0, 4], 0.52],
    ['FlipperL', [4, 0, 0], 0.30, [10, 6, 0], [0, 0, 12]], ['FlipperR', [-4, 0, 0], 0.30, [10, 6, 0], [0, 0, 12]]] },
};
const ZERO = [0, 0, 0], RAD = Math.PI / 180;

export class Swimmer {
  constructor(mesh, style) {
    this.style = STYLE[style];
    this.bones = this.style.joints.map((j) => {
      const b = mesh.skeleton.bones.find((x) => x.name === j[0]);
      b.rotation.order = 'YXZ';
      return b;
    });
    Object.assign(this, { phase: Math.random(), effort: 1, turn: 0, climb: 0 });
  }
  step(dt, effort, turn, climb) {
    const k = 1 - Math.exp(-dt * 1.6), s = this.style;
    this.effort += (effort - this.effort) * k;
    this.turn += (turn - this.turn) * k;
    this.climb += (climb - this.climb) * k;
    this.phase = (this.phase + (dt / s.period) * (0.55 + 0.45 * this.effort)) % 1;
    s.joints.forEach(([, beat, lag, tn = ZERO, cl = ZERO], i) => {
      const a = (this.phase - lag) * 2 * Math.PI, w = (Math.sin(a) + s.sharp * Math.sin(2 * a)) * (0.25 + 0.75 * this.effort);
      const v = (q) => (beat[q] * w + tn[q] * this.turn + cl[q] * this.climb) * RAD;
      this.bones[i].rotation.set(v(0), v(1), v(2));
    });
  }
}
