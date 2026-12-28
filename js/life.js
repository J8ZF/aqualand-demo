// 생물을 모두 모아 돌린다. 종마다 움직임은 ai 폴더에 따로 있다.
import { Whale } from './ai/whale.js';
import { Pod } from './ai/dolphin.js';
import { Shoal } from './ai/sardine.js';
import { BlueTangs, Clowns, YellowTangs } from './ai/reef.js';
import { V } from './ai/move.js';
import { Splash } from './splash.js';

export const MODELS = ['Humpback', 'WhiteSidedDolphin', 'Sardine', 'YellowTang', 'BlueTang', 'Clownfish'];

const STEP = 1 / 30; // 움직임을 계산하는 박자

export class Life {
  constructor(models, scene, uniforms, sardines) {
    this.splash = new Splash(uniforms);
    this.whale = new Whale(models, scene, uniforms);
    this.pod = new Pod(models, scene, uniforms);
    this.shoal = new Shoal(models, scene, uniforms, sardines);
    this.clowns = new Clowns(models, scene, uniforms);
    this.yellows = new YellowTangs(models, scene, uniforms);
    this.blues = new BlueTangs(models, scene, uniforms);
    this.time = -3; this.rest = 0;
    this.kinds = [this.whale, this.pod, this.shoal, this.clowns, this.yellows, this.blues];
    this.danger = [...this.whale.balls, ...this.pod.list.map((a) => a.ball)]; // 작은 물고기가 피하는 것
    const some = [this.whale.a, ...this.pod.list, ...this.blues.list, ...this.yellows.list, ...this.clowns.list];
    this.live = [...some, this.shoal.list[0]]; // 관전에서 차례로 넘기는 순서
    this.all = [...some, ...this.shoal.list];
  }
  // 첫 화면을 보고 자리를 잡는다. 작은 물고기는 카메라 가까이, 고래는 떼의 뒤쪽 먼 곳
  settle(camera) {
    const f = V(), at = (d, x, y) => V(x * d * camera.aspect, y * d, -d / Math.tan((camera.fov * Math.PI) / 360)).applyQuaternion(camera.quaternion).add(camera.position), k = Math.tan((camera.fov * Math.PI) / 360);
    this.clowns.put(at(1.25 * k, 0.22, -0.42), 0.15);
    this.yellows.put(at(2.7 * k, -0.30, -0.28), 0.4);
    this.blues.put(at(3.9 * k, 0.36, 0.02), 0.6);
    camera.getWorldDirection(f);
    const w = Math.atan2(f.z, f.x), far = V().copy(camera.position).setY(0).length() + 19.5;
    this.whale.put(w + 0.42 * Math.min(1, 0.35 + camera.aspect * 0.5), Math.min(-5, Math.max(-14, camera.position.y + far * Math.tan(Math.asin(f.y) - 0.10))));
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
