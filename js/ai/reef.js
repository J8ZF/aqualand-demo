// 산호초 물고기 세 종. 같은 식으로 움직이지 않는다.
//  흰동가리 (5.5~9cm): 한자리에 모여 제자리에서 뒤뚱거리고, 위험하면 서로 붙는다. 가장 큰 한 마리가 암컷이다.
//  옐로탱 (15~18cm): 몸은 거의 안 흔들고 가슴지느러미로 저어 느리게 돈다. 가끔 서로 쫓는다.
//  블루탱 (18~26cm): 물 가운데 떠서 휙 튀어 나가 먹이를 쪼고 멈추기를 되풀이한다.
import { skinMaterial } from '../creature.js';
import { PI, V, advance, body, clamp, cos, ease, flock, hypot, max, min, record, regroup, rnd, shy, sin, sqrt, steer } from './move.js';

// 한 종 전체. 마릿수에 맞춰 무리를 나누고, 그리기는 한 번에 한다
class Kind {
  constructor(Group, most, geometry, look, scene, uniforms, cap) { Object.assign(this, { Group, most, groups: [], list: [], draw: flock(geometry, skinMaterial(uniforms, look), cap, scene) }); }
  put(home, spread) { this.home = home; this.spread = spread; }
  // 새 무리는 첫 무리에서 조금 떨어진 곳에 터를 잡고, 새 식구는 물 바깥쪽에서 들어온다
  set(n, from) {
    regroup(this.groups, n, this.most, (k) => {
      const q = 0.9 + k * 2.4, r = k ? this.Group.APART * (0.8 + 0.35 * k) : 0;
      return new this.Group(V(this.home.x + cos(q) * r, this.home.y + (k % 2 ? 0.7 : -0.5) * min(k, 1) * this.spread * 1.5, this.home.z + sin(q) * r));
    }, (g, i) => {
      const h = g.home, s = this.spread, d = from ? hypot(from.x, from.z) + 1e-3 : 1, f = from ? 3.5 + rnd(0, 1.5) : 0;
      const a = Object.assign(body(g.size(i), h.x + rnd(-1, 1) * s + (from ? (from.x / d) * f : 0), h.y + rnd(-0.6, 0.6) * s, h.z + rnd(-1, 1) * s + (from ? (from.z / d) * f : 0)), { phase: rnd(0, 6.28), row: rnd(0, 6.28), goal: V(), clock: rnd(0, 2), mood: 'rest', heading: rnd(-PI, PI), kick: 0, fear: 0, away: V() });
      if (from) a.goal.copy(h); else a.goal.copy(a.pos);
      for (let q = 0; q < 3; q++) record(a, 0);
      return a;
    });
    this.list = this.groups.flatMap((g) => g.list);
  }
  step(dt, t, world) { for (const g of this.groups) g.step(dt, t, world); }
  show(n) { this.draw.show(this.list, n); }
}

class Group {
  constructor(home) { this.home = home; this.list = []; }
  // 목표까지 헤엄친다. 가까워지면 저절로 느려지고, 도착하면 제자리에 떠서 heading을 본다
  swim(a, speed, agility, tilt, dt) {
    const dx = a.goal.x - a.pos.x + a.away.x, dy = a.goal.y - a.pos.y + a.away.y, dz = a.goal.z - a.pos.z + a.away.z, d = hypot(dx, dy, dz);
    if (d > a.len * 0.6) steer(a, dx, dy, dz, agility, tilt, min(4, agility), dt);
    else steer(a, -cos(a.heading), 0, sin(a.heading), agility * 0.35, 0.2, 1.4, dt);
    const facing = max(0.12, (-cos(a.yaw) * dx + sin(a.yaw) * dz) / (hypot(dx, dz) + 1e-3)), want = min(max(speed, min(1.7, (d - 1.3) * 1.2)), max(0, d - a.len * 0.35) * 2.2) * facing; // 무리에서 멀면 서둘러 따라붙는다
    a.v += (want - a.v) * ease(dt, want > a.v ? 5 : 2.2);
    advance(a, dt);
    // 옆으로도 조금씩 밀려 자리를 맞춘다
    a.pos.x += dx * dt * 0.12; a.pos.y += dy * dt * 0.22; a.pos.z += dz * dt * 0.12;
    for (const b of this.list) if (b !== a) { const e = a.pos.distanceTo(b.pos) + 1e-3, r = (a.len + b.len) * 0.62; if (e < r) a.pos.addScaledVector(V().copy(a.pos).sub(b.pos), ((r - e) / e) * min(1, dt * 3)); }
  }
  scare(a, world, reach) { a.away.set(0, 0, 0); const k = shy(a.pos, world.danger, reach, a.away); a.fear = max(a.fear - 0.02, k); return k; }
}

