// 생물의 움직임. 머리는 -X, yaw가 커지면 왼쪽으로 돈다.
import * as THREE from 'three';
import { rigged, skinMaterial, Swimmer } from './creature.js';

const { sin, cos, atan2, hypot, min, max, PI, random } = Math;
const clamp = (v, a, b) => min(b, max(a, v)), rnd = (a, b) => a + random() * (b - a), V = (x, y, z) => new THREE.Vector3(x, y, z);
const wrap = (a) => a - 2 * PI * Math.floor((a + PI) / (2 * PI));

export const MODELS = ['Humpback', 'WhiteSidedDolphin', 'Sardine', 'YellowTang', 'BlueTang', 'Clownfish'];
const MID = V(0, -11, 0);
// 떼: 마릿수, 길이(m), 빠르기(m/s), 도는 힘, 흩어지는 크기, 다니는 반지름, 중심 높이
const SCHOOLS = [
  { model: 'Sardine', n: 130, len: 0.46, speed: 1.0, agility: 0.8, spread: [2.5, 1.4, 2.0], range: 3.6, y: 1.9, gap: 0.42 },
  { model: 'YellowTang', n: 5, len: 0.72, speed: 0.55, agility: 0.9, spread: [1.3, 0.7, 1.3], range: 3.0, y: -1.3, gap: 0.85 },
  { model: 'BlueTang', n: 4, len: 0.80, speed: 0.6, agility: 0.9, spread: [1.2, 0.7, 1.2], range: 3.2, y: -0.1, gap: 0.9 },
  { model: 'Clownfish', n: 3, len: 0.55, speed: 0.45, agility: 1.1, spread: [0.8, 0.5, 0.8], range: 2.4, y: -2.3, gap: 0.65 },
];

function steer(a, dx, dy, dz, agility, dt, tilt) {
  const want = clamp(wrap(atan2(dz, -dx) - a.yaw) * 2.2, -agility, agility);
  a.rate += (want - a.rate) * min(1, dt * 4);
  a.yaw += a.rate * dt;
  a.pitch += (clamp(atan2(dy, hypot(dx, dz) + 0.01), -tilt, tilt) - a.pitch) * min(1, dt * 1.6);
}
function advance(a, dist) {
  a.pos.x -= cos(a.yaw) * cos(a.pitch) * dist;
  a.pos.y += sin(a.pitch) * dist;
  a.pos.z += sin(a.yaw) * cos(a.pitch) * dist;
}
const body = (len, at) => ({ pos: at, yaw: random() * 6.28, pitch: 0, rate: 0, phase: random() * 6.28, len, extent: len, alive: true, screen: V(0, 0, 2), pixels: 0 });
const tmp = new THREE.Object3D();
tmp.rotation.order = 'YXZ';

