// 사이드패널(바다, 인벤토리, 상점)과 전시장 조작. 몇 마리를 바다에 꺼내 둘지도 여기서 정하고 기억한다.
const { min, max, hypot, round } = Math, $ = (id) => document.getElementById(id);

// own: 가진 수 (상점이 생기면 늘어난다), school: 한 무리의 수
export const KIND = {
  whale: { name: '혹등고래', size: '14 m', own: 3, sea: 1 },
  dolphin: { name: '낫돌고래', size: '2.3 m', own: 12, sea: 4 },
  sardine: { name: '정어리', size: '20 cm', own: 2400, sea: min(innerWidth, innerHeight) < 600 ? 1300 : 2000, school: 200 },
  blue: { name: '블루탱', size: '26 cm', own: 24, sea: 6, school: 8 },
  yellow: { name: '옐로탱', size: '18 cm', own: 21, sea: 5, school: 7 },
  clown: { name: '흰동가리', size: '9 cm', own: 12, sea: 3, school: 4 },
};
const KEYS = Object.keys(KIND), SAVE = 'aqualand';
export const most = Object.fromEntries(KEYS.map((k) => [k, KIND[k].own]));
export const count = Object.fromEntries(KEYS.map((k) => [k, KIND[k].sea]));
try { const old = JSON.parse(localStorage.getItem(SAVE))?.sea || {}; for (const k of KEYS) if (Number.isInteger(old[k])) count[k] = min(max(old[k], 0), most[k]); } catch {}