class Clown extends Group {
  static APART = 1.1;
  size(i) { return [0.09, 0.07, 0.055, 0.062][i % 4]; }
  step(dt, t, world) {
    this.list.forEach((a, i) => {
      this.scare(a, world, 2.4);
      a.away.set(0, 0, 0);
      a.clock -= dt;
      if (a.fear > 0.15) { a.goal.set(this.home.x + ((i % 3) - 1) * 0.07, this.home.y - 0.12, this.home.z + (i % 2) * 0.05); a.clock = 0.5; } // 집 한가운데로 숨는다
      else if (a.clock < 0) {
        const r = i ? 0.20 : 0.13, q = rnd(0, 6.28); // 암컷은 가운데, 작은 놈들은 둘레를 돈다
        a.goal.set(this.home.x + cos(q) * r * rnd(0.3, 1.2), this.home.y + rnd(-0.09, 0.11), this.home.z + sin(q) * r * rnd(0.3, 1.2));
        a.heading = rnd(-PI, PI);
        a.clock = rnd(0.9, 3.2);
      }
      this.swim(a, a.fear > 0.15 ? 0.7 : 0.17, 4.5, 0.5, dt);
      a.pos.y += sin(t * 2.3 + i * 2.1) * 0.012 * dt;
      a.phase += dt * 6.283 * (2.3 + a.v * 14);                      // 멈춰 있어도 온몸을 뒤뚱거린다
      a.row += dt * 6.283 * 4.2;
      a.yaw += sin(a.phase * 0.5) * 0.22 * dt;
      a.roll = sin(t * 1.7 + i) * 0.10 - a.rate * 0.06;
      record(a, a.roll, a.phase, 0.8 + min(0.7, a.v * 3), clamp(a.rate * 0.25, -1, 1), sin(a.row) * 0.75);
    });
  }
}

