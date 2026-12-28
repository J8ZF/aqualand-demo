// 혹등고래 (몸길이 14m). 바깥을 크게 돌면서 순항 -> 떠오르기 -> 숨쉬기 -> 잠수를 되풀이하고, 가끔 깊은 곳에서 솟구쳐 물 위로 뛰어오른다(브리칭).
// 꼬리를 몇 번 천천히 치고 한참 미끄러지며, 몸이 무거워 방향을 아주 천천히 바꾼다.
import { rigged, skinMaterial, Swimmer } from '../creature.js';
import { V, abs, advance, ahead, between, body, clamp, cos, ease, hypot, max, record, rnd, sin, steer } from './move.js';

const LEN = 14, RING = 19.5, SPEED = 1.9;

export class Whale {
  constructor(models, scene, uniforms) {
    const a = body(LEN, 0, -11, 0);
    this.a = Object.assign(a, { v: SPEED });
    this.mesh = rigged(models.Humpback, skinMaterial(uniforms, { half: 0.17 }), LEN / 1.105);
    this.swimmer = new Swimmer(this.mesh, 'humpback');
    scene.add(this.mesh);
    this.balls = [-0.30, -0.08, 0.14, 0.36].map((k) => ({ k: k * LEN, r: abs(k) > 0.3 ? 0.9 : 1.5, x: 0, y: 0, z: 0 }));
    Object.assign(this, { mood: 'cruise', clock: rnd(26, 34), deep: -11, stroke: true, beat: 9, side: 0, sideWant: 0, effort: 1, vel: V(), nod: 0, twist: 0, spin: 1, hit: false, leaps: 0 });
  }
  // 무리의 뒤쪽을 옆으로 지나가는 자리에서 시작한다
  put(angle, y) {
    const a = this.a;
    this.deep = y;
    a.pos.set(cos(angle) * RING, this.deep, sin(angle) * RING);
    a.yaw = Math.atan2(-cos(angle), -sin(angle));
  }
  think(dt) {
    this.clock -= dt;
    const y = this.a.pos.y;
    if (this.mood === 'cruise' && this.clock < 0) { this.sideWant = 0; this.mood = this.leaps++ % 2 ? 'rise' : 'sound'; } // 한 번은 브리칭, 한 번은 숨쉬기
    else if (this.mood === 'sound' && y < -15.5) this.mood = 'charge';
    else if (this.mood === 'rise' && y > -3.4) { this.mood = 'breathe'; this.clock = 22; }
    else if (this.mood === 'breathe' && this.clock < 0) { this.mood = 'dive'; this.deep = rnd(-15, -10); }
    else if (this.mood === 'dive' && y < this.deep + 2) { this.mood = 'cruise'; this.clock = rnd(14, 26); }
    // 꼬리질과 미끄러짐
    this.beat -= dt;
    if (this.beat < 0) { this.stroke = !this.stroke; this.beat = this.stroke ? rnd(9, 15) : rnd(5, 9); if (this.mood === 'cruise' && Math.random() < 0.35) this.sideWant = this.sideWant ? 0 : rnd(0.35, 0.8); }
  }
  // 물 밖으로 나온 만큼만 무게를 받는다. 앞이 무거워 고꾸라지면서 몸을 비틀고, 옆으로 떨어져 물을 때린다
  fly(dt, splash) {
    const a = this.a, v = this.vel, s = sin(a.pitch), half = 6.6 * abs(s) + 1.2, out = clamp((a.pos.y + half) / (2 * half), 0, 1), wet = 1 - out, fx = -cos(a.yaw), fz = sin(a.yaw);
    v.y -= 9.81 * out * dt;
    if (v.y < 0 || this.hit) { v.multiplyScalar(Math.exp(-wet * 0.9 * dt)); v.y *= Math.exp(-wet * 1.9 * dt); }
    this.nod = (this.nod - 0.62 * out * cos(a.pitch) * dt) * Math.exp(-(this.hit ? 2.6 * wet : 0) * dt);
    a.pitch = max(-0.42, a.pitch + this.nod * dt);
    this.twist += this.spin * 1.25 * clamp(out * 2.2 - 0.3, 0, 1) * dt;
    a.rate *= 1 - ease(dt, 1);
    a.pos.addScaledVector(v, dt);
    if (s > 0.2 && out > 0.01 && out < 0.97) { const k = -a.pos.y / s * cos(a.pitch); splash.shed(a.pos.x + fx * k, a.pos.z + fz * k, v.x, max(0, v.y), v.z, 1.25, v.y > 0 ? 34 : 16, 0.024); }
    if (!this.hit && v.y < 0 && a.pitch < 0.55 && a.pos.y < 1.5) {
      this.hit = true;
      const c = cos(a.pitch);
      splash.hit(a.pos.x + fx * 0.8, a.pos.z + fz * 0.8, fx, fz, 11 * c, 1.7, 10.5, 3200, 0.030);
      for (const k of [-4, 0.5, 4.6]) splash.mark(a.pos.x + fx * k, a.pos.z + fz * k, 4.6);
    }
    if (this.hit && a.pos.y < -2.2) { this.mood = 'dive'; this.deep = rnd(-14, -9); a.v = max(1.2, hypot(v.x, v.z)); }
    this.effort += (0.1 - this.effort) * ease(dt, 1.5);
    this.swimmer.rate = 1;
    this.finish(dt);
  }
  finish(dt) {
    const a = this.a;
    if (this.mood !== 'fly') { const flat = Math.round(this.twist / 6.2832) * 6.2832; this.twist += clamp((flat - this.twist) * 0.7, -0.6, 0.6) * dt; if (abs(flat - this.twist) < 0.002) this.twist = 0; }
    this.side += (this.sideWant - this.side) * ease(dt, 0.35);           // 가끔 옆으로 누워 배를 보인다
    a.roll = -a.rate * 1.5 + this.side + this.twist;
    record(a, a.roll);
    const p = V();
    for (const b of this.balls) { ahead(a, -b.k, p); b.x = p.x; b.y = p.y; b.z = p.z; }
  }
  step(dt, t, world) {
    if (this.mood === 'fly') return this.fly(dt, world.splash);
    this.think(dt);
    const a = this.a, x = a.pos.x, z = a.pos.z, r = hypot(x, z) + 1e-3, leaping = this.mood === 'sound' || this.mood === 'charge', ring = leaping ? 11 : RING + 2.2 * sin(t * 0.043); // 뛰기 전에는 안쪽으로 든다
    const pull = clamp((ring - r) / 7, leaping ? -3 : -0.9, 0.9);                       // 원에서 벗어나면 천천히 돌아온다
    const goal = this.mood === 'rise' ? -2 : this.mood === 'breathe' ? -1.7 + 0.35 * sin(t * 0.85) : this.mood === 'sound' ? -19 : this.deep + 1.2 * sin(t * 0.09);
    const charge = this.mood === 'charge', tilt = charge ? 1.16 : this.mood === 'dive' || this.mood === 'sound' ? 0.55 : 0.32;
    steer(a, z / r + (x / r) * pull, clamp((goal - a.pos.y) / 9, -tilt, tilt), -x / r + (z / r) * pull, 0.17, tilt, 0.55, dt);
    if (charge) a.pitch += clamp(1.16 - a.pitch, -0.42 * dt, 0.42 * dt);  // 몸을 세우며 전속력으로 올라간다
    const hard = this.mood !== 'cruise' && this.mood !== 'breathe', push = this.stroke || hard ? 1 : 0;
    this.effort += (push - this.effort) * ease(dt, 0.7);
    a.v += ((charge ? 9.2 : this.mood === 'sound' ? 3.2 : SPEED * (0.72 + 0.42 * this.effort)) - a.v) * ease(dt, charge ? 0.75 : 0.25);
    this.swimmer.rate = charge ? 1.9 : this.mood === 'sound' ? 1.2 : 1;
    advance(a, dt);
    if (charge && a.pos.y + 6.8 * sin(a.pitch) > 0) { // 코끝이 수면을 뚫는다
      this.mood = 'fly'; this.hit = false; this.nod = 0; this.spin = Math.random() < 0.5 ? -1 : 1;
      this.vel.set(-cos(a.yaw) * cos(a.pitch), sin(a.pitch), sin(a.yaw) * cos(a.pitch)).multiplyScalar(a.v);
      world.splash.mark(a.pos.x - cos(a.yaw) * 2.5, a.pos.z + sin(a.yaw) * 2.5, 2.4);
    }
    this.finish(dt);
  }
  show(n, dt) {
    const a = this.a, v = between(a, n);
    this.swimmer.step(dt, this.effort * 0.9, clamp(a.rate / 0.17, -1, 1), this.mood === 'fly' ? -0.35 : clamp(a.pitch * 1.8, -1, 1));
    this.mesh.position.copy(a.at);
    this.mesh.rotation.set(v[5], v[3], -v[4]);
  }
}
