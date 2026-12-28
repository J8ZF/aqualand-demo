// 바닷물. 물결, 물결이 모은 햇빛(코스틱), 물속 산란, 빛줄기, 아래에서 본 수면을 계산한다.
import * as THREE from 'three';
import { OCEAN, SUN } from './ocean.js';

const CALM = 0.28; // 물결이 흐르는 빠르기. 1이면 실제 바다와 같다
const TILE = 14, WAVES = 30, HALF = THREE.HalfFloatType;
const TRI = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const QUAD = 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class Water {
  constructor(renderer) {
    this.renderer = renderer;
    this.cam = new THREE.Camera();
    const tex = { type: HALF, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, depthBuffer: false, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) };
    this.wave = new THREE.WebGLRenderTarget(256, 256, tex);
    this.ripple = new THREE.WebGLRenderTarget(256, 256, tex);
    this.caustic = new THREE.WebGLRenderTarget(512, 512, tex);
    this.light = new THREE.WebGLRenderTarget(512, 512, tex);
    this.cloud = new THREE.WebGLRenderTarget(512, 512, tex);
    this.frame = new THREE.WebGLRenderTarget(4, 4, { type: HALF, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.beam = new THREE.WebGLRenderTarget(4, 4, { type: HALF, depthBuffer: false });
    this.view = new THREE.WebGLRenderTarget(4, 4, { type: HALF, depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
    this.u = { uSun: { value: SUN }, uEye: { value: new THREE.Vector3() }, uTime: { value: 0 }, uTile: { value: TILE }, tWave: { value: this.wave.texture }, tCaustic: { value: this.caustic.texture }, tLight: { value: this.light.texture },
      tColor: { value: this.frame.texture }, tDepth: { value: this.frame.depthTexture }, tBeam: { value: this.beam.texture }, uInv: { value: new THREE.Matrix4() }, uWorld: { value: new THREE.Matrix4() },
      uClip: { value: new THREE.Vector2() }, uPx: { value: new THREE.Vector2() }, tView: { value: this.view.texture }, uFocus: { value: 12 }, uSoft: { value: 1 },
      uRing: { value: Array.from({ length: 8 }, () => new THREE.Vector4(0, 0, -99, 0)) }, uNow: { value: 0 }, uScale: { value: 1 }, tCloud: { value: this.cloud.texture }, tRipple: { value: this.ripple.texture } };

    // 물결: 파장마다 실제 속도(깊은 물 분산식)로 움직이는 사인파의 합
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646, list = [];
    while (list.length < WAVES) {
      const a = (rnd() - 0.5) * 3.4 + 0.6, n = 1.6 + 11 * rnd() ** 1.5, x = Math.round(Math.cos(a) * n), y = Math.round(Math.sin(a) * n), m = Math.hypot(x, y);
      if (m > 1.3) list.push([x, y, m, rnd() * 6.283]);
    }
    const rms = Math.sqrt(list.reduce((s, w) => s + w[2] ** -0.5 / 2, 0));
    const waves = list.map(([x, y, m, p]) => new THREE.Vector4(x, y, (0.135 * m ** -0.25) / rms, p));
    const draw = (list, calm) => this.pass({ uWave: { value: list }, uTime: this.u.uTime }, `
      varying vec2 vUv; uniform float uTime; uniform vec4 uWave[${WAVES}];
      void main(){
        vec2 g = vec2(0.0); float h = 0.0;
        for (int i = 0; i < ${WAVES}; i++) {
          vec4 w = uWave[i]; float m = length(w.xy), k = 6.2831853 * m / ${TILE.toFixed(1)};
          float a = dot(vUv, w.xy) * 6.2831853 - sqrt(9.81 * k) * uTime * ${calm} + w.w;
          g += w.xy / m * w.z * cos(a); h += w.z / k * sin(a);
        }
        gl_FragColor = vec4(g, h, dot(g, g)); // 알파: 기울기의 제곱. 멀어서 뭉개진 잔물결이 얼마나 거칠었는지 되찾는 데 쓴다
      }`);
    this.wavePass = draw(waves, CALM);
    // 아래에서 올려다볼 때 쓰는 잔물결. 사방으로 퍼지고, 반짝임이 빠르지 않게 더 천천히 흐른다
    const fine = [];
    while (fine.length < WAVES) { const a = rnd() * 6.283, n = 1.6 + 14 * rnd() ** 1.3, x = Math.round(Math.cos(a) * n), y = Math.round(Math.sin(a) * n), m = Math.hypot(x, y); if (m > 1.3) fine.push([x, y, m, rnd() * 6.283]); }
    const power = Math.sqrt(fine.reduce((t, w) => t + w[2] ** -0.4 / 2, 0));
    this.ripplePass = draw(fine.map(([x, y, m, p]) => new THREE.Vector4(x, y, (0.135 * m ** -0.2) / power, p)), CALM * 0.42);

    // 구름과 거품에 쓰는 무늬. 처음에 한 번만 그린다
    this.cloudPass = this.pass({}, `
      varying vec2 vUv;
      float h(vec2 p, float n){ p = mod(p, n); return fract(sin(dot(p, vec2(127.1, 311.7)) + n * 1.7) * 43758.5453); }
      float v(vec2 p, float n){ vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return mix(mix(h(i, n), h(i + vec2(1, 0), n), f.x), mix(h(i + vec2(0, 1), n), h(i + vec2(1, 1), n), f.x), f.y); }
      float fbm(vec2 p, float n){ float s = 0.0, a = 0.5; for (int i = 0; i < 7; i++) { s += a * v(p * n, n); n *= 2.0; a *= 0.53; } return s; }
      void main(){ vec2 w = vec2(fbm(vUv, 4.0), fbm(vUv + 0.37, 4.0)) - 0.5; float a = fbm(vUv + w * 0.16, 4.0), b = 1.0 - abs(fbm(vUv + w * 0.10, 9.0) * 2.0 - 1.0); gl_FragColor = vec4(a, b, 0.0, 1.0); }`);

    // 코스틱: 수면 격자를 꺾인 햇빛대로 옮기고, 좁아진 만큼 밝게 쌓는다
    const N = 200, pos = [], idx = [];
    for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) pos.push((i / N) * 1.24 - 0.12, (j / N) * 1.24 - 0.12, 0);
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const a = i * (N + 1) + j, b = a + N + 1; idx.push(a, b, b + 1, a, b + 1, a + 1); }
    const grid = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    grid.setIndex(idx);
    this.causticPass = new THREE.Mesh(grid, new THREE.ShaderMaterial({ uniforms: { tWave: this.u.tWave }, depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation,
      vertexShader: 'varying vec2 vOld; uniform sampler2D tWave; void main(){ vOld = position.xy; vec2 p = vOld - textureLod(tWave, vOld, 0.0).rg * 0.105; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }',
      fragmentShader: 'varying vec2 vOld; void main(){ vec2 a = dFdx(vOld), b = dFdy(vOld); gl_FragColor = vec4(vec3(min(abs(a.x * b.y - a.y * b.x) * 262144.0, 14.0)), 1.0); }' }));
    this.causticPass.frustumCulled = false;

    // 물속 빛의 무늬. r: 빛줄기(넓고 아주 천천히 바뀐다), g: 몸에 어른거리는 무늬(코스틱을 부드럽게 뭉갠 것)
    const slow = [];
    while (slow.length < 18) { const x = Math.round((rnd() - 0.5) * 15), y = Math.round((rnd() - 0.5) * 15), m = Math.hypot(x, y); if (m > 1.5 && m < 7.6) slow.push(new THREE.Vector4(x, y, (0.05 + 0.10 * rnd()) * (rnd() < 0.5 ? -1 : 1), rnd() * 6.283)); }
    this.lightPass = this.pass({ uWave: { value: slow }, uTime: this.u.uTime, tCaustic: this.u.tCaustic }, `
      varying vec2 vUv; uniform float uTime; uniform vec4 uWave[18]; uniform sampler2D tCaustic;
      void main(){
        float s = 0.0, w = 0.0, g = 0.0, n = 0.0;
        for (int i = 0; i < 18; i++) { float a = 1.0 / sqrt(length(uWave[i].xy)); s += a * cos(dot(vUv, uWave[i].xy) * 6.2831853 + uWave[i].z * uTime + uWave[i].w); w += a * a * 0.5; }
        for (int i = -3; i <= 3; i++) for (int j = -3; j <= 3; j++) { float k = exp(-float(i * i + j * j) * 0.16); g += k * min(textureLod(tCaustic, vUv + vec2(i, j) * 0.0042, 1.0).r, 4.0); n += k; }
        gl_FragColor = vec4(exp(s / sqrt(w) * 0.85 - 0.36), g / n, 0.0, 1.0);
      }`);

    // 빛줄기: 시선을 따라가며 그 자리에 닿는 햇빛을 더한다 (절반 해상도)
    this.beamPass = this.pass(this.u, OCEAN + `
      varying vec2 vUv; uniform sampler2D tDepth, tLight; uniform mat4 uInv, uWorld; uniform vec2 uClip;
      float lit(vec3 p){
        vec2 q = p.xz - uSun.xz / uSun.y * p.y; float d = -p.y, lod = d * 0.08;
        float a = textureLod(tLight, q / uTile, lod).r, b = textureLod(tLight, mat2(0.80, 0.60, -0.60, 0.80) * q / (uTile * 2.7) + 0.3, lod).r;
        return mix(1.0, a * b, 0.85 * exp(-d * 0.016));
      }
      void main(){
        vec4 v = uInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 r = v.xyz / -v.z; float s = length(r);
        vec3 dir = normalize((uWorld * vec4(r, 0.0)).xyz);
        float z = texture2D(tDepth, vUv).r, len = z >= 1.0 ? 70.0 : uClip.x * uClip.y / (uClip.y - z * (uClip.y - uClip.x)) * s;
        if (uEye.y + dir.y * 0.14 > 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, min(len, 70.0)); return; }
        if (dir.y > 0.0) len = min(len, max(-uEye.y, 0.0) / dir.y);
        len = clamp(len, 0.01, 70.0);
        vec2 g = mod(floor(gl_FragCoord.xy), 4.0); float n = (mod(g.x * 5.0 + g.y * 10.0 + floor(g.x * 0.5) * 3.0 + floor(g.y * 0.5) * 7.0, 16.0) + 0.5) / 16.0;
        vec3 sum = vec3(0.0); float prev = 0.0;
        for (int i = 0; i < 18; i++) {
          float f = (float(i) + 1.0) / 18.0, t1 = len * f * f, t = mix(prev, t1, n), dt = t1 - prev; prev = t1;
          vec3 p = uEye + dir * t;
          sum += exp(-EXT * t + DOWN * p.y) * lit(p) * dt;
        }
        sum *= SUNLIGHT * phase(dot(dir, uSun));
        gl_FragColor = vec4(broken(sum) ? vec3(0.0) : sum, len);
      }`);

    // 합성: 물체 색 x 물을 지나온 비율 + 물빛 + 빛줄기. 물체가 없으면 수면이나 먼바다. 알파에는 초점이 흐려지는 크기를 담는다
    this.mixPass = this.pass(this.u, OCEAN + `
      varying vec2 vUv; uniform sampler2D tColor, tDepth, tBeam, tWave, tCloud, tRipple; uniform mat4 uInv, uWorld; uniform vec2 uClip, uPx; uniform vec4 uRing[8]; uniform float uFocus, uSoft, uNow;
      float gOpen;
      vec3 sky(vec3 d, float rough){ // rough: 안 보이는 잔물결이 해를 번지게 하는 정도
        vec3 s = vec3(uSun.x * 1.333, 0.0, uSun.z * 1.333); s.y = sqrt(max(0.0, 1.0 - dot(s, s)));
        float c = max(dot(d, s), 0.0), q = 1.0 + 700.0 * rough * rough;
        vec2 u = d.xz / (d.y + 0.16) * 0.105 + vec2(0.13, 0.41) + uNow * 0.00022; float cloud = smoothstep(0.42, 0.72, textureLod(tCloud, u, 2.0 + log2(1.0 + rough * 30.0)).r); // 물 위에서 보는 것과 같은 구름
        vec3 b = mix(vec3(0.96, 1.02, 1.00), vec3(0.17, 0.36, 0.54), pow(max(d.y, 0.0), 0.60));
        return mix(b, vec3(0.98, 1.00, 0.98), cloud * 0.60) * 1.35 + vec3(1.0, 0.95, 0.86) * (pow(c, 6.0) * 0.7 + pow(c, 60.0) * 4.0 + pow(c, 1100.0 / q) * 120.0 / q);
      }
      // 물보라가 지나간 자리. xy: 퍼져 나가는 물결의 기울기, z: 흰 거품
      vec3 rings(vec2 p, float foot){ // foot: 화소 하나가 덮는 폭(m)
        vec3 o = vec3(0.0); float white = 0.0;
        for (int i = 0; i < 8; i++) {
          vec4 r = uRing[i]; float age = uNow - r.z; if (r.w <= 0.0 || age > 6.0 + r.w * 2.5) continue;
          vec2 d = p - r.xy; float l = length(d) + 1e-3, front = r.w * 0.5 + age * (0.9 + 0.32 * r.w), wide = 0.16 * r.w + 0.10 * age + 0.08; if (l > front + wide * 4.0) continue;
          float q = (l - front) / wide, k = smoothstep(r.w * (1.0 + 0.35 * (1.0 - exp(-age))), r.w * 0.15, l) * exp(-age / (1.2 + r.w * 0.55)) * smoothstep(0.0, 0.25, age);
          o.xy += d / l * sin(q * 3.6) * exp(-q * q * 0.55) * 0.34 * exp(-age * 0.42);
          white = max(white, k);
        }
        if (white > 0.0) o.z = smoothstep(1.02 - white * 0.80, 1.55 - white * 0.80, textureLod(tCloud, p * 0.17 + uNow * 0.004, log2(1.0 + foot * 87.0)).g * 0.55 + textureLod(tCloud, p * 0.61 - uNow * 0.007, log2(1.0 + foot * 312.0)).g * 0.45 + textureLod(tCloud, p * 0.09, 0.0).r * 0.25) * min(0.92, white * 1.5);
        return o;
      }
      // 수면의 기울기(xy)와 물마루(z)
      vec3 waves(vec2 p, float far){
        vec4 w1 = texture2D(tWave, p / uTile), w2 = texture2D(tWave, mat2(0.6, 0.8, -0.8, 0.6) * p / 4.7 + 0.37), w3 = texture2D(tWave, mat2(-0.28, 0.96, -0.96, -0.28) * p / 1.45 + 0.71);
        return vec3((w1.rg + mat2(0.6, -0.8, 0.8, 0.6) * w2.rg * 0.50 + mat2(-0.28, -0.96, 0.96, -0.28) * w3.rg * 0.20) * far, clamp(w1.b * 1.6 + w2.b * 0.5, -1.0, 1.0) * far);
      }
      // 무늬를 되풀이 없이 끝없이 펼친다. 세모 칸마다 무늬의 아무 데나 떼어 와 이웃 칸과 섞는다.
      // 가중치의 제곱합을 1로 맞춰 섞어도 물결의 세기가 줄지 않는다. xy: 기울기, z: 높이, w: 화소보다 잘아서 뭉개진 기울기의 분산
      vec2 gU, gV; // 화소 하나가 수면에서 덮는 폭 (m)
      vec2 dice(vec2 v){ vec3 a = fract(v.xyx * vec3(0.1031, 0.1030, 0.0973)); a += dot(a, a.yzx + 33.33); return fract((a.xx + a.yz) * a.zy); }
      vec4 endless(sampler2D s, vec2 p, mat2 m, float size){
        vec2 u = m * p / size, dx = m * gU / size, dy = m * gV / size, q = mat2(1.0, 0.0, -0.57735, 1.15470) * u * 1.3 + size, b = floor(q); vec3 f = vec3(fract(q), 0.0); f.z = 1.0 - f.x - f.y;
        float up = step(f.z, 0.0); vec3 w = up > 0.5 ? vec3(-f.z, 1.0 - f.y, 1.0 - f.x) : vec3(f.z, f.y, f.x); w /= length(w);
        vec4 x = textureGrad(s, u + dice(b + up), dx, dy), y = textureGrad(s, u + dice(b + vec2(up, 1.0 - up)), dx, dy), z = textureGrad(s, u + dice(b + vec2(1.0 - up, up)), dx, dy);
        return vec4((x.rgb * w.x + y.rgb * w.y + z.rgb * w.z), max(dot(w * w, vec3(x.a - dot(x.rg, x.rg), y.a - dot(y.rg, y.rg), z.a - dot(z.rg, z.rg))), 0.0));
      }
      // 아래에서 본 수면의 기울기(xy). z: 화소보다 잘아서 안 보이는 잔물결의 거칠기. 크기와 방향이 다른 물결을 겹쳐 결이 한쪽으로 쏠리지 않게 한다
      vec3 ripples(vec2 p){
        const mat2 A = mat2(-0.35, 0.94, -0.94, -0.35), B = mat2(-0.91, -0.41, 0.41, -0.91), C = mat2(0.17, -0.98, 0.98, 0.17), D = mat2(0.80, 0.60, -0.60, 0.80);
        vec4 a = endless(tWave, p, mat2(1.0), uTile), b = endless(tRipple, p, A, 7.3), c = endless(tRipple, p, B, 3.1), d = endless(tRipple, p, C, 1.45), l = endless(tWave, p, D, 41.0);
        // 바람이 스치는 데는 출렁이고 비껴간 데는 잔잔하다. 같은 크기의 조각이 고르게 깔리면 되풀이처럼 보인다
        float gust = textureLod(tCloud, p * 0.019 + uNow * 0.0006, 2.0).r * 0.65 + textureLod(tCloud, p.yx * 0.047 - uNow * 0.0009, 2.0).r * 0.35, k = mix(0.48, 1.05, smoothstep(0.38, 0.62, gust));
        vec4 m = vec4(0.50, mix(0.75, 0.75 * k, 0.6), 0.75 * k, 0.42 * k * k);
        return vec3(a.rg * m.x + b.rg * A * m.y + c.rg * B * m.z + d.rg * C * m.w + l.rg * D * 0.45, sqrt(dot(vec4(a.a, b.a, c.a, d.a), m * m) * 0.5));
      }
      // 아래에서 본 수면. 물결 하나하나가 하늘을 비추는 쪽과 물속을 비추는 쪽으로 갈린다 (전반사)
      vec3 surface(vec3 dir, float t){
        vec2 p = uEye.xz + dir.xz * t; vec3 w = ripples(p), r = rings(p, t * 0.0012 / max(dir.y, 0.08)); vec2 g = w.xy + r.xy;
        vec3 N = normalize(vec3(g.x, 1.0, g.y)), R = reflect(dir, -N); R.y = -abs(R.y) - 0.02;
        float ci = max(dot(dir, N), 0.0), k = 1.0 - 1.777 * (1.0 - ci * ci), e = 0.02 + 2.2 * w.z;   // k가 0보다 크면 하늘이 보인다
        vec3 T = normalize(dir * 1.333 + N * (sqrt(max(k, 0.0004)) - 1.333 * ci)); T.y = abs(T.y);
        float open = smoothstep(-e, 0.30 + e, k), deep = clamp(k * 1.5, 0.0, 1.0), lean = dot(g, normalize(uSun.xz)); // deep: 창 안쪽일수록 1
        vec3 under = glow(SKYLIGHT + SUNLIGHT * phase(dot(R, uSun)), 0.0, R.y, 90.0);
        gOpen = open * 0.96 * (1.0 - r.z * 0.8);
        return mix(mix(under * (1.0 + 0.9 * lean), sky(T, w.z) * clamp(mix(0.62, 1.0, deep) * (1.0 + 1.1 * lean), 0.35, 1.5), open * 0.96), vec3(0.42, 0.66, 0.70), r.z * 0.75);
      }
      // 구름이 있는 하늘
      vec3 heaven(vec3 d, float lod){
        vec3 c = airSky(d), s = airSun(); vec2 q = d.xz / (max(d.y, 0.0) + 0.16) * 0.105 + vec2(0.13, 0.41) + uNow * 0.00022, e = s.xz * 0.012;
        float a = textureLod(tCloud, q, lod).r, b = textureLod(tCloud, q + e, lod + 1.0).r, k = smoothstep(0.47, 0.70, a) * smoothstep(0.010, 0.16, d.y);
        vec3 body = mix(vec3(0.46, 0.55, 0.64), vec3(0.98, 0.96, 0.92), clamp(0.62 + (a - b) * 5.0 - (a - 0.60) * 0.9, 0.0, 1.0));
        return mix(c, body, k * 0.82) + vec3(1.0, 0.95, 0.84) * pow(max(dot(d, s), 0.0), 2600.0) * 26.0 * (1.0 - k) * step(lod, 0.5);
      }
      // 위에서 본 수면까지의 거리. 물결의 높이까지 따라간다
      float reach(vec3 dir){
        if (dir.y > -0.0006) return 1e5;
        float t = max(uEye.y, 0.0) / -dir.y, k = smoothstep(0.0, 0.10, -dir.y);
        for (int i = 0; i < 3; i++) { vec2 p = uEye.xz + dir.xz * t; t = max(0.02, (uEye.y - textureLod(tWave, p / uTile, max(0.0, log2(t * 0.022 / max(-dir.y, 0.05)))).b * k * exp(-t * 0.02)) / -dir.y); }
        return t;
      }
      // 위에서 본 바다. 하늘이 비치는 만큼과 물속이 들여다보이는 만큼을 각도로 나눈다. path: 물속 물체까지 물을 지나는 거리
      vec3 top(vec3 dir, float t, vec3 thing, float path){
        vec2 p = uEye.xz + dir.xz * t; float far = exp(-t * 0.010), wide = 1.0 - exp(-t * 0.03);
        vec3 w = waves(p, far), r = rings(p, t * 0.0012 / max(-dir.y, 0.08)), big = texture2D(tWave, mat2(0.88, 0.47, -0.47, 0.88) * p / 67.0 + 0.19).rgb;
        float patchy = 0.62 + 0.76 * texture2D(tCloud, p * 0.0043 + uNow * 0.0004).r;  // 바람이 스치는 곳과 잔잔한 곳. 같은 무늬가 되풀이되어 보이지 않게 한다
        vec2 g = w.xy * patchy * 0.95 + big.xy * 0.55 + r.xy;
        g += (mat2(0.8, -0.6, 0.6, 0.8) * texture2D(tWave, mat2(0.8, 0.6, -0.6, 0.8) * p / 2.3 + 0.53).rg * 0.34 + mat2(-0.6, -0.8, 0.8, -0.6) * texture2D(tWave, mat2(-0.6, 0.8, -0.8, -0.6) * p / 0.71 + 0.11).rg * 0.26) * exp(-t * 0.035) * patchy; // 가까이에서만 보이는 잔물결
        vec3 N = normalize(vec3(-g.x, 1.0, -g.y)), V = -dir; float ci = max(dot(V, N), 0.03), F = 0.02 + 0.98 * pow(1.0 - ci, 5.0) / (1.0 + 0.9 * wide);
        vec3 R = reflect(dir, N); R.y = abs(R.y) + 0.02 + 0.10 * wide; R = normalize(R); vec3 T = refract(dir, N, 0.75), s = airSun();
        vec3 light = SKYLIGHT * 1.15 + SUNLIGHT * phase(dot(T, uSun)), c = glow(light, 0.0, T.y, path) + thing * 0.55 * exp(-(EXT + DOWN * 0.6) * path);
        c += vec3(0.010, 0.060, 0.062) * clamp(w.z * 1.3 + big.z * 0.25 + 0.25, 0.0, 1.2) * (0.4 + 0.6 * pow(max(dot(dir, s) * 0.5 + 0.5, 0.0), 3.0)); // 얇은 물마루로 빛이 비친다
        c = mix(c, heaven(R, 3.4 + wide), F);
        float m = max(dot(R, s), 0.0), e = mix(900.0, 90.0, wide); c += vec3(1.0, 0.94, 0.82) * pow(m, e) * mix(9.0, 1.1, wide) * F * 6.0; // 햇빛 반짝임
        c = mix(c, vec3(0.70, 0.79, 0.83) * (0.82 + 0.25 * N.x), r.z * 0.92);
        return mix(c, airSky(vec3(dir.x, 0.012, dir.z)), 1.0 - exp(-t * 0.0021));
      }
      vec3 beamAt(float near){ // 거리가 비슷한 칸끼리만 섞어 윤곽이 번지지 않게 한다
        vec4 sum = vec4(0.0);
        for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) { vec4 b = texture2D(tBeam, vUv + uPx * 2.0 * (vec2(i, j) - 1.5)); sum += vec4(b.rgb, 1.0) / (0.03 + abs(b.a - near) / near); }
        return sum.rgb / sum.a;
      }
      void main(){
        vec4 v = uInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 r = v.xyz / -v.z; float s = length(r);
        vec3 dir = normalize((uWorld * vec4(r, 0.0)).xyz);
        // 렌즈 바로 앞이 물 위인지 물속인지. 수면에 걸치면 화면이 위아래로 나뉜다
        float line = uEye.y + dir.y * 0.14 + (abs(uEye.y) < 0.3 ? texture2D(tWave, (uEye.xz + dir.xz * 0.5) / 2.2).b * 0.05 : 0.0); bool dry = line > 0.0;
        float up = dry ? reach(dir) : dir.y > 0.0004 ? max(-uEye.y, 0.001) / dir.y : 1e5, near = uClip.x * uClip.y;
        { vec2 q = uEye.xz + dir.xz * min(up, 1e4); gU = dFdx(q); gV = dFdy(q); }
        vec2 uv = vUv; vec4 px = texture2D(tColor, uv); float z = texture2D(tDepth, uv).r;
        if (up < 120.0 && near / (uClip.y - z * (uClip.y - uClip.x)) * s > up) { // 수면 너머에 있는 것은 물결 따라 일렁인다
          vec2 q = vUv + waves(uEye.xz + dir.xz * up, exp(-up * 0.03)).xy * 0.075 / (1.0 + up * 0.10); vec4 b = texture2D(tColor, q); float zb = texture2D(tDepth, q).r;
          if (near / (uClip.y - zb * (uClip.y - uClip.x)) * s > up) { uv = q; px = b; z = zb; }
        }
        vec4 res = vec4(0.0);
        #define BLUR(l, m) min(max(0.0, abs(1.0 / (l) - 1.0 / uFocus) - 0.42 / uFocus) * 0.0034, m)
        if (px.a < 0.996) { // 물, 수면, 하늘
          float len = clamp(up, 0.02, 400.0); vec3 c;
          if (dry) c = up < 9e4 ? top(dir, up, vec3(0.0), 60.0) : heaven(dir, 0.0);
          else { c = up < 160.0 ? surface(dir, up) : vec3(0.0); c = c * exp(-EXT * len) + glow(SKYLIGHT, max(-uEye.y, 0.0), dir.y, len) + beamAt(min(len, 70.0)); }
          res = vec4(c, BLUR(len, 0.006) * (dry ? 0.5 : 1.0));
        }
        if (px.a > 0.004) { // 생물. 윤곽에서는 뒤의 물과 덮인 만큼만 섞어 계단이 지지 않게 한다
          if (px.a < 0.996) z = min(z, min(min(texture2D(tDepth, uv + vec2(uPx.x, 0.0)).r, texture2D(tDepth, uv - vec2(uPx.x, 0.0)).r), min(texture2D(tDepth, uv + vec2(0.0, uPx.y)).r, texture2D(tDepth, uv - vec2(0.0, uPx.y)).r)));
          float len = min(near / (uClip.y - z * (uClip.y - uClip.x)) * s, 400.0); vec3 c = px.rgb / px.a;
          if (dry) c = len < up ? mix(c, airSky(vec3(dir.x, 0.012, dir.z)), 1.0 - exp(-len * 0.0021)) : top(dir, up, c, len - up);
          else {
            float l = min(len, up); if (len > up) { vec3 f = surface(dir, up); c = mix(f, c, max(gOpen * 0.85, 0.42)); }
            c = c * exp(-EXT * l) + glow(SKYLIGHT, max(-uEye.y, 0.0), dir.y, l) + beamAt(min(l, 70.0));
            // 가까이서 볼 때도 깊이가 느껴지게, 초점보다 뒤에 있는 것은 물색으로 물러난다
            if (len < up) c = mix(c, glow(SKYLIGHT + SUNLIGHT * phase(dot(dir, uSun)), max(-uEye.y, 0.0), dir.y, 60.0), 0.80 * (1.0 - exp(-0.17 * max(0.0, len / uFocus - 1.2))));
          }
          res = mix(res, vec4(c, BLUR(len, 0.010)), px.a);
        }
        if (abs(line) < 0.0022) res.rgb *= mix(0.45, 1.0, smoothstep(0.0, 0.0022, abs(line))); // 렌즈에 걸친 물의 얇은 테두리
        if (broken(res.rgb)) res = vec4(glow(SKYLIGHT + SUNLIGHT * 0.5, max(-uEye.y, 0.0), dir.y, 60.0), 0.0);
        res = vec4(min(res.rgb, vec3(12.0)), clamp(res.a * uSoft / uPx.y, 0.0, 64.0));
        gl_FragColor = res;
      }`);

    // 화면에 내보내기: 초점 밖은 흐리게, 밝은 곳은 번지게, 색 정리
    this.outPass = this.pass(this.u, `
      varying vec2 vUv; uniform sampler2D tView; uniform vec2 uPx; uniform float uTime;
      vec3 tone(vec3 c){ // Khronos PBR Neutral
        float x = min(c.r, min(c.g, c.b)), o = x < 0.08 ? x - 6.25 * x * x : 0.04; c -= o;
        float p = max(c.r, max(c.g, c.b)); if (p < 0.76) return c;
        float n = 1.0 - 0.0576 / (p + 0.24 - 0.76); c *= n / p;
        return mix(c, vec3(n), 1.0 - 1.0 / (0.15 * (p - n) + 1.0));
      }
      vec3 soft(float l){ vec2 e = uPx * exp2(l) * 0.75; return (textureLod(tView, vUv + e, l).rgb + textureLod(tView, vUv - e, l).rgb + textureLod(tView, vUv + vec2(e.x, -e.y), l).rgb + textureLod(tView, vUv - vec2(e.x, -e.y), l).rgb) * 0.25; }
      void main(){
        vec4 m = textureLod(tView, vUv, 0.0); vec3 c = m.rgb; float R = m.a;
        if (R > 0.6) {
          vec4 sum = vec4(c, 1.0) * 0.6; float l = max(0.0, log2(R * 0.45));
          for (int i = 0; i < 22; i++) {
            float a = float(i) * 2.39996, d = sqrt((float(i) + 0.5) / 22.0) * R; vec4 b = textureLod(tView, vUv + vec2(cos(a), sin(a)) * d * uPx, l);
            sum += vec4(b.rgb, 1.0) * clamp(b.a / R, 0.02, 1.0);
          }
          c = sum.rgb / sum.a;
        }
        vec3 b = soft(3.0) * 0.30 + soft(4.5) * 0.35 + soft(6.0) * 0.35;
        c += max(b - 0.30, 0.0) * 0.30; c = mix(c, b, 0.06);
        float y = dot(c, vec3(0.25, 0.60, 0.15));
        c = mix(vec3(y), c, 0.90);
        c *= mix(0.80, 1.16, smoothstep(0.02, 0.42, y));                        // 어두운 곳은 깊게, 밝은 곳은 환하게
        c = tone(c * 1.15);
        vec2 q = vUv - 0.5; c *= 1.0 - dot(q, q) * 0.34;
        c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(0.41666)) - 0.055, step(0.0031308, c));
        c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0; // 띠가 지지 않을 만큼만
        gl_FragColor = vec4(c, 1.0);
      }`);

    // 떠다니는 부유물. 카메라 둘레 상자 안에서 돌려 쓴다
    this.snowScene = new THREE.Scene().add(this.snow(700, 11, 1.25, rnd), this.snow(260, 2.4, 0.24, rnd)); // 멀리 보이는 것, 가까이서 보이는 잔것
  }

  snow(count, box, size, rnd) {
    const P = new Float32Array(count * 3).map(() => rnd()), A = new Float32Array(count).map(() => rnd());
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(P, 3)).setAttribute('aSize', new THREE.BufferAttribute(A, 1));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { ...this.u, uBox: { value: box }, uSize: { value: size } }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: `attribute float aSize; uniform vec3 uEye, uSun; uniform float uTime, uScale, uTile, uBox, uSize; uniform sampler2D tLight; varying float vA, vZ;
        void main(){
          vec3 b = vec3(uBox), p = position * b + vec3(sin(uTime * 0.11 + aSize * 40.0) * 0.5, -uTime * (0.015 + 0.03 * aSize), cos(uTime * 0.09 + aSize * 70.0) * 0.5) * sqrt(uSize);
          p = mod(p - uEye + b * 0.5, b) - b * 0.5; float d = length(p) / uBox; p += uEye;
          vec4 v = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v; vZ = -v.z;
          float r = (0.0016 + 0.0042 * pow(aSize, 6.0)) * uSize * uScale / max(vZ, 0.02), k = max(r, 1.0);
          float c = min(textureLod(tLight, (p.xz - uSun.xz / uSun.y * p.y) / uTile, 1.0).r, 2.5);
          vA = min(r * r, 1.0) * smoothstep(0.5, 0.27, d) * smoothstep(0.011, 0.055, d) * (0.10 + 0.18 * c) * step(p.y, -0.02) * step(uEye.y, 0.0) * exp(p.y * 0.03) / (1.0 + max(0.0, r - 6.0) * 0.2);
          gl_PointSize = min(k * 2.0 + 1.0, 60.0);
        }`,
      fragmentShader: `varying float vA, vZ; uniform sampler2D tDepth; uniform vec2 uClip, uPx;
        void main(){
          float z = texture2D(tDepth, gl_FragCoord.xy * uPx).r; if (uClip.x * uClip.y / (uClip.y - z * (uClip.y - uClip.x)) < vZ) discard;
          float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(0.80, 0.96, 0.95) * vA * pow(max(0.0, 1.0 - d), 1.6) * 1.7, 0.0);
        }` }));
    m.frustumCulled = false;
    return m;
  }

  pass(uniforms, fragmentShader) {
    const m = new THREE.Mesh(TRI, new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD, fragmentShader, depthTest: false, depthWrite: false }));
    m.frustumCulled = false;
    return m;
  }
  resize(w, h) {
    this.frame.setSize(w, h);
    this.view.setSize(w, h);
    this.beam.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.u.uPx.value.set(1 / w, 1 / h);
  }
  render(scene, camera, time, { focus, mode }) {
    const r = this.renderer, u = this.u;
    u.uTime.value = time;
    u.uFocus.value = focus;
    u.uSoft.value = mode === 'follow' ? 1 : mode === 'free' ? 0.6 : 0.2; // 전체를 볼 때는 거의 다 또렷하게
    camera.getWorldPosition(u.uEye.value);
    u.uInv.value.copy(camera.projectionMatrixInverse);
    u.uWorld.value.copy(camera.matrixWorld);
    u.uClip.value.set(camera.near, camera.far);
    u.uScale.value = this.frame.height / Math.tan((camera.fov * Math.PI) / 360) / 2;
    const draw = (what, target, cam = this.cam) => { r.setRenderTarget(target); r.render(what, cam); };
    r.setClearColor(0, 0);
    r.autoClear = true;
    if (this.cloudPass) { draw(this.cloudPass, this.cloud); this.cloudPass = null; }
    draw(this.wavePass, this.wave);
    draw(this.ripplePass, this.ripple);
    draw(this.causticPass, this.caustic);
    draw(this.lightPass, this.light);
    draw(scene, this.frame, camera);
    draw(this.beamPass, this.beam);
    r.setRenderTarget(this.view);
    this.view.texture.generateMipmaps = false; // 부유물까지 그린 뒤에 한 번만 만든다
    draw(this.mixPass, this.view);
    r.autoClear = false;
    this.view.texture.generateMipmaps = true;
    draw(this.snowScene, this.view, camera);
    draw(this.outPass, null);
  }
}
