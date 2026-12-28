// 생물 모델 읽기, 생물 재질, 뼈로 헤엄치는 동작.
import * as THREE from 'three';
import { OCEAN } from './ocean.js';

const VERT = `
varying vec3 vCol, vN, vW; varying float vUp, vThin; uniform float uHalf;
#ifdef FISH
attribute vec4 aFin; attribute vec4 iPos; attribute vec3 iRot; attribute vec4 iSwim; // 위치와 길이 / 좌우, 위아래, 기울기 / 박자, 꼬리 힘, 휘는 정도, 가슴지느러미
uniform vec4 uGait; // 물결 수, 머리 흔들림, 꼬리 흔들림, 몸통이 휘는 정도
vec3 turn(vec3 p){
  float c = cos(iRot.y), s = sin(iRot.y); p = vec3(p.x * c + p.y * s, -p.x * s + p.y * c, p.z);
  c = cos(iRot.z); s = sin(iRot.z); p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
  c = cos(iRot.x); s = sin(iRot.x); return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c);
}
#endif
#include <skinning_pars_vertex>
void main(){
  vCol = color; vUp = clamp(position.y / uHalf * 0.5 + 0.5, 0.0, 1.0);
  #include <skinbase_vertex>
  #include <beginnormal_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <skinning_vertex>
  vec3 n = objectNormal; vThin = 0.0;
  #ifdef FISH
    vThin = aFin.w > 0.1 ? smoothstep(0.02, 0.13, length(transformed - aFin.xyz)) : 0.0;
    if (aFin.w > 0.5) { // 노 젓듯 앞뒤로 젓는다
      float a = iSwim.w * 0.85 * sign(position.z), c = cos(a), q = sin(a); vec3 d = position - aFin.xyz;
      transformed = aFin.xyz + vec3(d.x * c + d.z * q, d.y + abs(d.z) * iSwim.w * 0.5, -d.x * q + d.z * c);
      n = normalize(vec3(n.x * c + n.z * q, n.y, -n.x * q + n.z * c)) + vec3(0.0, 0.7, 0.0); // 얇은 지느러미는 위쪽 빛이 비친다
    }
    float s = transformed.x + 0.45, k = s * uGait.x, env = iSwim.y * (uGait.y + uGait.z * s * s), b = max(0.0, s - 0.28);
    transformed.z += sin(iSwim.x - k) * env + iSwim.z * b * b * uGait.w;
    n.x -= (-uGait.x * cos(iSwim.x - k) * env + iSwim.z * b * 2.0 * uGait.w) * n.z;
    vW = turn(transformed) * iPos.w + iPos.xyz; vN = turn(n);
  #else
    vW = (modelMatrix * vec4(transformed, 1.0)).xyz; vN = mat3(modelMatrix) * n;
  #endif
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;

const FRAG = OCEAN + `
varying vec3 vCol, vN, vW; varying float vUp, vThin; uniform sampler2D tCaustic; uniform float uFine, uSilver, uClear;
// 색은 하나, 빛의 밝기에 따라 보라 -> 파랑 -> 청록이 얹힌다
vec3 wheel(float l){
  vec3 c = mix(vec3(0.105, 0.075, 0.260), vec3(0.115, 0.205, 0.500), smoothstep(0.02, 0.34, l));
  c = mix(c, vec3(0.250, 0.580, 0.800), smoothstep(0.28, 0.60, l));
  return mix(c, vec3(0.820, 1.300, 1.240), smoothstep(0.56, 0.96, l));
}
// 그 방향의 물이 몸에 비치는 빛. 위쪽은 하늘이 보이는 밝은 창이다
vec3 around(vec3 d, float depth){
  vec3 c = glow(SKYLIGHT + SUNLIGHT * phase(dot(d, uSun)), depth, min(d.y, 0.55), 70.0);
  return c + vec3(0.62, 0.92, 1.0) * exp(-(EXT * 0.6 + DOWN * 0.4) * depth) * (smoothstep(0.60, 0.86, d.y) * 0.8 + pow(max(dot(d, uSun), 0.0), 40.0) * 2.6);
}
void main(){
  vec3 N = normalize(vN), V = normalize(uEye - vW); if (!gl_FrontFacing) N = -N;
  float near = distance(uEye, vW) / max(uClear, 1e-3);                     // 따라가는 대상 앞을 가리는 것은 비켜 준다
  if (near < 1.0) { vec2 g = mod(floor(gl_FragCoord.xy), 4.0); if ((near - 0.55) / 0.45 < (mod(g.x * 5.0 + g.y * 10.0 + floor(g.x * 0.5) * 3.0 + floor(g.y * 0.5) * 7.0, 16.0) + 0.5) / 16.0) discard; }
  float depth = max(-vW.y, 0.0), nv = max(dot(N, V), 0.0), sun = smoothstep(-0.20, 0.95, dot(N, uSun));
  vec2 q = vW.xz - uSun.xz / uSun.y * vW.y;
  float shaft = min(textureLod(tCaustic, q / uTile, 3.2).r, 2.2);          // 지금 빛줄기 안에 있는지
  float net = texture2D(tCaustic, q / uTile * uFine).r * 0.7 + texture2D(tCaustic, q.yx / uTile * uFine * 0.43 + 0.2).r * 0.3; // 등에 어른거리는 무늬
  float l = (N.y * 0.5 + 0.5) * 0.60 + sun * 0.34 + 0.08;
  l = l * mix(0.62, 1.0, smoothstep(0.0, 0.85, vUp)) * (0.80 + 0.24 * shaft);
  l = clamp(l * mix(1.12, 0.70, smoothstep(1.0, 18.0, depth)), 0.0, 1.0);  // 깊을수록 색이 보라 쪽으로 내려간다
  l = mix(l, min(1.0, l + 0.10 + 0.08 * shaft), vThin);                    // 얇은 지느러미는 끝으로 갈수록 빛이 비쳐 밝다
  vec3 w = wheel(l); float g = dot(w, vec3(0.25, 0.60, 0.15)), a = dot(vCol, vec3(0.30, 0.55, 0.15));
  float warm = smoothstep(0.05, 0.40, vCol.r - vCol.b);                    // 따뜻한 색은 물빛에 덜 먹혀야 탁해지지 않는다
  vec3 c = vCol * mix(vec3(g), w, mix(0.76, 0.52, warm)) * (1.0 + 0.38 * warm) + w * (a * 0.20 + 0.050) * (1.0 - 0.6 * warm);          // 단색에 물빛을 곱하고 덧입힌다. 검정도 물빛에 뜬다
  c = mix(c, w * (a * 1.05 + 0.06), 0.17);                                 // 물속에서는 어떤 색도 물빛 쪽으로 조금 가라앉는다
  c += (vCol * 0.55 + 0.03) * vec3(0.62, 1.0, 0.96) * max(net - 0.75, -0.35) * sun * smoothstep(0.25, 0.75, vUp) * 1.8 * exp(-depth * 0.045);
  vec3 R = reflect(-V, N), env = around(R, depth);
  c = mix(c, env * (0.55 + 0.9 * a), uSilver * smoothstep(0.10, 0.45, a) * (0.35 + 0.65 * smoothstep(0.75, 0.2, abs(N.y))));
  c += uSilver * vec3(0.70, 1.0, 1.0) * pow(max(dot(R, uSun), 0.0), 5.0) * shaft * 0.85; // 은빛 몸이 해를 받아 번쩍인다
  c += env * (0.025 + 0.34 * pow(1.0 - nv, 4.0));                          // 젖은 표면의 반사
  c = mix(c, around(-V, depth) * 0.9, 0.62 * pow(1.0 - nv, 2.6));          // 가장자리는 뒤쪽 물에 녹아든다
  gl_FragColor = vec4(c, 1.0);
}`;

// shape: half(몸 높이의 절반), fine(어른거리는 무늬의 촘촘함), silver(은빛), gait(작은 물고기의 헤엄 모양)
export function skinMaterial(uniforms, { half = 0.2, fine = 1, silver = 0, gait } = {}) {
  const u = { ...uniforms, uHalf: { value: half }, uFine: { value: fine }, uSilver: { value: silver } };
  if (gait) u.uGait = { value: new THREE.Vector4(...gait) };
  return new THREE.ShaderMaterial({ uniforms: u, defines: gait ? { FISH: 1 } : {}, vertexShader: VERT, fragmentShader: FRAG, vertexColors: true, side: THREE.DoubleSide });
}

// ---------- 모델 ----------
// 몸에서 떨어진 채 옆으로 벌어진 조각이 가슴지느러미다. 뿌리 위치를 적어 두면 셰이더가 거기서 젓는다
function paddles(d) {
  const n = d.v.length / 3, up = Array.from({ length: n }, (_, i) => i), at = new Map(), root = new Float32Array(n * 4);
  const top = (i) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < n; i++) { const k = d.v.slice(i * 3, i * 3 + 3).join(); if (at.has(k)) up[top(i)] = top(at.get(k)); else at.set(k, i); }
  for (let k = 0; k < d.t.length; k += 6) { up[top(d.t[k])] = top(d.t[k + 1]); up[top(d.t[k + 1])] = top(d.t[k + 2]); }
  const parts = new Map();
  for (let i = 0; i < n; i++) { const t = top(i); if (!parts.has(t)) parts.set(t, []); parts.get(t).push(i); }
  const most = Math.max(...[...parts.values()].map((p) => p.length));
  for (const p of parts.values()) {
    const z = p.map((i) => Math.abs(d.v[i * 3 + 2])), wide = Math.max(...z);
    if (p.length < 6 || p.length === most) continue;  // 눈과 몸통
    if (p.length > 12 || wide < 1300) {               // 등, 꼬리, 배 지느러미: 몸 가운데 선에서 멀수록 얇다
      for (const i of p) root.set([d.v[i * 3] / 1e4 - 0.45 - Math.max(0, d.v[i * 3] - 8300) / 1e4, Math.max(-0.12, Math.min(0.12, d.v[i * 3 + 1] / 1e4)) * (d.v[i * 3] > 8000 ? 0 : 1), d.v[i * 3 + 2] / 1e4, 0.3], i * 4);
      continue;
    }
    const near = p.slice().sort((a, b) => Math.abs(d.v[a * 3 + 2]) - Math.abs(d.v[b * 3 + 2])).slice(0, 2), r = [0, 1, 2].map((q) => (d.v[near[0] * 3 + q] + d.v[near[1] * 3 + q]) / 2e4);
    for (const i of p) root.set([r[0] - 0.45, r[1], r[2], 1], i * 4);
  }
  return root;
}

function geometryOf(d) {
  const pad = d.b ? null : paddles(d), fin = [];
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
      if (pad) fin.push(...pad.subarray(v * 4, v * 4 + 4));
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
  if (pad) g.setAttribute('aFin', new THREE.Float32BufferAttribute(fin, 4));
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
    const s = this.style, k = 1 - Math.exp((-dt * 1.7) / s.period);
    this.effort += (effort - this.effort) * k;
    this.turn += (turn - this.turn) * k;
    this.climb += (climb - this.climb) * k;
    this.phase = (this.phase + (dt / s.period) * (0.45 + 0.55 * this.effort) * (this.rate ?? 1)) % 1;
    s.joints.forEach(([, beat, lag, tn = ZERO, cl = ZERO], i) => {
      const a = (this.phase - lag) * 2 * Math.PI, w = (Math.sin(a) + s.sharp * Math.sin(2 * a)) * (0.05 + 0.95 * this.effort); // 힘을 빼면 미끄러지듯 나아간다
      const v = (q) => (beat[q] * w + tn[q] * this.turn + cl[q] * this.climb) * RAD;
      this.bones[i].rotation.set(v(0), v(1), v(2));
    });
  }
}
