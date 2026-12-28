// 전시장. 건물이 아니라 끝없는 하얀 공간에 하얀 받침과 디오라마가 놓여 있다. 모양은 art/hall.py가 만든 것을 읽는다.
// 바닥, 받침, 바위, 산호, 파도, 생물 모두 바다의 생물과 같은 셀셰이딩으로 그린다. 움직이지 않는 장면이라 카메라가 움직일 때만 다시 그린다.
import * as THREE from 'three';

const TRI = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const { sin, cos, tan, min, max, abs, exp, hypot, PI } = Math, clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// 전시물. at: 가운데, pan: 보는 곳을 옆으로 옮긴 만큼, w h: 화면에 담을 크기의 절반, foot: 받침이 바닥에 닿은 자리(가로 절반, 세로 절반, 반지름, 돌린 각), az el turn: 처음 보는 방향과 돌려 볼 수 있는 범위
const SPOT = {
  whale: { at: [0.75, 1.75, -6.60], pan: 0.50, w: 3.40, h: 1.75, foot: [3.45, 1.08, 0, -0.419], az: -0.12, el: 0.16, turn: [-PI, PI], near: 3.2 },
  dolphin: { at: [-1.95, 1.22, -0.90], w: 2.0, h: 1.35, foot: [0, 0, 1.95, 0], az: 0.22, el: 0.22, turn: [-PI, PI], near: 1.6 },
  sardine: { at: [-3.45, 1.95, -4.70], w: 1.35, h: 2.0, foot: [0, 0, 1.22, 0], az: 0.10, el: 0.10, turn: [-PI, PI], near: 2.3 },
  blue: { at: [2.40, 1.45, 0.25], w: 1.80, h: 1.30, foot: [1.75, 0.58, 0, -0.454], az: -0.42, el: 0.12, turn: [-1.45, 0.75], near: 1.2 },
  yellow: { at: [-1.55, 1.24, 3.60], w: 0.70, h: 0.62, foot: [0, 0, 0.61, 0], az: -0.25, el: 0.20, turn: [-PI, PI], near: 0.75 },
  clown: { at: [1.15, 1.42, 4.70], w: 0.36, h: 0.33, foot: [0.32, 0.32, 0, -0.349], az: 0.18, el: 0.20, turn: [-PI, PI], near: 0.52 },
};
const PART = { whale: 'whale', dolphin: 'dolphin', sardine: 'school', blue: 'niche', yellow: 'tang', clown: 'dome' }; // hall.bin 안의 이름
const AIR = new THREE.Color(0.880, 0.922, 0.962); // 하얀 공간의 색

