// 물보라. 물방울, 물안개, 물속 거품을 한 번에 그린다. 뿌린 뒤의 움직임은 셰이더가 계산한다 (중력, 공기 저항, 거품의 떠오름)
import * as THREE from 'three';
import { OCEAN } from './ocean.js';

const MAX = 6000, { random, cos, sin, PI, sqrt } = Math, r2 = () => random() - random();

export class Splash {
  constructor(u) {
    this.u = u; this.i = 0; this.ring = 0; this.time = 0;
    const g = new THREE.BufferGeometry(), at = (n, v) => new THREE.BufferAttribute(new Float32Array(MAX * n).fill(v), n).setUsage(THREE.DynamicDrawUsage);
    this.from = at(4, -99); this.vel = at(4, 0); this.look = at(2, 0);
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3));
    g.setAttribute('aFrom', this.from); g.setAttribute('aVel', this.vel); g.setAttribute('aLook', this.look);
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: OCEAN + `attribute vec4 aFrom, aVel; attribute vec2 aLook; uniform float uNow, uScale; varying float vA, vZ, vSoft, vWho; varying vec3 vC, vDir;
        void main(){
          vWho = fract(aFrom.x * 3.17 + aFrom.w * 1.93 + aVel.x * 5.71);
          float age = uNow - aFrom.w, life = aVel.w, k = aLook.y < 0.5 ? 0.30 : aLook.y < 1.5 ? 1.5 : 2.2; // 0 물방울, 1 물안개, 2 거품
          vec3 end = vec3(0.0, aLook.y < 0.5 ? -9.81 / k : aLook.y < 1.5 ? -1.1 : 0.55 + aLook.x * 6.0, 0.0);
          vec3 p = aFrom.xyz + (aVel.xyz - end) * (1.0 - exp(-k * age)) / k + end * age;
          vec4 v = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * v; vZ = -v.z; vSoft = aLook.y;
          float f = clamp(age / life, 0.0, 1.0), grow = aLook.y < 0.5 ? 1.0 : aLook.y < 1.5 ? 1.0 + 1.9 * sqrt(f) : 1.0 + 0.5 * f, r = aLook.x * grow * uScale / max(vZ, 0.05);
          bool under = aLook.y > 1.5; float d = distance(p, uEye);
          vA = (aLook.y < 0.5 ? 0.85 : aLook.y < 1.5 ? 0.36 : 0.42) * smoothstep(0.0, 0.06, f) * (1.0 - smoothstep(0.45, 1.0, f)) * min(r * r * 1.4, 1.0) * smoothstep(0.1, 0.5, vZ);
          if (under) { vA *= smoothstep(0.0, 0.15, -p.y) * (uEye.y > 0.0 ? 0.35 * exp(p.y * 0.5) : 1.0); vC = vec3(0.62, 0.86, 0.90) * exp(DOWN * p.y) * exp(-EXT * d) * 0.95 + glow(SKYLIGHT + SUNLIGHT * 0.6, max(-uEye.y, 0.0), 0.0, d); }
          else { vA *= smoothstep(-0.10, 0.04, p.y) * (uEye.y < 0.0 ? 0.22 : 1.0); float t = fract(aFrom.x * 7.31 + aVel.y * 3.7); vC = aLook.y > 0.5 ? mix(vec3(0.40, 0.52, 0.61), vec3(0.86, 0.89, 0.90), t * t) : mix(vec3(0.55, 0.67, 0.75), vec3(1.0), t) * 0.92; }
          if (age < 0.0 || age > life || vA < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
          vec3 go = (aVel.xyz - end) * exp(-k * age) + end, e = mat3(viewMatrix) * go; float pace = length(e.xy);
          vDir = vec3(pace > 0.01 ? e.xy / pace : vec2(1.0, 0.0), aLook.y < 0.5 ? 1.0 + min(pace * 0.22, 2.2) : 1.0); // 빠르면 길쭉해진다
          gl_PointSize = clamp(r * 2.0 * vDir.z, 1.4, uScale * 0.22);
        }`,
      fragmentShader: `uniform sampler2D tCloud; varying float vWho; varying float vA, vZ, vSoft; varying vec3 vC, vDir; uniform sampler2D tDepth; uniform vec2 uClip, uPx;
        void main(){
          float z = texture2D(tDepth, gl_FragCoord.xy * uPx).r, back = uClip.x * uClip.y / (uClip.y - z * (uClip.y - uClip.x));
          vec2 q = (gl_PointCoord - 0.5) * vec2(2.0, -2.0); float d = length(vec2(dot(q, vDir.xy), (q.x * vDir.y - q.y * vDir.x) * vDir.z)); if (d > 1.0) discard; float a = vA * (vSoft > 0.5 && vSoft < 1.5 ? exp(-d * d * 3.2) * smoothstep(1.0, 0.6, d) : smoothstep(1.0, 0.45, d)) * smoothstep(0.0, vSoft > 0.5 && vSoft < 1.5 ? 0.8 : 0.05, back - vZ);
          if (vSoft > 0.5 && vSoft < 1.5) { vec2 w = gl_PointCoord * 0.17 + vec2(vWho, vWho * 7.3); float n = texture2D(tCloud, w).r * 0.75 + texture2D(tCloud, w * 3.1).g * 0.35; a *= smoothstep(0.42 + d * 0.22, 0.78 + d * 0.22, n) * 1.5; }
          gl_FragColor = vec4(vC * a, a);
        }` }));
    this.mesh.frustumCulled = false;
  }
  add(x, y, z, vx, vy, vz, life, size, kind) {
    const i = this.i; this.i = (i + 1) % MAX; this.dirty = true;
    this.from.array.set([x, y, z, this.time], i * 4); this.vel.array.set([vx, vy, vz, life], i * 4); this.look.array.set([size, kind], i * 2);
  }
  // 수면에 남는 거품과 물결 고리
  mark(x, z, size) { this.u.uRing.value[this.ring].set(x, z, this.time, size); this.ring = (this.ring + 1) % 8; }
  // 몸이 물을 때린다. (fx, fz)는 몸이 놓인 방향, long은 그 길이, power는 물이 튀는 빠르기
  hit(x, z, fx, fz, long, wide, power, n, drop) {
    const jets = Array.from({ length: 10 + (long * 2 | 0) }, () => ({ at: r2() * 0.55, side: random() < 0.5 ? -1 : 1, out: 0.35 + 0.65 * random(), up: 0.45 + 0.75 * random() ** 1.4, along: r2() * 0.5 }));
    for (let i = 0; i < n; i++) { // 물줄기 몇 개로 뭉쳐 튀어야 진짜 같다
      const j = jets[(random() * jets.length) | 0], q = (j.at + r2() * 0.07) * long, s = j.side * wide * (0.6 + 0.5 * random()), v = power * (0.35 + 0.65 * sqrt(random())), o = v * j.out * 0.62 * j.side + r2() * power * 0.10, l = v * j.along + r2() * power * 0.08;
      this.add(x + fx * q - fz * s, 0.02, z + fz * q + fx * s, fx * l - fz * o, v * j.up + r2() * power * 0.06, fz * l + fx * o, 0.9 + power * 0.22, drop * (0.35 + random() ** 4 * 1.6), 0);
      if (i % 15 === 0) { const e = (random() - 0.5) * long, t = (random() < 0.5 ? -1 : 1) * (0.4 + random()), h = power * (0.12 + 0.75 * random() ** 1.5); this.add(x + fx * e - fz * t * wide * 0.6, 0.05, z + fz * e + fx * t * wide * 0.6, -fz * t * power * 0.42 + r2() * power * 0.2, h, fx * t * power * 0.42 + r2() * power * 0.2, 0.7 + power * 0.16 * (0.5 + random()), wide * (0.22 + 0.55 * random() ** 2), 1); }
      if (i % 4 === 0) { const w = random() * 2 * PI; this.add(x + fx * q + r2() * wide, -0.1 - random() * wide * 0.4, z + fz * q + r2() * wide, cos(w) * power * 0.18, -power * (0.15 + 0.55 * random()), sin(w) * power * 0.18, 1.8 + power * 0.35 * random(), drop * (0.35 + 1.1 * random() ** 3), 2); }
    }
  }
  // 물을 뚫고 나오는 몸에서 흘러내리는 물
  shed(x, z, vx, vy, vz, wide, n, drop) {
    for (let i = 0; i < n; i++) { const w = random() * 2 * PI, c = cos(w), s = sin(w), q = 0.5 + random(); this.add(x + c * wide, 0.05 + random() * wide * 0.5, z + s * wide, vx * 0.35 + c * q * wide * 1.3, vy * (0.15 + 0.4 * random()), vz * 0.35 + s * q * wide * 1.3, 1.6, drop * (0.35 + random() ** 4 * 1.4), 0); }
  }
  update(now) {
    this.u.uNow.value = now;
    if (this.dirty) { this.from.needsUpdate = this.vel.needsUpdate = this.look.needsUpdate = true; this.dirty = false; }
  }
}