class YellowTang extends Group {
  static APART = 2.6;
  constructor(home) { super(home); this.turn = rnd(0, 0.5); this.chase = 9; this.pair = null; }
  size(i) { return [0.18, 0.17, 0.165, 0.155, 0.15, 0.175, 0.16][i % 7]; }
  step(dt, t, world) {
    this.turn += dt * 0.11;
    const n = this.list.length, wide = 0.40 * sqrt(max(n, 3) / 5);
    this.chase -= dt;
    if (this.pair && max(...this.pair) >= n) this.pair = null;
    if (this.chase < 0) { const i = (Math.random() * n) | 0; this.pair = this.pair || n < 2 ? null : [i, (i + 1 + ((Math.random() * (n - 1)) | 0)) % n]; this.chase = this.pair ? 2.6 : rnd(9, 17); }
    const cx = this.home.x + cos(this.turn) * 0.75, cz = this.home.z + sin(this.turn) * 0.75, cy = this.home.y + 0.22 * sin(t * 0.21);
    this.list.forEach((a, i) => {
      const k = this.scare(a, world, 2.8);
      a.away.multiplyScalar(k > 0.1 ? 2.2 : 0);
      let speed = 0.24, quick = 1.5;
      const q = i * 2 * PI / n + 0.5 * sin(t * 0.13 + i); // 느슨하게 모인 자리
      a.goal.set(cx + cos(q) * wide, cy + 0.16 * sin(i * 2.3 + t * 0.2), cz + sin(q) * wide);
      a.heading = -this.turn - PI / 2 + 0.5 * sin(i * 3);
      if (this.pair) { // 쫓고 쫓긴다
        const [hunter, prey] = this.pair;
        if (i === prey) { const w = t * 2.1; a.goal.set(cx + cos(w) * 0.95, cy + 0.25 * sin(w * 0.7), cz + sin(w) * 0.95); speed = 1.0; quick = 4; }
        if (i === hunter) { a.goal.copy(this.list[prey].pos); speed = 0.95; quick = 4; }
      }
      if (k > 0.1) { speed = 1.5; quick = 5; }
      this.swim(a, speed, quick, 0.4, dt);
      const fast = clamp((a.v - 0.3) / 0.5, 0, 1);                   // 빠를 때만 꼬리를 쓰고 지느러미를 접는다
      a.phase += dt * 6.283 * (0.9 + a.v * 5);
      a.row += dt * 6.283 * (1.3 + a.v * 2.5);
      a.roll = -a.rate * 0.12 + 0.05 * sin(t * 0.9 + i);
      record(a, a.roll, a.phase, 0.18 + fast * 1.1, clamp(a.rate * 0.4, -1, 1), fast * 0.9 + (1 - fast) * sin(a.row));
    });
  }
}

class BlueTang extends Group {
  static APART = 3.4;
  size(i) { return [0.26, 0.25, 0.23, 0.22, 0.20, 0.18, 0.24, 0.21][i % 8]; }
  step(dt, t, world) {
    const cx = this.home.x + 0.5 * sin(t * 0.071), cy = this.home.y + 0.35 * sin(t * 0.093 + 1), cz = this.home.z + 0.5 * cos(t * 0.059);
    this.list.forEach((a, i) => {
      const k = this.scare(a, world, 3.0);
      a.away.multiplyScalar(k > 0.1 ? 2.5 : 0);
      a.clock -= dt;
      if (a.clock < 0) {
        if (a.mood === 'rest') { // 먹이를 향해 튀어 나간다
          a.mood = 'dart';
          a.goal.set(cx + rnd(-0.75, 0.75), cy + rnd(-0.45, 0.5), cz + rnd(-0.75, 0.75));
          a.clock = rnd(0.5, 1.1);
        } else { a.mood = 'rest'; a.goal.copy(a.pos); a.heading = a.yaw + rnd(-0.7, 0.7); a.clock = rnd(0.7, 2.6); }
      }
      const dart = a.mood === 'dart' || k > 0.1;
      this.swim(a, k > 0.1 ? 1.9 : dart ? 0.85 : 0.10, dart ? 6 : 1.6, 0.75, dt);
      a.kick += ((dart ? 1 : 0) - a.kick) * ease(dt, 7);
      a.phase += dt * 6.283 * (1.0 + a.v * 6);
      a.row += dt * 6.283 * 2.6;
      a.roll = -a.rate * 0.08 + (1 - a.kick) * 0.14 * sin(t * 0.8 + i * 1.7);
      record(a, a.roll, a.phase, 0.15 + a.kick * 1.15, clamp(a.rate * 0.3, -1, 1), a.kick * 0.9 + (1 - a.kick) * sin(a.row) * 0.9);
    });
  }
}

export const clowns = (m, scene, u, cap) => new Kind(Clown, 4, m.Clownfish.geometry, { half: 0.2, gait: [3.4, 0.020, 0.120, 0.55] }, scene, u, cap);
export const yellows = (m, scene, u, cap) => new Kind(YellowTang, 7, m.YellowTang.geometry, { half: 0.3, gait: [2.6, 0.003, 0.075, 0.45] }, scene, u, cap);
export const blues = (m, scene, u, cap) => new Kind(BlueTang, 8, m.BlueTang.geometry, { half: 0.22, gait: [3.0, 0.004, 0.095, 0.5] }, scene, u, cap);