const icon = (d) => `<svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const ICON = {
  sea: '<path d="M2.5 8.5c2.4 0 2.4-2 4.8-2s2.3 2 4.7 2 2.4-2 4.7-2 2.4 2 4.8 2M2.5 13.5c2.4 0 2.4-2 4.8-2s2.3 2 4.7 2 2.4-2 4.7-2 2.4 2 4.8 2M2.5 18.5c2.4 0 2.4-2 4.8-2s2.3 2 4.7 2 2.4-2 4.7-2 2.4 2 4.8 2"/>',
  hall: '<path d="M6.5 13.5V7a5.5 4.5 0 0111 0v6.5M4.5 13.5h15M6 13.5V21h12v-7.5"/><path d="M9.2 10c1.6-1.7 3.4-1.7 4.9 0-1.5 1.7-3.3 1.7-4.9 0zM14.1 10l1.5-1.2v2.4z" stroke-width="1.3"/>',
  shop: '<path d="M5 8.5h14L20 21H4zM8.5 11V7a3.5 3.5 0 017 0v4"/>',
  left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>', minus: '<path d="M5 12h14"/>', plus: '<path d="M5 12h14M12 5v14"/>',
};
const comma = (n) => n.toLocaleString('ko-KR');

// go(곳): 화면을 바꾼다. main.js가 넘겨준다
export function ui(canvas, hall, go) {
  const side = $('side'), card = $('card'), many = $('many');
  let place = 'sea', spot = null;
  side.innerHTML = `<button id="grip" type="button" data-go="panel" aria-expanded="false" aria-label="메뉴">${icon(ICON.left)}</button><nav aria-label="메뉴">${[['sea', '바다'], ['hall', '인벤토리'], ['shop', '상점']].map(([k, t]) => `<button type="button" data-go="${k}">${icon(ICON[k])}<span>${t}</span></button>`).join('')}</nav>`;
  for (const b of card.querySelectorAll('[data-icon]')) b.innerHTML = icon(ICON[b.dataset.icon]);
  const open = (on) => { side.classList.toggle('open', on); $('grip').setAttribute('aria-expanded', on); side.lastElementChild.inert = !on; };
  const mark = () => { for (const b of side.lastElementChild.children) { const on = b.dataset.go === place; b.classList.toggle('active', on); on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'); } };

  // 카드: 고른 전시물의 이름과 꺼낸 수
  const fill = (typing) => {
    const k = KIND[spot];
    card.classList.toggle('whole', !k);
    $('name').textContent = k ? k.name : '전시장';
    $('real').textContent = k ? k.size : '';
    if (!k) return;
    if (!typing) many.value = count[spot];
    $('own').textContent = `/ ${comma(k.own)}`;
    many.style.width = `${max(2, String(count[spot]).length) + 0.6}ch`;
    $('school').hidden = !k.school;
    if (k.school) $('unit').textContent = `무리 ${k.school}마리`;
    for (const b of card.querySelectorAll('[data-go^="step"]')) { const d = b.dataset.go.split(':')[1]; b.disabled = d.startsWith('-') ? count[spot] <= 0 : count[spot] >= k.own; }
  };
  const put = (n, typing) => {
    count[spot] = min(max(n | 0, 0), KIND[spot].own);
    try { localStorage.setItem(SAVE, JSON.stringify({ sea: count })); } catch {}
    fill(typing);
  };
  const show = (k, now) => {
    spot = k;
    many.blur();
    fill();
    hall.foot = innerWidth < innerHeight || innerHeight > 610 ? card.offsetHeight + 24 : 0; // 낮은 가로 화면에서는 카드가 왼쪽 구석에 있다
    hall.see(k, now);
  };
  const next = (d) => { const all = [null, ...KEYS]; show(all[(all.indexOf(spot) + d + all.length) % all.length]); };
  const move = async (to) => {
    open(false);
    if (to === place) return to === 'hall' ? show(null) : undefined;
    place = to;
    mark();
    document.body.classList.toggle('white', to === 'hall');
    $('shop').hidden = to !== 'shop';
    card.hidden = to !== 'hall';
    many.blur();
    if (to === 'hall') show(null, true);
    await go(to);
  };

  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('button[data-go]');
    if (!b) return;
    const [what, d] = b.dataset.go.split(':');
    if (what === 'panel') open(!side.classList.contains('open'));
    else if (what === 'show') next(Number(d));
    else if (what === 'step') { const k = KIND[spot]; put(count[spot] + (d.endsWith('school') ? k.school * (d[0] === '-' ? -1 : 1) : Number(d))); }
    else move(what);
    if (e.detail !== 0) b.blur();
  });
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('#side')) open(false); });

  // 직접 입력
  many.addEventListener('focus', () => many.select());
  many.addEventListener('input', () => { const t = many.value.replace(/\D/g, '').slice(0, 5), n = min(Number(t), KIND[spot].own); if (many.value !== t || Number(t) !== n) many.value = t && n; put(n, true); });
  many.addEventListener('blur', () => fill());
  many.addEventListener('keydown', (e) => { if (e.key === 'Enter') many.blur(); });
  window.visualViewport?.addEventListener('resize', () => { const v = window.visualViewport, up = innerHeight - v.height - v.offsetTop; card.style.translate = up > 60 ? `0 ${-round(up)}px` : ''; }); // 자판에 가리지 않게

  // 전시장에서 돌려 보기, 벌려서 확대, 눌러서 고르기
  const fingers = new Map();
  canvas.addEventListener('pointerdown', (e) => {
    if (place !== 'hall' || fingers.size > 1) return;
    many.blur();
    canvas.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, at: performance.now() });
    if (fingers.size > 1) for (const f of fingers.values()) f.moved = true;
    hall.held = true;
  });
  canvas.addEventListener('pointermove', (e) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    if (!f.moved && hypot(e.clientX - f.ox, e.clientY - f.oy) < 5) return;
    f.moved = true;
    if (fingers.size === 2) { const o = [...fingers.values()].find((q) => q !== f), a = hypot(o.x - f.x, o.y - f.y), b = hypot(o.x - e.clientX, o.y - e.clientY); if (a > 6 && b > 6) hall.zoom(min(max(a / b, 0.6), 1.6)); }
    else hall.turn(e.clientX - f.x, e.clientY - f.y);
    f.x = e.clientX; f.y = e.clientY;
  });
  for (const k of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(k, (e) => {
    const f = fingers.get(e.pointerId);
    fingers.delete(e.pointerId);
    hall.held = fingers.size > 0;
    if (k === 'pointerup' && f && !f.moved && performance.now() - f.at < 600) { const s = hall.pick(e.clientX, e.clientY); if (s !== spot) show(s); }
  });
  canvas.addEventListener('wheel', (e) => { if (place === 'hall') { e.preventDefault(); hall.zoom(Math.exp(min(max(e.deltaY * 0.0011, -0.6), 0.6))); } }, { passive: false });
  document.addEventListener('keydown', (e) => {
    if (e.target === many || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'Escape' && side.classList.contains('open')) return open(false);
    if (place !== 'hall') return;
    if (e.code === 'ArrowLeft') next(-1); else if (e.code === 'ArrowRight') next(1); else if (e.code === 'Escape') show(null);
  });
  addEventListener('resize', () => { if (place === 'hall') show(spot, true); });
  open(false);
  mark();
  return { move, show, put, get place() { return place; }, get spot() { return spot; } };
}
