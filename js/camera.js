// Frontline의 카메라 3개(회전, 프리캠, 관전)와 조작을 그대로 옮긴 것. 상수와 감쇠, 입력 방식이 같다.
// 다른 점: 유닛 대신 생물을 따라간다. 각도는 사용자가 돌릴 때만 바뀐다. 카메라가 생물을 뚫고 지나가도 그대로 둔다.
import * as THREE from 'three';

const clamp = (i, t, e) => (i < t ? t : i > e ? e : i), lerp = (i, t, e) => i + (t - i) * e, TAU = Math.PI * 2;
const wrap = (i) => ((i = (i + Math.PI) % TAU), (i < 0 ? i + TAU : i) - Math.PI);
const FEEL = 0.8; // 끌어서 돌리는 감도. 1이면 Frontline 원본과 같다 (사용자 요청으로 20% 둔하게)
const ROOF = 40, FLOOR = -60, SIDE = 60, MOST = 60, V = () => new THREE.Vector3();
const dirv = V(), fwd = V(), lag = V();

// 점들이 화면에 꼭 맞는 거리와 중심
function fit(p, az, el, n, r) {
  const s = Math.sin(az), a = Math.cos(az), o = Math.sin(el), l = Math.cos(el);
  let f = -1 / 0, c = f, u = f, d = f;
  for (let i = 0; i < p.length; i += 3) {
    const v = p[i], x = p[i + 1], y = p[i + 2], b = s * v + a * y, P = (a * v - s * y) / n, L = (l * x - o * b) / r, M = l * b + o * x;
    f = Math.max(f, M - P); c = Math.max(c, M + P); d = Math.max(d, M - L); u = Math.max(u, M + L);
  }
  const w = (c - f) * n * 0.5, h = (u - d) * r * 0.5;
  return { az, el, range: 0.5 * Math.max(c + f, u + d), x: a * w - s * o * h, y: l * h, z: -s * w - a * o * h };
}

