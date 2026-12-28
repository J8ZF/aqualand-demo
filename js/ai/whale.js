// 혹등고래 (몸길이 14m). 바깥을 크게 돌면서 순항 -> 떠오르기 -> 숨쉬기 -> 잠수를 되풀이한다.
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
    Object.assign(this, { mood: 'cruise', clock: rnd(26, 34), deep: -11, stroke: true, beat: 9, side: 0, sideWant: 0, effort: 1 });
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
    if (this.mood === 'cruise' && this.clock < 0) { this.mood = 'rise'; this.sideWant = 0; }
    else if (this.mood === 'rise' && y > -3.4) { this.mood = 'breathe'; this.clock = 22; }
    else if (this.mood === 'breathe' && this.clock < 0) { this.mood = 'dive'; this.deep = rnd(-15, -10); }
    else if (this.mood === 'dive' && y < this.deep + 2) { this.mood = 'cruise'; this.clock = rnd(40, 65); }
    // 꼬리질과 미끄러짐
    this.beat -= dt;
    if (this.beat < 0) { this.stroke = !this.stroke; this.beat = this.stroke ? rnd(9, 15) : rnd(5, 9); if (this.mood === 'cruise' && Math.random() < 0.35) this.sideWant = this.sideWant ? 0 : rnd(0.35, 0.8); }
  }
  step(dt, t) {
    this.think(dt);
    const a = this.a, x = a.pos.x, z = a.pos.z, r = hypot(x, z) + 1e-3, ring = RING + 2.2 * sin(t * 0.043);
    const pull = clamp((ring - r) / 7, -0.9, 0.9);                       // 원에서 벗어나면 천천히 돌아온다
    const goal = this.mood === 'rise' ? -2 : this.mood === 'breathe' ? -1.7 + 0.35 * sin(t * 0.85) : this.deep + 1.2 * sin(t * 0.09);
    const tilt = this.mood === 'dive' ? 0.55 : 0.32;
    steer(a, z / r + (x / r) * pull, clamp((goal - a.pos.y) / 9, -tilt, tilt), -x / r + (z / r) * pull, 0.17, tilt, 0.55, dt);
    const hard = this.mood === 'rise' || this.mood === 'dive', push = this.stroke || hard ? 1 : 0;
    this.effort += (push - this.effort) * ease(dt, 0.7);
    a.v += (SPEED * (0.72 + 0.42 * this.effort) - a.v) * ease(dt, 0.25);
    advance(a, dt);
    this.side += (this.sideWant - this.side) * ease(dt, 0.35);           // 가끔 옆으로 누워 배를 보인다
    a.roll = -a.rate * 1.5 + this.side;
    record(a, a.roll);
    const p = V();
    for (const b of this.balls) { ahead(a, -b.k, p); b.x = p.x; b.y = p.y; b.z = p.z; }
  }
  show(n, dt) {
    const a = this.a, v = between(a, n);
    this.swimmer.step(dt, this.effort * 0.9, clamp(a.rate / 0.17, -1, 1), clamp(a.pitch * 1.8, -1, 1));
    this.mesh.position.copy(a.at);
    this.mesh.rotation.set(v[5], v[3], -v[4]);
  }
}
