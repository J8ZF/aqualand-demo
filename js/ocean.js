// 물의 성질. 물, 생물, 부유물이 모두 같은 식을 쓴다.
import * as THREE from 'three';

export const SUN = new THREE.Vector3(-0.36, 0.84, 0.40).normalize(); // 물속에서 해가 있는 쪽

// EXT: 시선이 1m 갈 때마다 흐려지는 비율, DOWN: 1m 깊어질 때마다 어두워지는 비율. 붉은빛이 가장 먼저 사라진다
export const OCEAN = `
uniform vec3 uSun, uEye; uniform float uTime, uTile;
const vec3 EXT = vec3(0.088, 0.032, 0.025);
const vec3 DOWN = vec3(0.150, 0.066, 0.044);
const vec3 SKYLIGHT = vec3(0.0009, 0.0046, 0.0083), SUNLIGHT = vec3(0.0027, 0.0086, 0.0122);
float hg(float c, float g){ return (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * c, 1.5); }
float phase(float c){ return 0.42 + 0.30 * hg(c, 0.55) + 0.050 * hg(c, 0.86); }
// 눈에서 dy 방향으로 len 만큼 가는 동안 물이 눈으로 보내는 빛
vec3 glow(vec3 light, float depth, float dy, float len){
  vec3 k = EXT - DOWN * dy;
  return light * exp(-DOWN * depth) * (1.0 - exp(-k * len)) / k;
}`;
