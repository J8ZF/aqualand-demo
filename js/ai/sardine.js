// 정어리 떼 (20cm). 한 마리씩 옆 물고기를 보고 붙고, 나란히 서고, 너무 가까우면 벌어진다.
// 떼 전체는 소용돌이치듯 돌고, 돌고래나 고래가 오면 갈라졌다가 다시 뭉친다. 새로 온 무리는 멀리서 헤엄쳐 와 섞인다.
import { skinMaterial } from '../creature.js';
import { V, abs, body, clamp, cos, ease, flock, mix, hypot, max, min, record, rnd, sin, sqrt, wrap, atan2, PI } from './move.js';

const CELL = 0.42, SIZE = 4096, WIDE = 2.7, TALL = 1.75, CRUISE = 0.62;
const key = (x, y, z) => ((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) & (SIZE - 1);

export class Shoal {
  constructor(models, scene, uniforms, most) {
    this.n = 0; this.k = 1;
    this.home = V(0, -8.4, 0);
    this.draw = flock(models.Sardine.geometry, skinMaterial(uniforms, { half: 0.11, silver: 0.72, gait: [5.6, 0.010, 0.115, 0.75] }), most, scene);
    const F = () => new Float32Array(most);
    Object.assign(this, { vx: F(), vy: F(), vz: F(), sx: F(), sy: F(), sz: F(), phase: F(), pace: F(), fear: F(), head: new Int32Array(SIZE), link: new Int32Array(most), tick: 0, pool: [], list: [] });
  }
  // n마리로 맞춘다. from: 새로 온 무리가 나타나는 자리. 없으면 떼 안에서 시작한다
  set(n, from) {
    const wide = min(1, Math.cbrt(max(n, 40) / 1300)); // 적으면 작은 떼로 뭉친다
    if (!from) this.k = wide;
    this.wide = wide;
    for (let i = this.n; i < n; i++) {
      let x, y, z;
      do { x = rnd(-1, 1); y = rnd(-1, 1); z = rnd(-1, 1); } while (x * x + y * y + z * z > 1);
      const c = from || this.home, s = from ? Math.cbrt((n - this.n) / 1300) * 1.1 : wide, a = body(rnd(0.185, 0.215), c.x + x * WIDE * s, c.y + y * TALL * s, c.z + z * WIDE * s), r = hypot(x, z) + 0.01;
      if (from) { const d = hypot(this.home.x - c.x, this.home.z - c.z) + 0.01; this.vx[i] = ((this.home.x - c.x) / d) * 1.4; this.vz[i] = ((this.home.z - c.z) / d) * 1.4; } else { this.vx[i] = (-z / r) * CRUISE; this.vz[i] = (x / r) * CRUISE; }
      this.vy[i] = this.fear[i] = 0;
      this.pace[i] = rnd(0.88, 1.12);
      this.phase[i] = rnd(0, 6.28);
      a.yaw = atan2(this.vz[i], -this.vx[i]);
      for (let q = 0; q < 3; q++) record(a, 0, this.phase[i], 1);
      this.pool[i] = a;
    }
    this.n = n;
    this.list = this.pool.slice(0, n);
  }
  step(dt, t, world) {
    const { n, list, vx, vy, vz, sx, sy, sz, head, link, fear, home } = this;
    if (!n) return;
    const near = (this.k = mix(this.k, this.wide, ease(dt, 0.25))), WIDE_ = WIDE * near, TALL_ = TALL * near, HOLE = 0.75 * near;
    home.set(2.4 * sin(t * 0.050), -8.4 + 1.2 * sin(t * 0.037 + 1), 2.4 * cos(t * 0.043) - 0.6);
    head.fill(-1);
    for (let i = 0; i < n; i++) { const p = list[i].pos, k = key(Math.floor(p.x / CELL), Math.floor(p.y / CELL), Math.floor(p.z / CELL)); link[i] = head[k]; head[k] = i; }
    // 이웃 살피기. 매번 셋 중 하나만 다시 본다
    this.tick = (this.tick + 1) % 3;
    for (let i = this.tick; i < n; i += 3) {
      const p = list[i].pos, cx = Math.floor(p.x / CELL), cy = Math.floor(p.y / CELL), cz = Math.floor(p.z / CELL);
      let ax = 0, ay = 0, az = 0, mx = 0, my = 0, mz = 0, gx = 0, gy = 0, gz = 0, seen = 0, scare = 0;
      for (let q = 0; q < 27 && seen < 14; q++) {
        for (let j = head[key(cx + (q % 3) - 1, cy + (((q / 3) | 0) % 3) - 1, cz + ((q / 9) | 0) - 1)]; j >= 0 && seen < 14; j = link[j]) {
          if (j === i) continue;
          const o = list[j].pos, dx = o.x - p.x, dy = o.y - p.y, dz = o.z - p.z, d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > 0.176) continue;
          seen++;
          const d = sqrt(d2) + 1e-3;
          if (d < 0.23) { const f = (0.23 - d) / d; ax -= dx * f; ay -= dy * f * 1.3; az -= dz * f; }
          mx += vx[j]; my += vy[j]; mz += vz[j]; gx += dx; gy += dy; gz += dz;
          if (fear[j] > scare) scare = fear[j];
        }
      }
      if (seen) { const k = 1 / seen; sx[i] = ax * 14 + (mx * k - vx[i]) * 2.2 + gx * k * 1.1; sy[i] = ay * 14 + (my * k - vy[i]) * 2.2 + gy * k * 1.1; sz[i] = az * 14 + (mz * k - vz[i]) * 2.2 + gz * k * 1.1; } else sx[i] = sy[i] = sz[i] = 0;
      if (scare * 0.86 > fear[i]) fear[i] = scare * 0.86; // 놀람은 옆으로 번진다
    }
    const danger = world.danger;
    for (let i = 0; i < n; i++) {
      const a = list[i], p = a.pos, x = p.x - home.x, y = p.y - home.y, z = p.z - home.z, r = hypot(x, z) + 0.05, q = sqrt((r * r) / (WIDE_ * WIDE_) + (y * y) / (TALL_ * TALL_));
      let ax = sx[i], ay = sy[i], az = sz[i];
      // 떼의 가운데 세로축을 두고 돈다
      ax += ((-z / r) * CRUISE - vx[i]) * 0.75; az += ((x / r) * CRUISE - vz[i]) * 0.75; ay -= vy[i] * 0.9;
      if (q > 0.86) { const f = min(3, (q - 0.86) * 3.4); ax -= (x / r) * f; ay -= (y / max(TALL_, abs(y))) * f * 0.9; az -= (z / r) * f; }
      if (r < HOLE) { const f = (HOLE - r) * 2.2; ax += (x / r) * f; az += (z / r) * f; }
      const w = t * 0.55 + i * 0.37;
      ax += 0.22 * sin(w + z * 1.7); ay += 0.16 * sin(w * 1.3 + x * 1.9); az += 0.22 * cos(w * 0.8 + x * 1.5);
      let hit = 0;
      for (const b of danger) {
        const dx = p.x - b.x, dy = p.y - b.y, dz = p.z - b.z, R = 2.1 + b.r, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < R * R) { const d = sqrt(d2) + 1e-3, k = 1 - max(0, d - b.r) / 2.1; ax += (dx / d) * k * 17; ay += (dy / d) * k * 11; az += (dz / d) * k * 17; if (k > hit) hit = k; }
      }
      fear[i] = max(fear[i] - dt * 0.75, min(1, hit * 1.6));
      vx[i] += ax * dt; vy[i] += ay * dt; vz[i] += az * dt;
      const v = hypot(vx[i], vy[i], vz[i]) + 1e-4, top = (0.95 + 2.3 * fear[i] + clamp((q * near - 1.8) * 0.5, 0, 1.5)) * this.pace[i], low = 0.34;
      const k = v > top ? (top + (v - top) * 0.6) / v : v < low ? low / v : 1;
      vx[i] *= k; vy[i] *= k; vz[i] *= k;
      p.x += vx[i] * dt; p.y = min(p.y + vy[i] * dt, -0.15); p.z += vz[i] * dt;
      const turn = wrap(atan2(vz[i], -vx[i]) - a.yaw), e = ease(dt, 9), rate = clamp((turn * e) / dt, -6, 6);
      a.yaw = wrap(a.yaw + rate * dt);
      a.rate += (rate - a.rate) * ease(dt, 6);
      a.pitch += (atan2(vy[i], hypot(vx[i], vz[i])) - a.pitch) * e;
      a.roll = clamp(-a.rate * 0.16, -0.7, 0.7) + 0.16 * sin(w * 1.7);
      this.phase[i] = (this.phase[i] + dt * 6.283 * min(9, 1.6 + (v * k) / (0.62 * a.len))) % 6.2832;
      record(a, a.roll, this.phase[i], clamp(0.5 + v * 0.45, 0.5, 1.25), clamp(a.rate * 0.35, -1, 1), 0);
    }
  }
  show(n) { this.draw.show(this.list, n); }
}
