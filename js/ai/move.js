// 모든 생물이 함께 쓰는 움직임 기본기. 머리는 -X, yaw가 커지면 왼쪽으로 돈다.
import * as THREE from 'three';

export const { sin, cos, atan2, hypot, min, max, abs, PI, exp, sqrt } = Math;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v), rnd = (a, b) => a + Math.random() * (b - a), V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const wrap = (a) => a - 2 * PI * Math.floor((a + PI) / (2 * PI)), mix = (a, b, k) => a + (b - a) * k, ease = (dt, k) => 1 - exp(-dt * k);

export const body = (len, x, y, z, yaw = rnd(-PI, PI)) => ({ pos: V(x, y, z), yaw, pitch: 0, roll: 0, rate: 0, v: 0, len, extent: len, screen: V(0, 0, 2), pixels: 0, at: V(), past: [0, 1, 2].map(() => new Float64Array(10)) });

// Frontline처럼 움직임은 일정한 박자로 계산하고, 화면에는 그 사이를 이어서 보여 준다. 프레임이 들쭉날쭉해도 떨리지 않는다.
// at: 화면에 그려지는 자리. 카메라는 pos가 아니라 at을 따라간다
export function record(a, roll, phase = 0, amp = 0, bend = 0, fin = 0) {
  const p = a.past, o = p[0]; p[0] = p[1]; p[1] = p[2]; p[2] = o;
  o[0] = a.pos.x; o[1] = a.pos.y; o[2] = a.pos.z; o[3] = a.yaw; o[4] = a.pitch; o[5] = roll; o[6] = phase; o[7] = amp; o[8] = bend; o[9] = fin;
}
const round = (v) => v - 2 * PI * Math.floor(v / (2 * PI)), now = new Float64Array(10);
export function between(a, n) {
  const [p, q, r] = a.past, u = (1 - n) * (1 - n) * 0.5, w = n * n * 0.5;
  for (let i = 0; i < 10; i++) {
    let b = p[i] - q[i], c = r[i] - q[i];
    if (i === 3 || i === 5) { b = wrap(b); c = wrap(c); } else if (i === 6) { b = -round(-b); c = round(c); } // 각도는 가까운 쪽으로, 박자는 앞으로만
    now[i] = q[i] + b * u + c * w;
  }
  a.at.set(now[0], now[1], now[2]);
  return now;
}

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

// n마리를 most마리 이하의 무리로 고르게 나눈다. 외톨이가 남지 않는다
export const share = (n, most) => { const k = Math.ceil(n / most); return Array.from({ length: k }, (_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0)); };
// 무리마다 넘치는 식구를 빼서 모자란 무리로 보낸다. fresh(무리)는 새 식구, open(번호)은 새 무리를 만든다
export function regroup(groups, n, most, open, fresh) {
  const sizes = share(n, most), spare = [];
  groups.sort((a, b) => b.list.length - a.list.length);
  while (groups.length > sizes.length) spare.push(...groups.pop().list);
  groups.forEach((g, i) => spare.push(...g.list.splice(sizes[i])));
  sizes.forEach((size, i) => {
    const g = groups[i] || (groups[i] = open(i));
    while (g.list.length < size) g.list.push(spare.shift() || fresh(g, g.list.length));
  });
}

// 작은 물고기 여러 마리를 한 번에 그린다. n은 가장 많을 때의 수. 위치와 자세만 넘기면 헤엄 모양은 셰이더가 만든다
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
  return { pos: pos.array, rot: rot.array, swim: swim.array, show(list, n) {
      g.instanceCount = list.length;
      mesh.visible = list.length > 0;
      const P = this.pos, R = this.rot, S = this.swim;
      list.forEach((a, i) => {
        const v = between(a, n), j = i * 4, k = i * 3;
        P[j] = v[0]; P[j + 1] = v[1]; P[j + 2] = v[2]; P[j + 3] = a.len;
        R[k] = v[3]; R[k + 1] = v[4]; R[k + 2] = v[5];
        S[j] = v[6] % (2 * PI); S[j + 1] = v[7]; S[j + 2] = v[8]; S[j + 3] = v[9];
      });
      pos.needsUpdate = rot.needsUpdate = swim.needsUpdate = true;
    } };
}
