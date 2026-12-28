// 바닷물. 물결, 물결이 모은 햇빛(코스틱), 물속 산란, 빛줄기, 아래에서 본 수면을 계산한다.
import * as THREE from 'three';

export const SUN = new THREE.Vector3(-0.36, 0.84, 0.40).normalize(); // 물속에서 해가 있는 쪽
const TILE = 14, WAVES = 30, HALF = THREE.HalfFloatType;
const TRI = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
const QUAD = 'varying vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }';

// 물의 성질 (1m마다 줄어드는 비율). 붉은빛이 가장 먼저 사라진다
const OCEAN = `
uniform vec3 uSun, uEye; uniform float uTime, uTile;
const vec3 EXT = vec3(0.105, 0.043, 0.035);   // 시선 방향으로 흐려지는 정도
const vec3 DOWN = vec3(0.150, 0.066, 0.044);  // 깊어지며 어두워지는 정도
const vec3 SKYLIGHT = vec3(0.0011, 0.0056, 0.0102), SUNLIGHT = vec3(0.0031, 0.0101, 0.0146);
float hg(float c, float g){ return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
float phase(float c){ return 0.42 + 0.30 * hg(c, 0.55) + 0.050 * hg(c, 0.86); }
// 눈에서 dir 쪽으로 len 만큼 가는 동안 물이 눈으로 보내는 빛
vec3 glow(vec3 light, float depth, float dy, float len){
  vec3 k = EXT - DOWN * dy;
  return light * exp(-DOWN * depth) * (1.0 - exp(-k * len)) / k;
}`;

