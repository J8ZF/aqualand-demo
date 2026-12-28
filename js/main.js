import * as THREE from 'three';
import { loadModels } from './creature.js';
import { Water } from './water.js';
import { Life, MODELS } from './life.js';
import { View, bind } from './camera.js';
import { Hall } from './hall.js';
import { count, most, ui } from './ui.js';

const $ = (id) => document.getElementById(id);
const ICON = { // Frontline과 같은 아이콘
  orbit: '<path d="M18.7 9.4c3.7 1 5.6 4.1-.7 6.4-5.7 2.1-16-.1-16-3.4 0-1.1 1-2.1 3-2.9M16.1 13.4l2.4 2.5-1.9 3.1"/><path d="M7.5 5.6L12 3l4.5 2.6v5.3L12 13.5l-4.5-2.6zM7.5 5.6L12 8.1l4.5-2.5M12 8.1v5.1" stroke-width="1.65"/>',
  free: '<rect x="2.3" y="5.5" width="13.4" height="13"/><path d="M15.7 10.1L22 6.6v10.8l-6.3-3.5"/>',
  follow: '<path d="M3 8V4h4m10 0h4v4M3 16v4h4m10 0h4v-4"/><circle cx="12" cy="9.25" r="2.5" fill="currentColor" stroke-width="1.2"/><path d="M7.7 17a4.3 3.6 0 018.6 0Z" fill="currentColor" stroke-width="1.3"/>',
  up: '<path d="M5 15l7-7 7 7"/>', down: '<path d="M5 9l7 7 7-7"/>', left: '<path d="M15.5 5L8 12l7.5 7"/>', right: '<path d="M8.5 5l7.5 7-7.5 7"/>',
};
const button = (act, icon, name) => `<button type="button" data-act="${act}" title="${name}" aria-label="${name}"><svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2">${ICON[icon]}</svg></button>`;

async function start() {
  const canvas = $('sea'), renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // 색 변환은 물 합성 단계에서 한 번에 한다
  $('cameras').innerHTML = button('camera:orbit', 'orbit', '회전') + button('camera:free', 'free', '프리캠') + button('camera:follow', 'follow', '관전');
  $('height').innerHTML = button('lift:-1', 'down', '하강') + button('lift:1', 'up', '상승');
  $('trackbar').innerHTML = button('cycle:-1', 'left', '이전 물고기') + button('cycle:1', 'right', '다음 물고기');

  const models = await loadModels(MODELS, (p) => { $('bar').style.transform = `scaleX(${p})`; });
  const water = new Water(renderer), scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(43, 1.7, 0.07, 300), life = new Life(models, scene, water.u, most), hall = new Hall(renderer);
  let place = 'sea'; // sea 바다, hall 전시장, shop 상점(바다가 뒤에 비친다)
  water.snowScene.add(life.splash.mesh);
  const view = new View(camera, () => {
    for (const b of $('cameras').children) { const on = b.dataset.act === `camera:${view.mode}`; b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); }
    $('pilot').hidden = view.mode !== 'free';
    $('trackbar').hidden = view.mode !== 'follow';
  });
  let ratio = Math.min(devicePixelRatio || 1, 2), slow = 0, fast = 0, last = 0, time = 0;
  let best = ratio, raised = false; // 한 번 올렸다가 다시 느려지면 더는 올리지 않는다 (화질이 오락가락하지 않게)
  const size = () => {
    const w = innerWidth, h = innerHeight;
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    if (place === 'hall') hall.resize(w, h, ratio); else water.resize(Math.floor(w * ratio), Math.floor(h * ratio));
    view.resize(w, h);
  };
  const step = (dt) => {
    if (place === 'hall') { if (hall.update(dt)) hall.render(); return; }
    time += dt;
    life.update(dt);
    view.update(dt);
    life.project(camera, view.height);
    water.render(scene, camera, time, view);
  };
  size();
  view.start(life);
  view.update(0.01);
  life.settle(camera, count);
  bind(view, canvas, $('pilot'));
  // 보는 곳을 바꾼다. 안 보는 쪽은 멈추고 그림판도 비워 둔다
  const go = async (to) => {
    const was = place;
    place = to;
    view.sleep(to !== 'sea');
    $('lower').hidden = to !== 'sea';
    if (to === 'hall') water.resize(4, 4); else if (was === 'hall') hall.resize(4, 4, 1);
    if (was === 'hall' || to === 'hall') size();
    if (to === 'sea') { // 새로 꺼낸 물고기는 화면 안쪽 먼 곳에서 헤엄쳐 온다
      const f = camera.getWorldDirection(new THREE.Vector3()), q = Math.atan2(f.z, f.x) + 0.35;
      life.set(count, new THREE.Vector3(Math.cos(q) * 14, -8, Math.sin(q) * 14));
      if (view.interest && !life.all.includes(view.interest)) { view.interest = null; view.frame(); }
    }
    if (to === 'hall' && !hall.loaded) {
      $('wait').hidden = false;
      try { await hall.load(); $('lost').hidden = true; } catch (e) { console.error(e); $('lost').hidden = false; }
      $('wait').hidden = true;
    }
  };
  const menu = ui(canvas, hall, go);
  addEventListener('resize', size);
  window.aqualand = { view, life, water, hall, menu, count, renderer, step, size, setRatio: (r) => { ratio = r; size(); } };

  step(1 / 60);
  $('load').classList.add('done');
  $('lower').hidden = $('side').hidden = false;
  const loop = (now) => {
    requestAnimationFrame(loop);
    const ms = Math.min(now - last, 100);
    last = now;
    if (document.hidden) return;
    // 느리면 해상도를 낮추고, 여유가 있으면 되돌린다
    if (ms > 24 && ms < 100) { slow++; fast = 0; } else if (ms < 18) { fast++; slow = Math.max(0, slow - 0.5); }
    if (slow > 40 && ratio > 0.75) { if (raised) best = ratio * 0.85; ratio = Math.max(0.75, ratio * 0.85); slow = 0; size(); }
    if (fast > 900 && ratio < best * 0.99) { raised = true; ratio = Math.min(best, ratio * 1.1); fast = 0; size(); }
    step(Math.max(0.001, ms / 1000)); // 크기를 바꾸면 화면이 지워지므로 그리기는 맨 마지막에 한다
  };
  requestAnimationFrame((t) => { last = t; loop(t); });
}

const boot = () => start().catch((e) => { console.error(e); $('fail').hidden = false; $('bar').parentElement.hidden = true; });
if (window.claude?.hot?.ready) window.claude.hot.ready(boot); else boot();