export class View {
  constructor(camera, onchange) {
    Object.assign(this, { camera, onchange, mode: 'orbit', target: V(), goal: V(), position: V(), keys: new Set(), stick: { x: 0, z: 0, y: 0 }, interest: null, distance: 30, freeSpeed: 3, focus: 12, nearest: 12 });
  }
  start(life) { this.life = life; this.frame(true); }
  resize(t, e) {
    this.width = t; this.height = e;
    this.camera.aspect = t / e;
    this.camera.fov = clamp(54 - (t / e - 0.6) * 9.5, 38, 55);
    if (this.life && !this.user) this.frame(true);
  }
  // 전체 보기. 손대기 전에는 이 구도로 시작한다
  frame(now = false) {
    this.user = false; this.mode = 'orbit'; this.interest = null;
    const c = this.camera, l = Math.tan((c.fov * Math.PI) / 360), tall = c.aspect <= 0.845, R = tall ? 2.9 : 5.0, H = tall ? 4.6 : 3.2, p = [];
    for (let i = 0; i < 12; i++) p.push(Math.cos(i * 0.5236) * R, 0, Math.sin(i * 0.5236) * R);
    p.push(0, H, 0, 0, -H, 0);
    const e = fit(p, tall ? 2.55 : 2.25, tall ? -0.40 : -0.46, c.aspect * l * 0.897, l * 0.846);
    this.az = e.az; this.el = e.el; this.range = this.overview = e.range;
    this.goal.set(e.x, e.y - (tall ? 8.6 : 8.9), e.z);
    if (now) { this.ang = this.az; this.pitch = this.el; this.distance = this.range; this.target.copy(this.goal); }
    this.onchange();
  }
  track(t, now = false) {
    if (!t) return;
    this.interest = t; this.mode = 'follow'; this.user = true;
    this.el = clamp(this.el, -0.2, 0.9);
    const n = Math.tan((this.camera.fov * Math.PI) / 360);
    this.range = clamp((t.extent * 0.884) / (n * Math.min(1.22, this.camera.aspect + 0.23)), 0.14, 21); // 9cm 물고기부터 14m 고래까지. 더 멀면 물에 가려진다
    this.goal.copy(t.at);
    if (now) { this.target.copy(this.goal); this.distance = this.range; this.ang = this.az; this.pitch = this.el; }
    this.onchange();
  }
  cycle(t) {
    const e = this.life.live, n = e.indexOf(this.interest);
    this.track(e[(n + t + e.length) % e.length]);
  }
  switch(t) {
    if (t === 'follow') {
      if (this.interest) return;
      let e = null, n = 1 / 0;
      for (const r of this.life.all) {
        const s = r.screen.z < 1 && r.screen.z >= -1 ? Math.hypot(r.screen.x, r.screen.y) / Math.min(230, r.pixels) : 1 / 0;
        if (s < n) { n = s; e = r; }
      }
      return this.track(e || this.life.live[0]);
    }
    if (this.mode === t) return t === 'orbit' ? this.frame() : undefined;
    this.user = true;
    if (t === 'free') { this.position.copy(this.camera.position); this.freeSpeed = this.pace(); }
    else if (this.mode === 'free') {
      this.camera.getWorldDirection(fwd);
      const e = Math.min(Math.max(this.distance, this.nearest), this.overview); // 빈 물에 바짝 붙지 않게 가장 가까운 생물까지의 거리로 잡는다
      this.distance = this.range = clamp(e, 0.14, Math.max(this.overview * 2, 4.5));
      this.target.copy(this.position).addScaledVector(fwd, this.distance);
      this.goal.copy(this.target);
    } else if (this.mode === 'follow') this.goal.copy(this.target);
    this.interest = null; this.mode = t; this.onchange();
  }
  orbit(t, e, touch) {
    const n = !touch && this.mode === 'free' ? 0.0046 : (touch ? 4.97 : 3.31) / Math.max(337, Math.min(this.width, this.height));
    this.turn(t * n * FEEL, e * n * FEEL);
  }
  turn(t, e) {
    this.user = true;
    const n = this.el;
    this.az -= t; this.el = clamp(n + e, -1.543, 1.544);
    this.ang -= t; this.pitch = clamp(this.pitch + this.el - n, -1.543, 1.544);
  }
  snapTurn(t) { const q = Math.PI / 4; this.turn(this.az - Math.round(this.az / q - t * 0.75) * q, 0); }
  notch(t) { if (this.mode === 'free') return; const d = this.range / 0.356; this.zoom(Math.max(0.01, 1 + (t * (5 + Math.max(1, d / 3.3 + 0.5) / 2)) / d)); }
  pan(t, e) {
    this.user = true;
    if (this.mode === 'follow') return;
    const n = Math.cos(this.az), r = Math.sin(this.az), s = ((this.mode === 'free' ? this.freeSpeed : this.distance) * Math.tan((this.camera.fov * Math.PI) / 360) * 2) / this.height, a = this.mode === 'free' ? this.position : this.goal;
    a.x -= (n * t + r * e) * s; a.z -= (n * e - r * t) * s;
    this.inside(a);
  }
  zoom(t) {
    this.user = true;
    if (this.mode === 'free') { this.camera.getWorldDirection(fwd); this.position.addScaledVector(fwd, (1 - t) * this.freeSpeed * 1.06); this.inside(this.position); return; }
    this.range = clamp(this.range * t, this.mode === 'follow' ? Math.max(0.05, this.interest.extent * 0.03) : 0.12, MOST);
  }
  // 프리캠 속도: 가까운 물체와의 거리에 비례
  pace() {
    let e = 1 / 0, big = 0;
    for (const r of this.life.all) { const d = Math.max(0, r.at.distanceTo(this.position) - r.extent * 0.45); if (d < e) { e = d; big = r.extent; } }
    this.nearest = e + big * 0.45;
    return clamp(e * 0.55 + big * 0.32, 0.12, 9);
  }
  inside(t) { t.x = clamp(t.x, -SIDE, SIDE); t.y = clamp(t.y, FLOOR, ROOF); t.z = clamp(t.z, -SIDE, SIDE); }

