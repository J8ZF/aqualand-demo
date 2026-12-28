// 낫돌고래 네 마리 (2~2.3m). 대형을 지어 빠르게 가로지르고, 정어리 떼를 몰고, 함께 올라가 숨을 쉬고, 몸을 굴리며 논다.
import { rigged, skinMaterial, Swimmer } from '../creature.js';
import { PI, V, advance, between, body, clamp, cos, ease, hypot, max, min, record, rnd, shy, sin, steer } from './move.js';

const LENS = [2.3, 2.15, 2.05, 1.8], FORM = [[0, 0, 0], [1.5, 0.35, 1.3], [1.9, -0.45, -1.35], [3.1, 0.15, 0.4]]; // 뒤로, 위로, 옆으로 떨어진 거리

export class Pod {
  constructor(models, scene, uniforms) {
    const skin = skinMaterial(uniforms, { half: 0.12 });
    this.list = LENS.map((len, i) => {
      const a = Object.assign(body(len, -7 + i * 1.6, -6.5, 5 - i, 0.4), { v: 2.2, spin: 0, spinLeft: 0, stroke: true, beat: rnd(1, 3), effort: 1, up: false });
      a.mesh = rigged(models.WhiteSidedDolphin, skin, len / 1.074);
      a.swimmer = new Swimmer(a.mesh, 'dolphin');
      a.ball = { x: 0, y: 0, z: 0, r: 0.35 };
      scene.add(a.mesh);
      return a;
    });
    this.lead = Object.assign(body(2, -6, -6.5, 5, 0.4), { v: 2.4 });    // 대형이 따라가는 길잡이. 화면에는 없다
    Object.assign(this, { mood: 'travel', clock: 12, air: 32, goal: V(5, -7, -4), turnTo: 0, dash: -1, dashClock: 3, tmp: V(), want: V() });
  }
  next(world) {
    const roll = Math.random();
    if (this.air < 0) { this.mood = 'breathe'; this.clock = 11; for (const a of this.list) a.up = false; }
    else if (roll < 0.42 && this.mood !== 'hunt') { this.mood = 'hunt'; this.clock = rnd(12, 18); this.dash = -1; this.dashClock = 2.5; }
    else if (roll < 0.6) { this.mood = 'play'; this.clock = 7; for (const a of this.list) if (Math.random() < 0.6) a.spinLeft = 2 * PI * (Math.random() < 0.5 ? -1 : 1); }
    else { this.mood = 'travel'; this.clock = rnd(10, 16); }
  }
  step(dt, t, world) {
    this.clock -= dt;
    this.air -= dt;
    if (this.clock < 0) this.next(world);
    const L = this.lead, g = this.goal, ball = world.shoal.home;
    if (L.pos.distanceTo(g) < 2.2 || this.mood === 'hunt') { // 반대편으로 길게 가로지른다
      this.turnTo += rnd(2.0, 3.6);
      const r = rnd(7, 12);
      if (this.mood !== 'hunt') g.set(cos(this.turnTo) * r, rnd(-12.5, -3.2), sin(this.turnTo) * r);
    }
    if (this.mood === 'hunt') { const a = t * 0.75; g.set(ball.x + cos(a) * 4.4, ball.y + 0.8 * sin(t * 0.5), ball.z + sin(a) * 4.4); }
    if (this.mood === 'breathe') g.y = -1.2;
    const d = L.pos.distanceTo(g) + 1e-3;
    steer(L, (g.x - L.pos.x) / d, (g.y - L.pos.y) / d, (g.z - L.pos.z) / d, 0.85, 0.7, 1.4, dt);
    L.v += ((this.mood === 'hunt' ? 3.1 : 2.4) - L.v) * ease(dt, 0.8);
    advance(L, dt);
    // 한 마리씩 떼를 뚫고 지나간다
    if (this.mood === 'hunt') { this.dashClock -= dt; if (this.dashClock < 0) { this.dash = (this.dash + 1) % 4; this.dashClock = 3.4; } } else this.dash = -1;

    const fx = -cos(L.yaw), fz = sin(L.yaw), w = this.want, p = this.tmp;
    this.list.forEach((a, i) => {
      const [back, up, side] = FORM[i], sway = 0.35 * sin(t * 0.7 + i * 2);
      w.set(L.pos.x - fx * back - fz * (side + sway) + fx * 2.4, L.pos.y + up + 0.3 * sin(t * 0.9 + i), L.pos.z - fz * back + fx * (side + sway) + fz * 2.4);
      let hurry = 1, tilt = 0.75;
      if (i === this.dash) { // 떼의 한가운데를 지나 반대편까지
        const k = 1.6 / (hypot(ball.x - a.pos.x, ball.z - a.pos.z) + 0.4);
        w.set(ball.x + (ball.x - a.pos.x) * k, ball.y + 0.2, ball.z + (ball.z - a.pos.z) * k);
        hurry = 1.75;
      }
      if (this.mood === 'breathe') { // 올라가서 등을 내밀고 활처럼 다시 내려온다
        const start = 11 - this.clock > i * 0.7;
        if (start && !a.up) { w.y = 0.6; tilt = 0.85; hurry = 1.25; if (a.pos.y > -0.42) { a.up = true; this.air = 38; } } else if (a.up) { w.y = L.pos.y - 5; }
      }
      w.sub(a.pos);
      const far = w.length() + 1e-3;
      w.multiplyScalar(1 / far);
      p.set(0, 0, 0);
      shy(a.pos, world.whale.balls, 3.2, p);
      for (const b of this.list) if (b !== a) { const e = a.pos.distanceTo(b.pos) + 1e-3; if (e < 1.3) { p.x += ((a.pos.x - b.pos.x) / e) * (1.3 - e); p.y += ((a.pos.y - b.pos.y) / e) * (1.3 - e); p.z += ((a.pos.z - b.pos.z) / e) * (1.3 - e); } }
      if (a.pos.y > -0.3) p.y -= 1.2;
      steer(a, w.x + p.x * 1.7, w.y + p.y * 1.7, w.z + p.z * 1.7, 1.25, tilt, 2.0, dt);
      // 대형에서 처지면 힘껏, 앞서면 힘을 빼고 미끄러진다
      const facing = max(0, -cos(a.yaw) * w.x + sin(a.yaw) * w.z), aim = clamp(L.v * (0.62 + 0.18 * far * facing), 1.1, 4.0) * hurry;
      a.beat -= dt;
      if (a.beat < 0) { a.stroke = !a.stroke; a.beat = a.stroke ? rnd(1.6, 3.6) : rnd(0.7, 1.7); }
      const push = aim > a.v + 0.35 || hurry > 1 ? 1 : a.stroke && aim > a.v - 0.5 ? 0.62 : 0.04;
      a.effort += (push - a.effort) * ease(dt, 4);
      a.v += clamp(aim - a.v, -0.9, 0.4 + 2.6 * a.effort) * ease(dt, 1.6);
      advance(a, dt);
      if (a.pos.y > 0.15) a.pos.y = 0.15;
      if (a.spinLeft) { const s = Math.sign(a.spinLeft) * min(Math.abs(a.spinLeft), 2.6 * dt); a.spin += s; a.spinLeft = Math.abs(a.spinLeft) < 1e-3 ? 0 : a.spinLeft - s; if (!a.spinLeft) a.spin = 0; }
      a.roll += (clamp(-a.rate * 0.75, -0.95, 0.95) - a.roll) * ease(dt, 3);  // 비행기처럼 안쪽으로 기울며 돈다
      record(a, a.roll + a.spin);
      a.ball.x = a.pos.x; a.ball.y = a.pos.y; a.ball.z = a.pos.z;
    });
  }
  show(n, dt) {
    for (const a of this.list) {
      const v = between(a, n);
      a.swimmer.rate = 0.75 + 0.28 * a.v;
      a.swimmer.step(dt, a.effort, clamp(a.rate / 1.25, -1, 1), clamp(a.pitch * 1.5, -1, 1));
      a.mesh.position.copy(a.at);
      a.mesh.rotation.set(v[5], v[3], -v[4]);
    }
  }
}
