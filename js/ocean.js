// 물의 성질. 물, 생물, 부유물이 모두 같은 식을 쓴다.
import * as THREE from 'three';

export const SUN = new THREE.Vector3(-0.36, 0.84, 0.40).normalize(); // 물속에서 해가 있는 쪽

// EXT: 시선이 1m 갈 때마다 흐려지는 비율, DOWN: 1m 깊어질 때마다 어두워지는 비율. 붉은빛이 가장 먼저 사라진다
export const OCEAN = `
uniform vec3 uSun, uEye; uniform float uTime, uTile;
// 색은 실제 수중 사진(정어리 떼, 혹등고래)에서 잰 청록빛 남색에 맞췄다
const vec3 EXT = vec3(0.098, 0.038, 0.030);
const vec3 DOWN = vec3(0.165, 0.062, 0.050);
const vec3 SKYLIGHT = vec3(0.0011, 0.0034, 0.0064), SUNLIGHT = vec3(0.0058, 0.0086, 0.0098);
// 값이 깨졌는지(NaN, 무한대). 하나라도 새면 번짐 효과를 타고 검은 네모로 커진다
// 휴대폰 그래픽칩은 isnan을 건너뛰기도 해서 숫자의 비트를 직접 본다
bool odd(float v){ return (floatBitsToUint(v) & 0x7f800000u) == 0x7f800000u; }
bool broken(vec3 c){ return odd(c.r) || odd(c.g) || odd(c.b) || !(c.r + c.g + c.b < 1000.0); }
vec3 unit(vec3 v, vec3 other){ float d = dot(v, v); return d > 1e-8 ? v * inversesqrt(d) : other; }
// 물 밖의 해와 하늘 (구름 제외)
vec3 airSun(){ vec3 s = vec3(uSun.x * 1.333, 0.0, uSun.z * 1.333); s.y = sqrt(max(0.0, 1.0 - dot(s, s))); return s; }
vec3 airSky(vec3 d){
  float m = max(dot(d, airSun()), 0.0), h = max(d.y, 0.0);
  vec3 c = mix(vec3(0.55, 0.69, 0.77), vec3(0.060, 0.205, 0.400), 1.0 - exp(-h * 2.9));
  return c + vec3(1.0, 0.90, 0.74) * (pow(m, 5.0) * 0.14 + pow(m, 48.0) * 0.30);
}
float hg(float c, float g){ return (1.0 - g * g) / pow(max(1.0 + g * g - 2.0 * g * c, 1e-3), 1.5); }
float phase(float c){ return 0.42 + 0.30 * hg(c, 0.55) + 0.050 * hg(c, 0.86); }
// 눈에서 dy 방향으로 len 만큼 가는 동안 물이 눈으로 보내는 빛
vec3 glow(vec3 light, float depth, float dy, float len){
  vec3 k = EXT - DOWN * dy; k += (1.0 - step(1e-4, abs(k))) * 2e-4; // 0으로 나누지 않게
  return light * exp(-DOWN * depth) * (1.0 - exp(-k * len)) / k;
}`;