export class Water {
  constructor(renderer) {
    this.renderer = renderer;
    this.cam = new THREE.Camera();
    const tex = { type: HALF, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, depthBuffer: false, anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) };
    this.wave = new THREE.WebGLRenderTarget(256, 256, tex);
    this.caustic = new THREE.WebGLRenderTarget(512, 512, tex);
    this.frame = new THREE.WebGLRenderTarget(4, 4, { type: HALF, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.beam = new THREE.WebGLRenderTarget(4, 4, { type: HALF, depthBuffer: false });
    this.u = { uSun: { value: SUN }, uEye: { value: new THREE.Vector3() }, uTime: { value: 0 }, uTile: { value: TILE }, tWave: { value: this.wave.texture }, tCaustic: { value: this.caustic.texture },
      tColor: { value: this.frame.texture }, tDepth: { value: this.frame.depthTexture }, tBeam: { value: this.beam.texture }, uInv: { value: new THREE.Matrix4() }, uWorld: { value: new THREE.Matrix4() },
      uClip: { value: new THREE.Vector2() }, uPx: { value: new THREE.Vector2() } };

    // 물결: 파장마다 실제 속도(깊은 물 분산식)로 움직이는 사인파의 합
    let seed = 11;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646, list = [];
    while (list.length < WAVES) {
      const a = (rnd() - 0.5) * 3.4 + 0.6, n = 1.6 + 11 * rnd() ** 1.5, x = Math.round(Math.cos(a) * n), y = Math.round(Math.sin(a) * n), m = Math.hypot(x, y);
      if (m > 1.3) list.push([x, y, m, rnd() * 6.283]);
    }
    const rms = Math.sqrt(list.reduce((s, w) => s + w[2] ** -0.5 / 2, 0));
    const waves = list.map(([x, y, m, p]) => new THREE.Vector4(x, y, (0.135 * m ** -0.25) / rms, p));
    this.wavePass = this.pass({ uWave: { value: waves }, uTime: this.u.uTime }, `
      varying vec2 vUv; uniform float uTime; uniform vec4 uWave[${WAVES}];
      void main(){
        vec2 g = vec2(0.0); float h = 0.0;
        for (int i = 0; i < ${WAVES}; i++) {
          vec4 w = uWave[i]; float m = length(w.xy), k = 6.2831853 * m / ${TILE.toFixed(1)};
          float a = dot(vUv, w.xy) * 6.2831853 - sqrt(9.81 * k) * uTime + w.w;
          g += w.xy / m * w.z * cos(a); h += w.z / k * sin(a);
        }
        gl_FragColor = vec4(g, h, 1.0);
      }`);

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

    // 빛줄기: 시선을 따라가며 그 자리에 닿는 햇빛을 더한다 (절반 해상도)
    this.beamPass = this.pass(this.u, OCEAN + `
      varying vec2 vUv; uniform sampler2D tDepth, tCaustic, tWave; uniform mat4 uInv, uWorld; uniform vec2 uClip;
      float lit(vec3 p){
        vec2 q = p.xz - uSun.xz / uSun.y * p.y; float d = -p.y, lod = 1.6 + d * 0.05;
        float a = textureLod(tCaustic, q / uTile, lod).r, b = textureLod(tCaustic, mat2(0.80, 0.60, -0.60, 0.80) * q / (uTile * 2.3) + 0.3, lod).r;
        float big = textureLod(tWave, q / 61.0, 3.0).b * 1.4;
        float c = a * 0.55 + b * 0.45;
        return mix(1.0, c * c * (1.0 + clamp(big, -0.6, 0.6)), exp(-d * 0.018));
      }
      void main(){
        vec4 v = uInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 r = v.xyz / -v.z; float s = length(r);
        vec3 dir = normalize((uWorld * vec4(r, 0.0)).xyz);
        float z = texture2D(tDepth, vUv).r, len = z >= 1.0 ? 70.0 : uClip.x * uClip.y / (uClip.y - z * (uClip.y - uClip.x)) * s;
        if (dir.y > 0.0) len = min(len, -uEye.y / dir.y);
        len = min(len, 70.0);
        vec2 g = mod(floor(gl_FragCoord.xy), 4.0); float n = (mod(g.x * 5.0 + g.y * 10.0 + floor(g.x * 0.5) * 3.0 + floor(g.y * 0.5) * 7.0, 16.0) + 0.5) / 16.0;
        vec3 sum = vec3(0.0); float prev = 0.0;
        for (int i = 0; i < 18; i++) {
          float f = (float(i) + 1.0) / 18.0, t1 = len * f * f, t = mix(prev, t1, n), dt = t1 - prev; prev = t1;
          vec3 p = uEye + dir * t;
          sum += exp(-EXT * t + DOWN * p.y) * lit(p) * dt;
        }
        gl_FragColor = vec4(sum * SUNLIGHT * phase(dot(dir, uSun)), len);
      }`);

    // 마지막 합성: 물체 색 x 물을 지나온 비율 + 물빛 + 빛줄기. 물체가 없으면 수면이나 먼바다
    this.finalPass = this.pass(this.u, OCEAN + `
      varying vec2 vUv; uniform sampler2D tColor, tDepth, tBeam, tWave; uniform mat4 uInv, uWorld; uniform vec2 uClip, uPx;
      vec3 sky(vec3 d){
        vec3 s = vec3(uSun.x * 1.333, 0.0, uSun.z * 1.333); s.y = sqrt(max(0.0, 1.0 - dot(s, s)));
        float c = max(dot(d, s), 0.0);
        return mix(vec3(0.95, 1.05, 1.10), vec3(0.22, 0.42, 0.72), pow(max(d.y, 0.0), 0.45)) * 1.5 + vec3(1.0, 0.95, 0.86) * (pow(c, 6.0) * 1.1 + pow(c, 60.0) * 7.0 + pow(c, 1100.0) * 120.0);
      }
      // 아래에서 본 수면. 물결마다 하늘이 보이는 곳과 물속이 비치는 곳이 갈린다 (전반사)
      vec3 surface(vec3 dir, float t){
        vec2 p = uEye.xz + dir.xz * t; float far = exp(-t * 0.022);
        vec4 w1 = texture2D(tWave, p / uTile), w2 = texture2D(tWave, mat2(0.6, 0.8, -0.8, 0.6) * p / 4.7 + 0.37), w3 = texture2D(tWave, mat2(-0.28, 0.96, -0.96, -0.28) * p / 1.45 + 0.71);
        vec2 g = (w1.rg + mat2(0.6, -0.8, 0.8, 0.6) * w2.rg * 0.50 + mat2(-0.28, -0.96, 0.96, -0.28) * w3.rg * 0.20) * far;
        vec3 sum = vec3(0.0);
        for (int i = 0; i < 4; i++) { // 잔물결만큼 조금씩 다른 면을 섞어 경계를 부드럽게 한다
          vec2 q = g + vec2(i == 0 ? 0.05 : i == 1 ? -0.05 : 0.0, i == 2 ? 0.05 : i == 3 ? -0.05 : 0.0) * (0.5 + t * 0.03);
          vec3 N = normalize(vec3(q.x, 1.0, q.y)), T = refract(dir, -N, 1.333), R = reflect(dir, -N);
          R.y = -abs(R.y) - 0.02;
          vec3 under = glow(SKYLIGHT + SUNLIGHT * phase(dot(R, uSun)), 0.0, R.y, 90.0);
          float ci = max(dot(dir, N), 0.001), ct = max(dot(T, N), 0.0), a = (1.333 * ci - ct) / (1.333 * ci + ct), b = (ci - 1.333 * ct) / (ci + 1.333 * ct);
          float f = dot(T, T) < 0.5 ? 1.0 : clamp((a * a + b * b) * 0.5, 0.0, 1.0);
          sum += f > 0.999 ? under : mix(sky(T), under, f);
        }
        return sum * 0.25;
      }
      vec3 tone(vec3 c){ // Khronos PBR Neutral
        float x = min(c.r, min(c.g, c.b)), o = x < 0.08 ? x - 6.25 * x * x : 0.04; c -= o;
        float p = max(c.r, max(c.g, c.b)); if (p < 0.76) return c;
        float n = 1.0 - 0.0576 / (p + 0.24 - 0.76); c *= n / p;
        return mix(c, vec3(n), 1.0 - 1.0 / (0.15 * (p - n) + 1.0));
      }
      void main(){
        vec4 v = uInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 r = v.xyz / -v.z; float s = length(r);
        vec3 dir = normalize((uWorld * vec4(r, 0.0)).xyz);
        float z = texture2D(tDepth, vUv).r, len = 400.0, up = dir.y > 0.0004 ? -uEye.y / dir.y : 1e5; vec4 px = texture2D(tColor, vUv); vec3 c = px.rgb;
        if (z < 1.0) len = min(uClip.x * uClip.y / (uClip.y - z * (uClip.y - uClip.x)) * s, 400.0);
        vec3 back = vec3(0.0);
        if (up < 160.0 && (z >= 1.0 || px.a < 0.999)) back = surface(dir, up);
        if (z >= 1.0) { len = min(up, 400.0); c = back; }
        vec4 beam = vec4(0.0); float near = min(len, 70.0); // 거리가 비슷한 칸끼리만 섞어 윤곽이 번지지 않게 한다
        for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) { vec4 b = texture2D(tBeam, vUv + uPx * 2.0 * (vec2(i, j) - 1.5)); beam += vec4(b.rgb, 1.0) / (0.03 + abs(b.a - near) / near); }
        c = c * exp(-EXT * len) + glow(SKYLIGHT, -uEye.y, dir.y, len) + beam.rgb / beam.a;
        c = tone(c * 1.12);
        vec2 q = vUv - 0.5; c *= 1.0 - dot(q, q) * 0.28;
        c = mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(0.41666)) - 0.055, step(0.0031308, c));
        c += (fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 150.0;
        gl_FragColor = vec4(c, 1.0);
      }`);

    // 떠다니는 부유물. 카메라 둘레 상자 안에서 돌려 쓴다
    const M = 1500, P = new Float32Array(M * 3), A = new Float32Array(M);
    for (let i = 0; i < M; i++) { P[i * 3] = rnd(); P[i * 3 + 1] = rnd(); P[i * 3 + 2] = rnd(); A[i] = rnd(); }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(P, 3)).setAttribute('aSize', new THREE.BufferAttribute(A, 1));
    this.uScale = { value: 1 };
    this.snow = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { ...this.u, uScale: this.uScale }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      vertexShader: `attribute float aSize; uniform vec3 uEye, uSun; uniform float uTime, uScale, uTile; uniform sampler2D tCaustic; varying float vA, vZ;
        void main(){
          vec3 b = vec3(11.0), p = position * b + vec3(sin(uTime * 0.11 + aSize * 40.0) * 0.5, -uTime * (0.015 + 0.03 * aSize), cos(uTime * 0.09 + aSize * 70.0) * 0.5);
          p = mod(p - uEye + b * 0.5, b) - b * 0.5; float d = length(p); p += uEye;
          vec4 v = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v; vZ = -v.z;
          float r = (0.0016 + 0.0042 * pow(aSize, 6.0)) * uScale / max(vZ, 0.05), k = max(r, 1.0);
          float c = textureLod(tCaustic, (p.xz - uSun.xz / uSun.y * p.y) / uTile, 2.0).r;
          vA = min(r * r, 1.0) * smoothstep(5.5, 3.0, d) * smoothstep(0.12, 0.6, d) * (0.10 + 0.16 * c) * step(p.y, -0.02) * exp(p.y * 0.03) / (1.0 + max(0.0, r - 6.0) * 0.2);
          gl_PointSize = k * 2.0 + 1.0;
        }`,
      fragmentShader: `varying float vA, vZ; uniform sampler2D tDepth; uniform vec2 uClip, uPx;
        void main(){
          float z = texture2D(tDepth, gl_FragCoord.xy * uPx).r; if (uClip.x * uClip.y / (uClip.y - z * (uClip.y - uClip.x)) < vZ) discard;
          float d = length(gl_PointCoord - 0.5) * 2.0; gl_FragColor = vec4(vec3(0.72, 0.93, 1.0) * vA * smoothstep(1.0, 0.25, d), 1.0);
        }` }));
    this.snow.frustumCulled = false;
    this.snowScene = new THREE.Scene().add(this.snow);
  }

  pass(uniforms, fragmentShader) {
    const m = new THREE.Mesh(TRI, new THREE.ShaderMaterial({ uniforms, vertexShader: QUAD, fragmentShader, depthTest: false, depthWrite: false }));
    m.frustumCulled = false;
    return m;
  }
  resize(w, h) {
    this.frame.setSize(w, h);
    this.beam.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.u.uPx.value.set(1 / w, 1 / h);
  }
  render(scene, camera, time) {
    const r = this.renderer, u = this.u;
    u.uTime.value = time;
    camera.getWorldPosition(u.uEye.value);
    u.uInv.value.copy(camera.projectionMatrixInverse);
    u.uWorld.value.copy(camera.matrixWorld);
    u.uClip.value.set(camera.near, camera.far);
    this.uScale.value = this.frame.height / Math.tan((camera.fov * Math.PI) / 360) / 2;
    const draw = (what, target, cam = this.cam) => { r.setRenderTarget(target); r.render(what, cam); };
    r.setClearColor(0, 0);
    r.autoClear = true;
    draw(this.wavePass, this.wave);
    draw(this.causticPass, this.caustic);
    draw(scene, this.frame, camera);
    draw(this.beamPass, this.beam);
    draw(this.finalPass, null);
    r.autoClear = false;
    draw(this.snowScene, null, camera);
  }
}