  update(t) {
    const s = this.camera, o = 1 - Math.exp(-t * 12.5);
    if (this.mode === 'follow') { // 27의 빠르기로 따라간다. 프레임 길이가 달라져도 뒤처지는 거리가 같도록, 대상이 움직인 만큼을 식에 넣어 푼다
      lag.copy(this.interest.at).sub(this.goal).divideScalar(27 * t);
      this.target.sub(this.goal).add(lag).multiplyScalar(Math.exp(-t * 27));
      this.goal.copy(this.interest.at);
      this.target.add(this.goal).sub(lag);
    }
    const l = (m, A) => Number(this.keys.has(m)) - Number(this.keys.has(A)), q = l('ArrowRight', 'ArrowLeft');
    let f = l('KeyD', 'KeyA'), c = l('KeyW', 'KeyS') + l('ArrowUp', 'ArrowDown');
    if (q && this.mode !== 'follow') this.turn((q * Math.min(0.1, t) * Math.PI * 2) / 3, 0);
    if (this.mode === 'free') {
      const m = this.pace();
      this.freeSpeed = Math.min(m, lerp(this.freeSpeed, m, 1 - Math.exp(-t * 5)));
      const A = 0.36 + 0.64 * Math.min(1, Math.hypot(this.stick.x, this.stick.z));
      f += this.stick.x * A; c -= this.stick.z * A;
      const v = l('KeyE', 'KeyQ') + this.stick.y, x = this.freeSpeed * t * (this.keys.has('ShiftLeft') ? 3 : 1), y = Math.cos(this.az), b = Math.sin(this.az), P = Math.cos(this.el) * c;
      this.position.x += (f * y - b * P) * x; this.position.z += (-f * b - y * P) * x; this.position.y += (v - c * Math.sin(this.el)) * x;
      this.inside(this.position);
    } else if (f || c) this.pan(-f * t * this.height * 0.623, c * t * this.height * 0.623);
    this.distance = lerp(this.distance, this.range, o);
    this.ang += wrap(this.az - this.ang) * o;
    this.pitch = lerp(this.pitch, this.el, o);
    if (this.mode !== 'follow') this.target.lerp(this.goal, o);
    if (Math.abs(this.range - this.distance) < 5e-5) this.distance = this.range;
    const h = Math.cos(this.pitch);
    dirv.set(Math.sin(this.ang) * h, Math.sin(this.pitch), Math.cos(this.ang) * h);
    if (this.mode === 'free') { s.position.copy(this.position); this.target.copy(this.position).addScaledVector(dirv, -this.distance); }
    else s.position.copy(this.target).addScaledVector(dirv, this.distance);
    s.up.set(0, 1, 0);
    s.lookAt(this.target);
    if (this.mode === 'orbit') { let e = 1 / 0; for (const r of this.life.all) e = Math.min(e, r.at.distanceToSquared(s.position)); this.nearest = Math.sqrt(e); }
    const sharp = this.mode === 'follow' ? this.distance : clamp(this.nearest, this.mode === 'orbit' ? Math.min(this.distance, 14) : 0.15, 14); // 초점 거리
    this.focus = lerp(this.focus, sharp, 1 - Math.exp(-t * 5));
    s.near = this.mode === 'free' ? 0.027 : Math.max(0.027, Math.min(1.91, this.distance * 0.00163));
    s.far = 300;
    s.updateProjectionMatrix();
    s.updateMatrixWorld(true);
  }
}