// ---------- 셰이더 ----------
const PAINT = `
uniform vec3 uEye, uSun, uAir; uniform mat4 uFar, uNear; uniform sampler2DShadow tFar, tNear; uniform vec2 uGrain; uniform float uAlone, uFade; uniform vec4 uStage; // uGrain: 그림자 지도 한 칸의 크기(m), 멀리서 본 것과 고른 전시물
varying vec3 vW, vN, vT, vL;
// 바다의 생물과 같은 식 (creature.js). x: 빛을 받는지, y: 빛과 그늘이 만나는 경계인지
vec2 cel(float s, float at){ float e = clamp(fwidth(s), 0.0, 0.30), d = s - at; return vec2(smoothstep(-0.022 - e, 0.022 + e, d), exp(-pow(abs(d + 0.035) / (0.060 + e * 0.6), 2.0)) * smoothstep(0.30, 0.10, e)); }
vec3 seam(vec3 c, vec3 tint, float k){ const vec3 L = vec3(0.25, 0.60, 0.15); return mix(c, tint / dot(tint, L) * (dot(c, L) * 1.08 + 0.006), k); }
float open(sampler2DShadow m, vec3 q, float wide){ float v = 0.0; for (int i = 0; i < 14; i++) { float a = float(i) * 2.39996, r = sqrt((float(i) + 0.5) / 14.0) * wide; v += texture(m, vec3(q.xy + vec2(cos(a), sin(a)) * r, q.z)); } return v / 14.0; }
// 다른 것이 드리운 그림자. 테두리에도 같은 경계색이 돈다. 전체를 볼 때는 큰 지도, 하나만 볼 때(uAlone)는 그것만 그린 지도를 쓴다
vec2 rim(float v, float k){ return vec2(mix(1.0, smoothstep(0.42, 0.62, v), k), exp(-pow((v - 0.30) / 0.24, 2.0)) * k); }
vec2 cover(vec3 p, vec3 n){
  vec2 a = vec2(1.0, 0.0), b = a;
  if (uAlone > 0.0) { vec3 q = (uNear * vec4(p + n * uGrain.y * 2.5, 1.0)).xyz; vec2 o = abs(q.xy - 0.5); if (max(o.x, o.y) < 0.49) a = rim(open(tNear, q, 3.2 / SIZE), uAlone); }
  if (uAlone < 1.0) { vec3 q = (uFar * vec4(p + n * uGrain.x * 2.5, 1.0)).xyz; vec2 o = abs(q.xy - 0.5); if (max(o.x, o.y) < 0.49) b = rim(open(tFar, q, 2.4 / SIZE), 1.0 - uAlone); }
  return vec2(min(a.x, b.x), max(a.y, b.y));
}
// t: 단색, n: 면의 방향, ao: 구석이 어두워지는 정도와 이웃에서 되비친 색
vec3 paint(vec3 t, vec3 n, vec3 ao){
  float a = dot(t, vec3(0.30, 0.55, 0.15)), warm = smoothstep(0.05, 0.40, t.r - t.b), pale = smoothstep(0.02, 0.22, a), s = dot(n, uSun);
  vec2 k = cel(s, 0.08), c = cover(vW, n); float lit = k.x * c.x, edge = max(k.y * c.x, c.y * k.x);
  vec3 self = pow(max(t, vec3(0.002)), vec3(1.7)) * vec3(1.0, 0.42, 0.55), dim = pow(clamp(ao, 0.0, 1.0), vec3(1.15));
  vec3 shade = mix(vec3(0.430, 0.500, 0.690), vec3(0.560, 0.640, 0.830), n.y * 0.5 + 0.5) * mix(vec3(0.42), vec3(1.0), dim), light = vec3(1.0, 0.995, 0.985) * (0.925 + 0.095 * s) * mix(vec3(0.74), vec3(1.0), dim);
  vec3 o = (t + vec3(0.010, 0.012, 0.018)) * mix(shade, light, lit);
  return seam(o, mix(mix(vec3(0.42, 0.40, 0.92), vec3(0.93, 0.50, 0.62), pale), self, warm), edge * (0.34 + 0.12 * pale));
}`;
const SOLID = `attribute vec3 tint, light; varying vec3 vW, vN, vT, vL;
void main(){ vW = position; vN = normal; vT = tint * tint; vL = light * light; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const FLAT = `attribute vec3 tint; varying vec3 vW, vN, vT, vL; varying vec2 vUv; void main(){ vW = position; vN = normal; vT = tint * tint; vL = vec3(1.0); vUv = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const FACE = 'vec3 N = normalize(vN); if (!gl_FrontFacing) N = -N;';
const SHADE = {
  arch: [FLAT, PAINT + `varying vec2 vUv; uniform sampler2D tMap; void main(){ vec3 l = texture2D(tMap, vUv).rgb; gl_FragColor = vec4(mix(paint(vT, normalize(vN), l * l), uAir, uFade), 1.0); }`],
  // 바닥은 멀어질수록 공간의 색에 녹아 끝이 보이지 않는다. 하나만 볼 때는 사라진 받침들이 남긴 그늘을 지운다
  floor: [FLAT, PAINT + `varying vec2 vUv; uniform sampler2D tMap; uniform vec4 uFoot; void main(){
    vec3 l = texture2D(tMap, vUv).rgb; vec2 p = vW.xz - uStage.xy; float far = length(p), c = cos(uFoot.w), s = sin(uFoot.w);
    float off = length(max(abs(vec2(c * p.x - s * p.y, s * p.x + c * p.y)) - uFoot.xy, 0.0)) - uFoot.z; l = mix(l, vec3(1.0), uAlone * smoothstep(0.12, 0.50, off));
    gl_FragColor = vec4(mix(paint(uAir, vec3(0.0, 1.0, 0.0), l * l), uAir, smoothstep(uStage.z, uStage.w, far)), 1.0); }`],
  nature: [SOLID, PAINT + `void main(){ ${FACE} gl_FragColor = vec4(mix(paint(vT, N, vL), uAir, uFade), 1.0); }`],
  // 파도: 얇은 마루에는 빛이 비쳐 밝다
  water: [SOLID, PAINT + `void main(){ ${FACE} float g = dot(vT, vec3(0.3, 0.5, 0.2)); vec3 c = paint(vT, N, vL); c += vec3(0.02, 0.11, 0.10) * (1.0 - smoothstep(0.16, 0.42, g)) * smoothstep(0.05, 0.16, g); gl_FragColor = vec4(mix(c, uAir, uFade), 1.0); }`],
  figure: [SOLID, PAINT + `void main(){ ${FACE} gl_FragColor = vec4(mix(paint(vT, N, vL), uAir, uFade), 1.0); }`],
  glass: [SOLID, `uniform vec3 uEye; uniform float uFade; varying vec3 vW, vN; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(uEye - vW))), 2.6); gl_FragColor = vec4(vec3(0.62, 0.76, 0.90), 1.0) * (0.03 + 0.42 * f) * (1.0 - uFade); }`],
};
const POST = `varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// ---------- 읽기 (art/hall.py의 Pack을 거꾸로) ----------
async function unpack(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  const buf = await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(), size = new DataView(buf).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, size))), raw = new Uint8Array(buf, 4 + size);
  // 바이트 자리마다 따로 적힌 차이값을 더해 되돌린다
  const read = (at, n, parts, bytes) => {
    const out = new (bytes === 1 ? Uint8Array : bytes === 2 ? Uint16Array : Uint32Array)(n * parts);
    for (let p = 0; p < parts; p++) for (let i = 0, sum = 0; i < n; i++) { let v = 0; for (let b = 0; b < bytes; b++) v |= raw[at + (p * bytes + b) * n + i] << (8 * b); sum += v; out[i * parts + p] = sum; }
    return out;
  };
  for (const g of head.groups) {
    const geo = (g.geometry = new THREE.BufferGeometry()), q = read(g.v, g.n, 3, 2), v = new Float32Array(g.n * 3);
    for (let i = 0; i < v.length; i++) v[i] = g.lo[i % 3] + (q[i] / 65535) * g.size[i % 3];
    geo.setAttribute('position', new THREE.BufferAttribute(v, 3));
    const index = read(g.i, g.t, 1, 4);
    geo.setIndex(new THREE.BufferAttribute(g.n < 65536 ? new Uint16Array(index) : index, 1));
    if (g.normal !== undefined) { const b = read(g.normal, g.n, 3, 1), s = new Int8Array(b.length); for (let i = 0; i < b.length; i++) s[i] = max(-127, b[i] - 128); geo.setAttribute('normal', new THREE.BufferAttribute(s, 3, true)); }
    for (const [k, n] of [['tint', 3], ['light', 3]]) if (g[k] !== undefined) geo.setAttribute(k, new THREE.BufferAttribute(read(g[k], g.n, n, 1), n, true));
    if (g.uv !== undefined) geo.setAttribute('uv', new THREE.BufferAttribute(read(g.uv, g.n, 2, 2), 2, true));
  }
  return head;
}

const SHADOW = 2048; // 그림자 지도의 크기

export class Hall {
  constructor(renderer) {
    this.renderer = renderer;
    this.cam = new THREE.Camera();
    this.scene = new THREE.Scene();
    this.scene.background = AIR;
    this.still = []; this.fade = {}; // 전시물마다 하얗게 사라진 정도
    this.stage = new THREE.Vector4(0, -1.5, 6.5, 11.5);
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 60);
    this.lens = new THREE.OrthographicCamera();
    this.lens.up.set(0, 0, -1);
    this.pose = { x: 0, y: 2.3, z: -3, d: 12, az: 0, el: 0, lift: 0, blur: 0 }; this.goal = { ...this.pose };
    const half = { type: THREE.HalfFloatType };
    this.frame = new THREE.WebGLRenderTarget(4, 4, { ...half, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.view = new THREE.WebGLRenderTarget(4, 4, { ...half, depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
    const v2 = () => ({ value: new THREE.Vector2() });
    this.u = { uEye: { value: this.camera.position }, uSun: { value: new THREE.Vector3(0, 1, 0) }, uAir: { value: AIR }, uFar: { value: new THREE.Matrix4() }, uNear: { value: new THREE.Matrix4() }, tFar: { value: null }, tNear: { value: null }, uGrain: v2(), tMap: { value: null }, uAlone: { value: 0 }, uFoot: { value: new THREE.Vector4() }, uStage: { value: new THREE.Vector4(0, -1.5, 6.5, 11.5) },
      tFrame: { value: this.frame.texture }, tDepth: { value: this.frame.depthTexture }, tView: { value: this.view.texture }, uPx: v2(), uClip: v2(), uFocus: { value: 5 }, uBlur: { value: 0 }, uShow: { value: 0 } };
    this.black = new THREE.ShaderMaterial({ vertexShader: 'void main(){ gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }', fragmentShader: 'void main(){ gl_FragColor = vec4(1.0); }', side: THREE.DoubleSide, colorWrite: false });
    const pass = (fragmentShader) => new THREE.Mesh(TRI, new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: POST, fragmentShader, depthTest: false, depthWrite: false }));
    // 초점에서 벗어난 만큼을 알파에 적어 둔다. 작은 피규어를 가까이서 찍은 것처럼 뒤가 흐려진다
    this.mixPass = pass(`varying vec2 vUv; uniform sampler2D tFrame, tDepth; uniform vec2 uClip; uniform float uFocus, uBlur;
      void main(){ float z = texture2D(tDepth, vUv).r, d = uClip.x * uClip.y / (uClip.y - z * (uClip.y - uClip.x)); gl_FragColor = vec4(min(texture2D(tFrame, vUv).rgb, vec3(8.0)), min(abs(1.0 - uFocus / d) * uBlur, uBlur * 0.8)); }`);
    this.outPass = pass(`varying vec2 vUv; uniform sampler2D tView; uniform vec2 uPx; uniform float uShow; uniform vec3 uAir;
      void main(){
        vec4 m = textureLod(tView, vUv, 0.0); vec3 c = m.rgb; float R = max(m.a, textureLod(tView, vUv, 3.0).a * 0.55);
        if (R > 0.7) {
          vec4 sum = vec4(c, 1.0) * 0.6; float l = max(0.0, log2(R * 0.42));
          for (int i = 0; i < 26; i++) { float a = float(i) * 2.39996, d = sqrt((float(i) + 0.5) / 26.0) * R; vec4 b = textureLod(tView, vUv + vec2(cos(a), sin(a)) * d * uPx, l); sum += vec4(b.rgb, 1.0) * clamp((b.a - d * 0.55) / (R * 0.45) + 0.2, 0.03, 1.0); }
          c = sum.rgb / sum.a;
        }
        c = mix(uAir, min(c, vec3(1.0)), uShow);
        c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(0.41666)) - 0.055, step(0.0031308, c));
        gl_FragColor = vec4(c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0, 1.0);
      }`);
  }

  // 해 쪽에서 본 깊이를 한 번 그려 둔다. 전체용 한 장, 고른 전시물을 또렷하게 보는 한 장
  shadow(i, name, at, r, only) {
    const l = this.lens, u = this.u, c = this.renderer;
    l.left = l.bottom = -r; l.right = l.top = r; l.near = 1; l.far = 60;
    l.position.fromArray(at).addScaledVector(u.uSun.value, 30);
    l.lookAt(...at);
    l.updateProjectionMatrix(); l.updateMatrixWorld(true);
    u['t' + name].value = null;
    for (const m of this.scene.children) m.visible = !this.still.includes(m) && (!only || m.name === only);
    this.scene.overrideMaterial = this.black; this.scene.background = null;
    c.autoClear = true; c.setRenderTarget(this.maps[i]); c.render(this.scene, l);
    this.scene.overrideMaterial = null; this.scene.background = AIR;
    for (const m of this.scene.children) m.visible = true;
    u['u' + name].value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(l.projectionMatrix).multiply(l.matrixWorldInverse);
    u['t' + name].value = this.maps[i].depthTexture;
    u.uGrain.value.setComponent(i, (2 * r) / SHADOW);
  }

  load() {
    return (this.ready ??= Promise.all([unpack('hall/hall.bin'), new THREE.TextureLoader().loadAsync('hall/light.jpg')]).then(([head, map]) => {
      map.colorSpace = THREE.NoColorSpace; map.generateMipmaps = false; map.minFilter = THREE.LinearFilter;
      this.u.tMap.value = map; this.u.uSun.value.fromArray(head.sun);
      const clear = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
      for (const g of head.groups) {
        const [vertexShader, fragmentShader] = SHADE[g.kind];
        const mesh = new THREE.Mesh(g.geometry, new THREE.ShaderMaterial({ uniforms: g.kind === 'floor' ? { ...this.u, uFade: { value: 0 } } : { ...this.u, uFade: (this.fade[g.name] ??= { value: 0 }) }, defines: { SIZE: `${SHADOW}.0` }, vertexShader, fragmentShader, side: g.kind === 'arch' || g.kind === 'floor' ? THREE.FrontSide : THREE.DoubleSide, ...(g.kind === 'glass' ? clear : {}) }));
        mesh.name = g.name;
        mesh.matrixAutoUpdate = false;
        if (g.kind === 'glass') mesh.renderOrder = 2;
        if (g.kind === 'glass' || g.kind === 'floor') this.still.push(mesh); // 그림자를 드리우지 않는다
        this.scene.add(mesh);
      }
      this.maps = ['Far', 'Near'].map(() => { const depthTexture = new THREE.DepthTexture(SHADOW, SHADOW, THREE.UnsignedIntType); depthTexture.compareFunction = THREE.LessEqualCompare; depthTexture.minFilter = depthTexture.magFilter = THREE.LinearFilter; return new THREE.WebGLRenderTarget(SHADOW, SHADOW, { depthTexture }); });
      this.shadow(0, 'Far', [0, 0.8, -1.4], 9.2);
      this.shadow(1, 'Near', SPOT.whale.at, 5);
      this.loaded = this.dirty = true;
      this.see(this.spot, true);
    }).catch((e) => { this.ready = null; throw e; }));
  }

  resize(w, h, ratio) {
    const W = Math.floor(w * ratio), H = Math.floor(h * ratio);
    this.w = w; this.h = h;
    this.camera.aspect = w / h;
    this.frame.setSize(W, H); this.view.setSize(W, H);
    this.u.uPx.value.set(1 / W, 1 / H);
    this.unit = H / 900;
    this.see(this.spot, true);
  }
  // 전시물 앞으로 간다. 이름이 없으면 전시장 전체. foot: 아래 카드가 가리는 높이(px)
  see(spot = null, now = false) {
    this.spot = spot;
    if (!this.w) return;
    const g = this.goal, tall = this.w < this.h, foot = this.foot || 0;
    this.camera.fov = clamp(54 - (this.camera.aspect - 0.6) * 9.5, 36, 55);
    const t = tan((this.camera.fov * PI) / 360), room = (this.h - foot) / this.h; // 카드 위로 남는 화면
    if (!spot) this.stage.set(0, -1.5, 6.5, 11.5);
    if (!spot) Object.assign(g, tall ? { x: 0.05, y: 0.75, z: -1.3, d: 21.5, az: 0.0, el: 0.44, lift: foot / this.h / 2, blur: 0, focus: 9 } : { x: 0.0, y: 1.05, z: -1.6, d: 15.5, az: 0.0, el: 0.30, lift: foot / this.h / 2, blur: 0, focus: 9 });
    else {
      const s = SPOT[spot], d = max(s.w / (t * this.camera.aspect * 0.90), s.h / (t * room * 0.84), s.near * 1.25);
      Object.assign(g, { x: s.at[0] + (s.pan || 0), y: s.at[1], z: s.at[2], d, az: s.az, el: s.el, lift: foot / this.h / 2, blur: s.w > 1.3 ? 3 : 6, focus: d });
      if (this.loaded) this.shadow(1, 'Near', s.at, max(s.w, s.h) * 1.6 + 0.4, PART[spot]);
      const near = max(s.foot[0], s.foot[2]) * 1.25 + 0.7;
      this.stage.set(s.at[0], s.at[2], near, near * 1.75);
      this.u.uFoot.value.fromArray(s.foot);
    }
    this.base = { ...g };
    if (now) { Object.assign(this.pose, g); this.u.uStage.value.copy(this.stage); this.dirty = true; this.melt(9); }
  }
  // 고른 것만 남기고 나머지는 하얀 공간에 녹인다
  melt(k) {
    const go = (u, to) => { const d = to - u.value; if (d) { u.value = abs(d) <= k ? to : u.value + Math.sign(d) * k; this.dirty = true; } }, part = PART[this.spot];
    for (const q in this.fade) go(this.fade[q], part && part !== q ? 1 : 0);
    go(this.u.uAlone, part ? 1 : 0);
    if (this.dirty) for (const m of this.scene.children) m.visible = !(this.fade[m.name]?.value >= 1);
  }
  turn(dx, dy) {
    const k = 3.6 / max(337, min(this.w, this.h)), g = this.goal, s = SPOT[this.spot];
    if (s) { g.az = s.turn[1] >= PI ? g.az - dx * k : clamp(g.az - dx * k, s.turn[0], s.turn[1]); g.el = clamp(g.el + dy * k, -0.22, 0.95); }
    else { g.az = clamp(g.az - dx * k * 0.6, -1.0, 1.0); g.el = clamp(g.el + dy * k * 0.5, 0.10, 1.10); }
  }
  zoom(k) { const g = this.goal, s = SPOT[this.spot]; g.d = clamp(g.d * k, s ? s.near : this.base.d * 0.45, this.base.d * 1.35); }
  // 화면의 한 점이 가리키는 전시물
  pick(x, y) {
    const n = new THREE.Vector3((x / this.w) * 2 - 1, 1 - (y / this.h) * 2, 0.5).unproject(this.camera).sub(this.camera.position).normalize(), c = new THREE.Vector3();
    let best = null, low = 1;
    for (const [k, s] of Object.entries(SPOT)) {
      if (this.spot && k !== this.spot) continue; // 하나만 볼 때 나머지는 보이지 않는다
      c.set(...s.at).sub(this.camera.position);
      const d = c.dot(n);
      if (d < 0.3) continue;
      c.addScaledVector(n, -d);
      const q = hypot(hypot(c.x, c.z) / (s.w + d * 0.02), c.y / (s.h + d * 0.02)) * (1 + d * 0.012);
      if (q < low) { low = q; best = k; }
    }
    return best;
  }

  update(dt) {
    const p = this.pose, g = this.goal, k = 1 - exp(-dt * 4.2), fast = 1 - exp(-dt * 11);
    let far = 0;
    if (abs(g.az - p.az) > PI && SPOT[this.spot]?.turn[1] >= PI) p.az += Math.sign(g.az - p.az) * 2 * PI;
    for (const q in g) { const e = g[q] - p[q]; far = max(far, abs(e)); p[q] += e * (q === 'az' || q === 'el' ? (this.held ? fast : k * 1.3) : k); }
    if (this.loaded && this.u.uShow.value < 1) { this.u.uShow.value = min(1, this.u.uShow.value + dt * 1.6); this.dirty = true; }
    this.melt(dt * 1.9);
    if (far < 4e-4 && !this.dirty) return false;
    this.u.uStage.value.lerp(this.stage, far < 4e-4 ? 1 : k);
    const c = this.camera, h = cos(p.el);
    c.position.set(p.x + sin(p.az) * h * p.d, p.y + sin(p.el) * p.d, p.z + cos(p.az) * h * p.d);
    c.position.y = max(c.position.y, 0.2); // 바닥을 뚫지 않는다
    c.up.set(0, 1, 0);
    c.lookAt(p.x, p.y, p.z);
    c.near = clamp(p.d * 0.03, 0.03, 0.2);
    c.setViewOffset(this.w, this.h, 0, p.lift * this.h, this.w, this.h);
    c.updateMatrixWorld(true);
    this.u.uFocus.value = hypot(c.position.x - p.x, c.position.y - p.y, c.position.z - p.z);
    this.u.uBlur.value = p.blur * this.unit;
    return true;
  }
  render() {
    const r = this.renderer, c = this.camera, u = this.u, draw = (what, target, cam = this.cam) => { r.setRenderTarget(target); r.render(what, cam); };
    r.autoClear = true;
    this.dirty = false;
    u.uClip.value.set(c.near, c.far);
    draw(this.scene, this.frame, c);
    draw(this.mixPass, this.view);
    draw(this.outPass, null);
  }
}
