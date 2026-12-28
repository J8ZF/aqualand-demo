// 모든 생물이 함께 쓰는 움직임 기본기. 머리는 -X, yaw가 커지면 왼쪽으로 돈다.
import * as THREE from 'three';

export const { sin, cos, atan2, hypot, min, max, abs, PI, exp, sqrt } = Math;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), rnd = (a, b) => a + Math.random() * (b - a), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const wrap = (a) => a - 2 * PI * Math.floor((a + PI) / (2 * PI)), mix = (a, b, k) => a + (b - a) * k, ease = (dt, k) => 1 - exp(-dt * k);

export const body = (len, x, y, z, yaw = rnd(-PI, PI)) => ({ pos: V(x, y, z), yaw, pitch: 0, roll: 0, rate: 0, v: 0, len, extent: len, screen: V(0, 0, 2), pixels: 0 });

// 방향 (dx, dy, dz)로 몸을 튼다. rate: 초당 도는 한계, tilt: 위아래 한계, resp: 반응 빠르기
export function steer(a, dx, dy, dz, rate, tilt, resp, dt) {
  const want = clamp(wrap(atan2(dz, -dx) - a.yaw) * resp, -rate, rate);
  a.rate += (want - a.rate) * ease(dt, resp * 1.8);
  a.yaw = wrap(a.yaw + a.rate * dt);
  a.pitch += clamp(clamp(atan2(dy, hypot(dx, dz) + 1e-4), -tilt, tilt) - a.pitch, -rate * dt * 1.4, rate * dt * 1.4) * min(1, resp);
}
export function advance(a, dt) {
  const c = cos(a.pitch) * a.v * dt;
  a.pos.x -= cos(a.yaw) * c;
  a.pos.y += sin(a.pitch) * a.v * dt;
  a.pos.z += sin(a.yaw) * c;
}
export const ahead = (a, d, out) => out.set(a.pos.x - cos(a.yaw) * cos(a.pitch) * d, a.pos.y + sin(a.pitch) * d, a.pos.z + sin(a.yaw) * cos(a.pitch) * d);

// 큰 동물의 몸통을 공 몇 개로 보고, 가까우면 밀려나는 방향을 out에 더한다. 가장 가까운 정도(0~1)를 돌려준다
export function shy(p, threats, reach, out) {
  let near = 0;
  for (const t of threats) {
    const dx = p.x - t.x, dy = p.y - t.y, dz = p.z - t.z, r = reach + t.r, d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > r * r) continue;
    const d = sqrt(d2) + 1e-4, k = 1 - max(0, d - t.r) / reach;
    out.x += (dx / d) * k; out.y += (dy / d) * k; out.z += (dz / d) * k;
    if (k > near) near = k;
  }
  return near;
}

// 작은 물고기 여러 마리를 한 번에 그린다. 위치와 자세만 넘기면 헤엄 모양은 셰이더가 만든다
export function flock(geometry, material, n, scene) {
  const g = new THREE.InstancedBufferGeometry(), at = (k) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * k), k).setUsage(THREE.DynamicDrawUsage); return a; };
  g.setIndex(geometry.index);
  for (const k of ['position', 'normal', 'color', 'aFin']) g.setAttribute(k, geometry.getAttribute(k));
  const pos = at(4), rot = at(3), swim = at(4);
  g.setAttribute('iPos', pos); g.setAttribute('iRot', rot); g.setAttribute('iSwim', swim);
  g.instanceCount = n;
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  return { pos: pos.array, rot: rot.array, swim: swim.array, flush: () => { pos.needsUpdate = rot.needsUpdate = swim.needsUpdate = true; },
    put(i, a, phase, amp, bend, fin) {
      this.pos.set([a.pos.x, a.pos.y, a.pos.z, a.len], i * 4);
      this.rot.set([a.yaw, a.pitch, a.roll], i * 3);
      this.swim.set([phase, amp, bend, fin], i * 4);
    } };
}
