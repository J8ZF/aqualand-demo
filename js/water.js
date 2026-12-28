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
    this.caustic = new THREE.WebGLRenderTarget(512, 512, tex);
    this.light = new THREE.WebGLRenderTarget(512, 512, tex);
    this.frame = new THREE.WebGLRenderTarget(4, 4, { type: HALF, samples: 4, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
    this.beam = new THREE.WebGLRenderTarget(4, 4, { type: HALF, depthBuffer: false });
    this.view = new THREE.WebGLRenderTarget(4, 4, { type: HALF, depthBuffer: false, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true });
    this.u = { uSun: { value: SUN }, uEye: { value: new THREE.Vector3() }, uTime: { value: 0 }, uTile: { value: TILE }, tWave: { value: this.wave.texture }, tCaustic: { value: this.caustic.texture }, tLight: { value: this.light.texture },
      tColor: { value: this.frame.texture }, tDepth: { value: this.frame.depthTexture }, tBeam: { value: this.beam.texture }, uInv: { value: new THREE.Matrix4() }, uWorld: { value: new THREE.Matrix4() },
      uClip: { value: new THREE.Vector2() }, uPx: { value: new THREE.Vector2() }, tView: { value: this.view.texture }, uFocus: { value: 12 }, uClear: { value: 0 }, uSoft: { value: 1 } };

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
          float a = dot(vUv, w.xy) * 6.2831853 - sqrt(9.81 * k) * uTime * ${CALM} + w.w;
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
        if (dir.y > 0.0) len = min(len, -EYE.y / dir.y);
        len = min(len, 70.0);
        vec2 g = mod(floor(gl_FragCoord.xy), 4.0); float n = (mod(g.x * 5.0 + g.y * 10.0 + floor(g.x * 0.5) * 3.0 + floor(g.y * 0.5) * 7.0, 16.0) + 0.5) / 16.0;
        vec3 sum = vec3(0.0); float prev = 0.0;
        for (int i = 0; i < 18; i++) {
          float f = (float(i) + 1.0) / 18.0, t1 = len * f * f, t = mix(prev, t1, n), dt = t1 - prev; prev = t1;
          vec3 p = EYE + dir * t;
          sum += exp(-EXT * t + DOWN * p.y) * lit(p) * dt;
        }
        sum *= SUNLIGHT * phase(dot(dir, uSun));
        gl_FragColor = vec4(broken(sum) ? vec3(0.0) : sum, len);
      }`);

    // 합성: 물체 색 x 물을 지나온 비율 + 물빛 + 빛줄기. 물체가 없으면 수면이나 먼바다. 알파에는 초점이 흐려지는 크기를 담는다
    this.mixPass = this.pass(this.u, OCEAN + `
      varying vec2 vUv; uniform sampler2D tColor, tDepth, tBeam, tWave; uniform mat4 uInv, uWorld; uniform vec2 uClip, uPx; uniform float uFocus, uSoft;
      vec3 sky(vec3 d){
        vec3 s = vec3(uSun.x * 1.333, 0.0, uSun.z * 1.333); s.y = sqrt(max(0.0, 1.0 - dot(s, s)));
        float c = max(dot(d, s), 0.0);
        return mix(vec3(1.05, 1.08, 1.04), vec3(0.34, 0.54, 0.68), pow(max(d.y, 0.0), 0.45)) * 1.5 + vec3(1.0, 0.95, 0.86) * (pow(c, 6.0) * 1.1 + pow(c, 60.0) * 7.0 + pow(c, 1100.0) * 120.0);
      }
      // 아래에서 본 수면. 물결마다 하늘이 보이는 곳과 물속이 비치는 곳이 갈린다 (전반사)
      vec3 surface(vec3 dir, float t){
        vec2 p = EYE.xz + dir.xz * t; float far = exp(-t * 0.045);
        vec4 w1 = texture2D(tWave, p / uTile), w2 = texture2D(tWave, mat2(0.6, 0.8, -0.8, 0.6) * p / 4.7 + 0.37), w3 = texture2D(tWave, mat2(-0.28, 0.96, -0.96, -0.28) * p / 1.45 + 0.71);
        vec2 g = (w1.rg + mat2(0.6, -0.8, 0.8, 0.6) * w2.rg * 0.50 + mat2(-0.28, -0.96, 0.96, -0.28) * w3.rg * 0.20) * far;
        vec3 N = normalize(vec3(g.x, 1.0, g.y)), R = reflect(dir, -N); R.y = -abs(R.y) - 0.02;
        float ci = max(dot(dir, N), 0.0), k = 1.0 - 1.777 * (1.0 - ci * ci);            // k가 0보다 크면 하늘이 보인다
        vec3 T = normalize(dir * 1.333 + N * (sqrt(max(k, 0.0004)) - 1.333 * ci)); T.y = abs(T.y);
        float open = smoothstep(-0.16 - t * 0.004, 0.42, k);                            // 눈에 안 보이는 잔물결 때문에 경계는 넓게 번진다
        float crest = clamp(w1.b * 1.6 + w2.b * 0.5, -1.0, 1.0) * far;                  // 물마루가 빛을 모아 조금 밝다
        vec3 under = glow(SKYLIGHT + SUNLIGHT * phase(dot(R, uSun)), 0.0, R.y, 90.0);
        return mix(under * (1.0 + 0.22 * crest), sky(T) * (1.0 + 0.30 * crest), open * 0.96);
      }
      vec3 beamAt(float near){ // 거리가 비슷한 칸끼리만 섞어 윤곽이 번지지 않게 한다
        vec4 sum = vec4(0.0);
        for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) { vec4 b = texture2D(tBeam, vUv + uPx * 2.0 * (vec2(i, j) - 1.5)); sum += vec4(b.rgb, 1.0) / (0.03 + abs(b.a - near) / near); }
        return sum.rgb / sum.a;
      }
      void main(){
        vec4 v = uInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0); vec3 r = v.xyz / -v.z; float s = length(r);
        vec3 dir = normalize((uWorld * vec4(r, 0.0)).xyz);
        vec4 px = texture2D(tColor, vUv); float up = dir.y > 0.0004 ? -EYE.y / dir.y : 1e5, z = texture2D(tDepth, vUv).r;
        vec4 res = vec4(0.0);
        if (px.a < 0.996) { // 물 또는 수면
          float len = min(up, 400.0); vec3 c = up < 160.0 ? surface(dir, up) : vec3(0.0);
          c = c * exp(-EXT * len) + glow(SKYLIGHT, -EYE.y, dir.y, len) + beamAt(min(len, 70.0));
          res = vec4(c, min(max(0.0, abs(1.0 / len - 1.0 / uFocus) - 0.42 / uFocus) * 0.0034, 0.006));
        }
        if (px.a > 0.004) { // 생물. 윤곽에서는 뒤의 물과 덮인 만큼만 섞어 계단이 지지 않게 한다
          if (px.a < 0.996) z = min(z, min(min(texture2D(tDepth, vUv + vec2(uPx.x, 0.0)).r, texture2D(tDepth, vUv - vec2(uPx.x, 0.0)).r), min(texture2D(tDepth, vUv + vec2(0.0, uPx.y)).r, texture2D(tDepth, vUv - vec2(0.0, uPx.y)).r)));
          float len = min(uClip.x * uClip.y / (uClip.y - z * (uClip.y - uClip.x)) * s, 400.0);
          vec3 c = px.rgb / px.a * exp(-EXT * len) + glow(SKYLIGHT, -EYE.y, dir.y, len) + beamAt(min(len, 70.0));
          // 가까이서 볼 때도 깊이가 느껴지게, 초점보다 뒤에 있는 것은 물색으로 물러난다
          c = mix(c, glow(SKYLIGHT + SUNLIGHT * phase(dot(dir, uSun)), -EYE.y, dir.y, 60.0), 0.80 * (1.0 - exp(-0.17 * max(0.0, len / uFocus - 1.2))));
          res = mix(res, vec4(c, min(max(0.0, abs(1.0 / len - 1.0 / uFocus) - 0.42 / uFocus) * 0.0034, 0.010)), px.a);
        }
        if (broken(res.rgb)) res = vec4(glow(SKYLIGHT + SUNLIGHT * 0.5, -EYE.y, dir.y, 60.0), 0.0);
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
    this.uScale = { value: 1 };
    this.snowScene = new THREE.Scene().add(this.snow(700, 11, 1.25, rnd), this.snow(260, 2.4, 0.24, rnd)); // 멀리 보이는 것, 가까이서 보이는 잔것
  }

  snow(count, box, size, rnd) {
    const P = new Float32Array(count * 3).map(() => rnd()), A = new Float32Array(count).map(() => rnd());
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(P, 3)).setAttribute('aSize', new THREE.BufferAttribute(A, 1));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: { ...this.u, uScale: this.uScale, uBox: { value: box }, uSize: { value: size } }, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      vertexShader: `attribute float aSize; uniform vec3 uEye, uSun; uniform float uTime, uScale, uTile, uBox, uSize; uniform sampler2D tLight; varying float vA, vZ;
        void main(){
          vec3 b = vec3(uBox), p = position * b + vec3(sin(uTime * 0.11 + aSize * 40.0) * 0.5, -uTime * (0.015 + 0.03 * aSize), cos(uTime * 0.09 + aSize * 70.0) * 0.5) * sqrt(uSize);
          p = mod(p - uEye + b * 0.5, b) - b * 0.5; float d = length(p) / uBox; p += uEye;
          vec4 v = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v; vZ = -v.z;
          float r = (0.0016 + 0.0042 * pow(aSize, 6.0)) * uSize * uScale / max(vZ, 0.02), k = max(r, 1.0);
          float c = min(textureLod(tLight, (p.xz - uSun.xz / uSun.y * p.y) / uTile, 1.0).r, 2.5);
          vA = min(r * r, 1.0) * smoothstep(0.5, 0.27, d) * smoothstep(0.011, 0.055, d) * (0.10 + 0.18 * c) * step(p.y, -0.02) * exp(p.y * 0.03) / (1.0 + max(0.0, r - 6.0) * 0.2);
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
  render(scene, camera, time, { focus, clear, mode }) {
    const r = this.renderer, u = this.u;
    u.uTime.value = time;
    u.uFocus.value = focus;
    u.uClear.value = clear;
    u.uSoft.value = mode === 'follow' ? 1 : mode === 'free' ? 0.6 : 0.2; // 전체를 볼 때는 거의 다 또렷하게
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
