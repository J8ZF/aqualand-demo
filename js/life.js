// 생물을 모두 모아 돌린다. 종마다 움직임은 ai 폴더에 따로 있다. 마릿수는 언제든 바뀐다.
import { Whales } from './ai/whale.js';
import { Dolphins } from './ai/dolphin.js';
import { Shoal } from './ai/sardine.js';
import { blues, clowns, yellows } from './ai/reef.js';
import { V } from './ai/move.js';
import { Splash } from './splash.js';

export const MODELS = ['Humpback', 'WhiteSidedDolphin', 'Sardine', 'YellowTang', 'BlueTang', 'Clownfish'];

const STEP = 1 / 30; // 움직임을 계산하는 박자

export class Life {
  // most: 종마다 가장 많을 때의 수
  constructor(models, scene, uniforms, most) {
    this.splash = new Splash(uniforms);
    this.whales = new Whales(models, scene, uniforms);
    this.dolphins = new Dolphins(models, scene, uniforms);
    this.shoal = new Shoal(models, scene, uniforms, most.sardine);
    this.kind = { whale: this.whales, dolphin: this.dolphins, blue: blues(models, scene, uniforms, most.blue), yellow: yellows(models, scene, uniforms, most.yellow), clown: clowns(models, scene, uniforms, most.clown), sardine: this.shoal };
    this.kinds = Object.values(this.kind);
    this.time = -3; this.rest = 0; this.count = {};
    this.live = []; this.all = []; this.danger = [];
  }
  // 종마다 마릿수를 맞춘다. from: 새 식구가 헤엄쳐 들어오는 쪽
  set(count, from) {
    for (const [k, kind] of Object.entries(this.kind)) if (this.count[k] !== count[k]) kind.set((this.count[k] = count[k]), from);
    const some = ['whale', 'dolphin', 'blue', 'yellow', 'clown'].flatMap((k) => (k === 'whale' ? this.whales.list.map((w) => w.a) : this.kind[k].list));
    this.live = [...some, ...this.shoal.list.slice(0, 1)]; // 관전에서 차례로 넘기는 순서
    this.all = [...some, ...this.shoal.list];
    this.danger = [...this.whales.balls, ...this.dolphins.balls]; // 작은 물고기가 피하는 것
  }
  // 첫 화면을 보고 자리를 잡는다. 작은 물고기는 카메라 가까이, 고래는 떼의 뒤쪽 먼 곳
  settle(camera, count) {
    const f = V(), at = (d, x, y) => V(x * d * camera.aspect, y * d, -d / Math.tan((camera.fov * Math.PI) / 360)).applyQuaternion(camera.quaternion).add(camera.position), k = Math.tan((camera.fov * Math.PI) / 360);
    this.kind.clown.put(at(1.25 * k, 0.22, -0.42), 0.15);
    this.kind.yellow.put(at(2.7 * k, -0.30, -0.28), 0.4);
    this.kind.blue.put(at(3.9 * k, 0.36, 0.02), 0.6);
    this.set(count);
    camera.getWorldDirection(f);
    const w = Math.atan2(f.z, f.x), far = V().copy(camera.position).setY(0).length() + 19.5;
    this.whales.list.forEach((a, i) => a.put(w + 0.42 * Math.min(1, 0.35 + camera.aspect * 0.5) + 0.55 * i, Math.min(-5, Math.max(-14, camera.position.y + far * Math.tan(Math.asin(f.y) - 0.10))) + (i % 2 ? 2.5 : i ? -2.5 : 0)));
    for (let i = 0; i < 90; i++) this.update(STEP);
  }
  update(dt) {
    this.rest += dt;
    while (this.rest >= STEP) { this.rest -= STEP; this.splash.time = this.time += STEP; for (const k of this.kinds) k.step(STEP, this.time, this); }
    for (const k of this.kinds) k.show(this.rest / STEP, dt);
    this.splash.update(this.time + this.rest - STEP); // 생물은 한 박자 늦게 그려지므로 물보라도 맞춘다
  }
  // 화면 어디에 얼마만 하게 보이는지 (탭해서 고르기, 관전 대상 찾기)
  project(camera, height) {
    const f = height / Math.tan((camera.fov * Math.PI) / 360) / 2;
    for (const a of this.all) {
      a.screen.copy(a.at).project(camera);
      a.pixels = (a.extent * f) / Math.max(0.01, a.at.distanceTo(camera.position));
    }
  }
}