export class Life {
  constructor(models, scene, uniforms) {
    const skin = skinMaterial(uniforms), fish = skinMaterial(uniforms, { FISH: 1 });
    const big = (model, style, len, at) => {
      const a = body(len, at);
      a.mesh = rigged(models[model], skin, len);
      a.swimmer = new Swimmer(a.mesh, style);
      scene.add(a.mesh);
      return a;
    };
    this.whale = big('Humpback', 'humpback', 9.5, MID.clone());
    this.whale.u = 6.75; // 미리 30초를 돌린 뒤 무리 뒤쪽을 옆으로 지나가는 자리
    this.pod = [0, 1, 2].map((i) => Object.assign(big('WhiteSidedDolphin', 'dolphin', 2.3, V(rnd(-6, 6), MID.y + 2 + i, rnd(-6, 6))), { goal: MID.clone(), wait: 0, pace: 1, push: 0 }));
    this.schools = SCHOOLS.map((s) => {
      const lead = Object.assign(body(s.len, V(rnd(-2, 2), MID.y + s.y, rnd(-2, 2))), { goal: MID.clone(), wait: 0 });
      const slots = [];
      for (let tries = 0, gap = s.gap; slots.length < s.n; tries++) { // 서로 겹치지 않는 자리
        const p = V(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1));
        if (p.length() > 1) continue;
        p.multiply(V(...s.spread));
        if (slots.every((q) => q.distanceTo(p) > gap)) slots.push(p); else if (tries % 400 === 399) gap *= 0.92;
      }
      const crew = slots.map((slot) => Object.assign(body(s.len, lead.pos.clone().add(slot)), { slot, pace: rnd(0.92, 1.08), scare: 0 }));
      const g = models[s.model].geometry.clone(), swim = new THREE.InstancedBufferAttribute(new Float32Array(s.n * 3), 3).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aSwim', swim);
      const mesh = new THREE.InstancedMesh(g, fish, s.n);
      mesh.frustumCulled = false;
      scene.add(mesh);
      return { s, lead, crew, mesh, swim };
    });
    this.all = [this.whale, ...this.pod, ...this.schools.flatMap((g) => g.crew)];
    this.live = [this.whale, ...this.pod, ...this.schools.slice(1).flatMap((g) => g.crew), this.schools[0].crew[0]]; // 관전에서 차례로 넘기는 순서
    for (let i = 0; i < 900; i++) this.update(1 / 30, i / 30 - 30);
  }

  // 고래 몸통(세 군데)에서 밀려나는 방향
  shy(p, out, reach) {
    const w = this.whale;
    out.set(0, 0, 0);
    for (const k of [-0.32, 0, 0.32]) {
      const dx = p.x - w.pos.x - cos(w.yaw) * k * w.len, dy = p.y - w.pos.y, dz = p.z - w.pos.z + sin(w.yaw) * k * w.len, d = hypot(dx, dy, dz) + 0.01;
      if (d < reach) out.add(tmp.position.set(dx, dy, dz).multiplyScalar(((reach - d) / reach / d) * 1.6));
    }
    for (const b of this.pod) {
      const dx = p.x - b.pos.x, dy = p.y - b.pos.y, dz = p.z - b.pos.z, d = hypot(dx, dy, dz);
      if (d > 0.01 && d < reach * 0.5) out.add(tmp.position.set(dx, dy, dz).multiplyScalar(((reach * 0.5 - d) / reach / d) * 1.6));
    }
    return out;
  }

  update(dt, time) {
    // 혹등고래: 크게 원을 그리며 돈다
    const w = this.whale, rx = 8.4, rz = 7.2, away = V(0, 0, 0);
    w.u -= (1.05 * dt) / hypot(sin(w.u) * rx, cos(w.u) * rz);
    const yaw = atan2(-cos(w.u) * rz, -sin(w.u) * rx), turn = wrap(yaw - w.yaw) / max(dt, 1e-3);
    w.rate += (clamp(turn, -0.3, 0.3) - w.rate) * min(1, dt * 2);
    w.yaw = yaw;
    const y = MID.y + sin(w.u * 0.63 + 1) * 2.4;
    w.pitch += (clamp(-cos(w.u * 0.63 + 1) * 0.63 * 2.4 / 7.8, -0.3, 0.3) - w.pitch) * min(1, dt);
    w.pos.set(cos(w.u) * rx, y, sin(w.u) * rz);
    w.swimmer.step(dt, 0.75, clamp(w.rate / 0.3, -1, 1), clamp(w.pitch * 2, -1, 1));
    this.place(w, 0.6);

    for (const a of this.pod) {
      a.wait -= dt;
      if (a.wait < 0 || a.pos.distanceTo(a.goal) < 1.6) {
        const t = random() * 6.28, r = rnd(4, 9);
        a.goal.set(cos(t) * r, clamp(MID.y + rnd(-3.5, 6.5), -30, -2.6), sin(t) * r);
        a.wait = rnd(4, 8);
        a.pace = rnd(0.8, 1.35);
      }
      this.shy(a.pos, away, 4.2);
      for (const b of this.pod) if (b !== a) { const d = a.pos.distanceTo(b.pos) + 0.01; if (d < 1.6) away.addScaledVector(tmp.position.copy(a.pos).sub(b.pos), (1.6 - d) / d); }
      const d = a.goal.distanceTo(a.pos) + 0.01;
      steer(a, (a.goal.x - a.pos.x) / d + away.x * 2, (a.goal.y - a.pos.y) / d + away.y * 2, (a.goal.z - a.pos.z) / d + away.z * 2, 0.95, dt, 0.6);
      a.push += (a.pace - a.push) * min(1, dt * 1.5);
      advance(a, 1.9 * a.push * dt);
      a.swimmer.step(dt, clamp((a.push - 0.6) * 1.1, 0.15, 1), clamp(a.rate / 0.95, -1, 1), clamp(a.pitch * 2, -1, 1));
      this.place(a, 0.4);
    }

    for (const { s, lead, crew, mesh, swim } of this.schools) {
      lead.wait -= dt;
      if (lead.wait < 0 || lead.pos.distanceTo(lead.goal) < 0.8) {
        const t = random() * 6.28, r = rnd(0.3, 1) * s.range;
        lead.goal.set(cos(t) * r, MID.y + s.y + rnd(-0.9, 0.9), sin(t) * r);
        lead.wait = rnd(5, 10);
      }
      this.shy(lead.pos, away, 4.5);
      for (const o of this.schools) if (o.lead !== lead) { const d = lead.pos.distanceTo(o.lead.pos) + 0.01; if (d < 3.4) away.addScaledVector(tmp.position.copy(lead.pos).sub(o.lead.pos), (3.4 - d) / d / 3.4); }
      steer(lead, lead.goal.x - lead.pos.x + away.x * 4, lead.goal.y - lead.pos.y + away.y * 4, lead.goal.z - lead.pos.z + away.z * 4, s.agility, dt, 0.4);
      advance(lead, s.speed * dt);
      const a = time * (s.n > 20 ? 0.22 : 0.07), ca = cos(a), sa = sin(a), k = s.len * 4.5;
      crew.forEach((f, i) => {
        const dx = lead.pos.x + f.slot.x * ca - f.slot.z * sa - f.pos.x, dy = lead.pos.y + f.slot.y + sin(time * 0.6 + f.phase * 0.01 + i) * 0.08 - f.pos.y, dz = lead.pos.z + f.slot.x * sa + f.slot.z * ca - f.pos.z, d = hypot(dx, dy, dz);
        this.shy(f.pos, away, 3.2);
        const fear = min(1, away.length());
        f.scare += (fear - f.scare) * min(1, dt * 3);
        steer(f, -cos(lead.yaw) * k + dx + away.x * 5, dy * 0.8 + away.y * 4, sin(lead.yaw) * k + dz + away.z * 5, 2.4 + 2 * f.scare, dt, 0.5);
        const v = s.speed * f.pace * (0.72 + min(1.3, (d * 0.5) / (s.len * 3)) * 0.8 + f.scare * 1.4);
        advance(f, v * dt);
        const kick = clamp(v / s.speed - 0.7, 0, 1.4);
        f.phase += dt * (6 + 8 * kick) * (0.4 / s.len) ** 0.4;
        tmp.position.copy(f.pos);
        tmp.rotation.set(-f.rate * 0.12, f.yaw, -f.pitch);
        tmp.scale.setScalar(s.len);
        tmp.updateMatrix();
        mesh.setMatrixAt(i, tmp.matrix);
        swim.setXYZ(i, f.phase, 0.6 + 0.5 * kick, clamp(f.rate / 1.8, -1, 1));
      });
      mesh.instanceMatrix.needsUpdate = swim.needsUpdate = true;
    }
  }
  place(a, roll) {
    a.mesh.position.copy(a.pos);
    a.mesh.rotation.set(-a.rate * roll, a.yaw, -a.pitch);
  }
  // 화면 어디에 얼마만 하게 보이는지 (탭해서 고르기, 관전 대상 찾기)
  project(camera, height) {
    const f = height / Math.tan((camera.fov * PI) / 360) / 2;
    for (const a of this.all) {
      a.screen.copy(a.pos).project(camera);
      a.pixels = (a.extent * f) / max(0.01, a.pos.distanceTo(camera.position));
    }
  }
}