// ---------- 손가락, 마우스, 키보드 ----------
export function bind(view, canvas, pilot) {
  const pointers = new Map(), stick = pilot.querySelector('.analog'), $ = (n, f, el = document) => n.split(' ').forEach((k) => el.addEventListener(k, f));
  const END = 'pointerup pointercancel lostpointercapture';
  let pad = null, lift = null;
  const rest = () => { stick.firstElementChild.style.transform = ''; view.stick.x = view.stick.z = 0; };
  const stop = () => { pointers.clear(); view.keys.clear(); pad = null; rest(); view.stick.y = 0; };
  const act = (a) => { const [n, r] = a.split(':'); if (n === 'camera') view.switch(r); else if (n === 'cycle') view.cycle(Number(r)); else if (n === 'fit') view.frame(); };

  const pick = (t, e) => {
    let o = null, l = 1 / 0;
    for (const f of view.life.all) {
      if (f.screen.z > 1 || f.screen.z < 0) continue;
      const c = t - (f.screen.x + 1) * view.width * 0.5, u = e - (1 - f.screen.y) * view.height * 0.5, d = Math.max(17, Math.min(0.38 * view.width, f.pixels * 0.421)), p = Math.hypot(c, u), h = p / d ** 0.41;
      if (p < d && h < l) { o = f; l = h; }
    }
    if (o && view.interest !== o) view.track(o);
  };

  view.sleep = (on) => { view.asleep = on; stop(); }; // 바다가 아닌 화면에서는 조작을 받지 않는다
  $('contextmenu', (o) => { if (!o.target.matches?.('input')) o.preventDefault(); });
  $('pointerdown', (o) => {
    if (view.asleep || pointers.size > 1) return;
    canvas.setPointerCapture(o.pointerId);
    pointers.set(o.pointerId, { x: o.clientX, y: o.clientY, ox: o.clientX, oy: o.clientY, time: performance.now(), moved: o.button > 0, tap: o.button === 0 && !o.shiftKey });
    if (pointers.size > 1) for (const f of pointers.values()) f.moved = true;
  }, canvas);
  $('pointermove', (o) => {
    const l = pointers.get(o.pointerId);
    if (!l) return;
    const f = o.clientX, c = o.clientY;
    if (!l.moved && Math.hypot(f - l.ox, c - l.oy) > 4) l.moved = true;
    if (!l.moved) return;
    const u = f - l.x, d = c - l.y;
    if (pointers.size === 2) {
      const p = [...pointers.values()].find((A) => A !== l), h = Math.hypot(p.x - l.x, p.y - l.y), m = Math.hypot(p.x - f, p.y - c);
      if (h > 6 && m > 6) view.zoom(clamp(h / m, 0.6, 1.61));
      view.pan(u * 0.5, d * 0.5);
    } else if (o.pointerType === 'mouse' && !(o.buttons & 6)) view.pan(u, d);
    else view.orbit(u, d, o.pointerType !== 'mouse');
    l.x = f; l.y = c;
  }, canvas);
  $(END, (o) => {
    const l = pointers.get(o.pointerId);
    if (o.type === 'pointerup' && l && !l.moved && l.tap && performance.now() - l.time < 610) pick(o.clientX, o.clientY);
    pointers.delete(o.pointerId);
  }, canvas);
  canvas.addEventListener('wheel', (o) => { if (view.asleep) return; o.preventDefault(); view.zoom(Math.exp(clamp(o.deltaY * 0.00115, -0.68, 0.68))); }, { passive: false });

  const move = (o) => {
    if (pad !== o.pointerId) return;
    const l = stick.getBoundingClientRect(), f = l.width * 0.31;
    let c = (o.clientX - l.left - l.width / 2) / f, u = (o.clientY - l.top - l.height / 2) / f;
    const d = Math.max(1, Math.hypot(c, u));
    c /= d; u /= d;
    view.stick.x = c; view.stick.z = u;
    stick.firstElementChild.style.transform = `translate(${c * f}px,${u * f}px)`;
  };
  $('pointerdown', (o) => { pad = o.pointerId; stick.setPointerCapture(o.pointerId); move(o); }, stick);
  $('pointermove', move, stick);
  $(END, () => { pad = null; rest(); }, stick);

  $('pointerdown', (o) => {
    const l = o.target.closest?.('button[data-act^="lift:"]');
    if (l) { l.setPointerCapture(o.pointerId); view.stick.y = Number(l.dataset.act.split(':')[1]); lift = o.pointerId; }
  });
  $(END, (o) => { if (o.pointerId === lift) { view.stick.y = 0; lift = null; } });
  $('click', (o) => { const l = o.target.closest?.('button[data-act]'); if (l) { act(l.dataset.act); if (o.detail !== 0) l.blur(); } });

  $('keydown', (o) => {
    if (view.asleep) return;
    if (o.code === 'Escape') { if (view.mode !== 'orbit') view.switch('orbit'); return; }
    if (o.repeat || o.ctrlKey || o.metaKey || o.altKey) return;
    view.keys.add(o.code);
    if (o.target.matches?.('button') && (o.code === 'Space' || o.code === 'Enter')) return;
    const l = { Digit1: 'camera:orbit', Digit2: 'camera:free', Digit3: 'camera:follow', KeyF: 'fit', BracketLeft: 'cycle:-1', BracketRight: 'cycle:1' };
    if (view.mode === 'follow') Object.assign(l, { ArrowLeft: 'cycle:-1', KeyA: 'cycle:-1', ArrowRight: 'cycle:1', KeyD: 'cycle:1' });
    if (l[o.code]) act(l[o.code]);
    if (o.code === 'Equal') view.zoom(0.735);
    if (o.code === 'Minus') view.zoom(1.347);
    if (o.code === 'KeyI') view.notch(-1);
    if (o.code === 'KeyO') view.notch(1);
    if (o.code === 'Comma') view.snapTurn(-1);
    if (o.code === 'Period') view.snapTurn(1);
    if (o.code === 'PageUp') view.turn(0, Math.PI / 12);
    if (o.code === 'PageDown') view.turn(0, -Math.PI / 12);
  });
  $('keyup', (o) => view.keys.delete(o.code));
  window.addEventListener('blur', stop);
  $('visibilitychange', () => { if (document.hidden) stop(); });
}
