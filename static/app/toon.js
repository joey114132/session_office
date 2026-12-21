// 툰 셰이딩: 명암을 세 단계로 끊는 램프 하나를 모든 재질이 같이 쓴다. 일꾼에는 굵은 외곽선을 두른다
import * as THREE from '/static/vendor/three.module.min.js';
import { mergeGeometries, mergeVertices } from '/static/vendor/BufferGeometryUtils.js';

// 램프 8칸: 빛을 등진 면 넷(그늘), 스치는 면 하나, 중간 톤 둘, 정면 하나. 중간 톤이 가장 넓고 그늘과의 단차가 커야 폰 크기에서도 끊긴 명암으로 읽힌다
const ramp = new THREE.DataTexture(new Uint8Array([92, 92, 92, 92, 142, 208, 208, 255]), 8, 1, THREE.RedFormat);
ramp.minFilter = ramp.magFilter = THREE.NearestFilter; ramp.generateMipmaps = false; ramp.needsUpdate = true;

export const toonMat = (o = {}) => new THREE.MeshToonMaterial({ gradientMap: ramp, ...o });

const KEEP = ['color', 'map', 'emissive', 'emissiveMap', 'emissiveIntensity', 'transparent', 'opacity', 'side', 'vertexColors', 'alphaTest', 'depthWrite', 'visible'];
function toon(m) {
  if (!m || (!m.isMeshStandardMaterial && !m.isMeshLambertMaterial)) return m;   // Basic(빛 안 받는 표시)과 이미 툰인 것은 그대로
  const o = {}; for (const k of KEEP) if (m[k] !== undefined) o[k] = m[k];
  const t = toonMat(o); t.name = m.name; return t;
}
// 불러온 모델의 재질을 통째로 바꾼다. 같은 재질을 같이 쓰던 메시는 바꾼 뒤에도 같이 쓴다(묶어 그리기가 재질 단위라서)
export function toonScene(root) {
  const memo = new Map(), one = m => { let t = memo.get(m.uuid); if (!t) memo.set(m.uuid, t = toon(m)); return t; };
  root.traverse(n => { if (n.isMesh) n.material = Array.isArray(n.material) ? n.material.map(one) : one(n.material); });
  return root;
}

// 굵은 외곽선(사용자 2026-12-06: "edge 좀더 볼드하게"): 모델을 법선 방향으로 조금 부풀려 뒷면만 어두운 단색으로 그린다.
// 그리기 횟수를 아끼려고 몸은 다섯 조각을 한 덩어리로 합쳐 한 번에 그리고, 머리카락과 모자와 도구처럼 큰 것에만 붙인다(얼굴, 안경, 볼터치는 뺀다)
export const ink = new THREE.MeshBasicMaterial({ color: 0x1c1016, side: THREE.BackSide }); ink.name = 'Ink';
// 선 굵기는 화면 기준으로 맞춘다: 고정 굵기는 멀리서 가늘고 확대하면 뚱뚱했다(Codex 2026-12-06). office.applyCam 이 확대율로 갱신한다
export const inkW = { value: 0.016 };
ink.onBeforeCompile = sh => { sh.uniforms.uInk = inkW; sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed += normalize(normal) * uInk;').replace('void main() {', 'uniform float uInk;\nvoid main() {'); };
ink.customProgramCacheKey = () => 'ink2';
// 가구 선은 사람보다 가늘게(Codex 2026-12-07: 책상과 화이트보드가 두 번 그은 것처럼 보였다). 같은 셰이더에 굵기만 따로 준다
export const inkPW = { value: 0.01 };
const inkProp = ink.clone(); inkProp.onBeforeCompile = sh => { ink.onBeforeCompile(sh); sh.uniforms.uInk = inkPW; }; inkProp.customProgramCacheKey = () => 'ink2p';
const bare = (g, keys) => { const o = new THREE.BufferGeometry(); for (const k of keys) if (g.attributes[k]) o.setAttribute(k, g.attributes[k]); if (g.index) o.setIndex(g.index); return o; };
const tris = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
// 캐릭터 외곽선은 시선 방향으로 몇 선 굵기만큼 밀어 그린다: 몸통 표면 바로 앞에 붙은 선(팔다리 뿌리 고리, 다리 윗선)은 몸통에 가려지고
// 배경이나 멀리 있는 몸 앞의 실루엣은 남는다(사용자 2026-12-21 "no seam ... on the body parts")
const inkChar = ink.clone(); inkChar.onBeforeCompile = sh => { ink.onBeforeCompile(sh); sh.vertexShader = sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\ngl_Position = projectionMatrix * (mvPosition - vec4(0.0, 0.0, uInk * INK_PUSH * inkP * length(modelViewMatrix[0].xyz), 0.0));').replace('uniform float uInk;', 'uniform float uInk;\nattribute float inkP;\n#define INK_PUSH 4.0'); }; inkChar.customProgramCacheKey = () => 'ink2c';
// 몸통(Spine, Hips)은 늘 민다. 머리와 팔다리는 몸통에 가까운 꼭짓점만 민다: 목선과 팔다리 뿌리 고리는 사라지고
// 팔다리 선, 뿔, 귀, 갓 가장자리 선은 선명하게 남는다(사용자 2026-12-21 "팔 다리 edge line들은 선명하게", Codex: 뿔과 귀 선이 같이 사라졌다)
function pushMask(g, skel) {
  const p = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, n = p.count, k = new Float32Array(n), torso = new Uint8Array(n), head = new Uint8Array(n), pts = [];
  for (let i = 0; i < n; i++) { let b = 0; for (let j = 1; j < 4; j++) if (sw.getComponent(i, j) > sw.getComponent(i, b)) b = j;
    const nm = skel.bones[si.getComponent(i, b)].name; head[i] = /Head/.test(nm) ? 1 : 0; torso[i] = head[i] || /Arm|Hand|Leg|Foot/.test(nm) ? 0 : 1; if (torso[i]) { k[i] = 1; pts.push(p.getX(i), p.getY(i), p.getZ(i)); } }
  const s = Math.cbrt(new THREE.Box3().setFromBufferAttribute(p).getSize(new THREE.Vector3()).toArray().reduce((a, c) => a * c)), T = 0.05 * s;   // 팔다리는 0.7 T: 넓히면 몸 앞 팔 선까지 흐려지고 좁히면 다리 윗선이 돌아왔다
  for (let i = 0; i < n; i++) { if (torso[i]) continue; const t = head[i] ? T : 0.7 * T, x = p.getX(i), y = p.getY(i), z = p.getZ(i); let d = Infinity;
    for (let j = 0; j < pts.length; j += 3) { const dx = pts[j] - x, dy = pts[j + 1] - y, dz = pts[j + 2] - z, q = dx * dx + dy * dy + dz * dz; if (q < d) d = q; }
    k[i] = 1 - THREE.MathUtils.smoothstep(Math.sqrt(d), t, 2 * t); }
  g.setAttribute('inkP', new THREE.BufferAttribute(k, 1)); return g;
}
export function inkWorker(root) {
  const skinned = [], rigid = [], chars = [];
  root.traverse(n => { if (n.isSkinnedMesh) { if (/^Char_/.test(n.name)) chars.push(n); else if (!/^Face_/.test(n.name)) skinned.push(n); } else if (n.isMesh && tris(n.geometry) >= 300 && !/^(Face_|Blush|Freckles|Glasses|Beard|Mustache)/.test(n.name) && !/^(Face_|Glasses)/.test(n.parent.name)) rigid.push(n); });
  const body = skinned.filter(n => n.skeleton === (skinned[0] && skinned[0].skeleton));
  if (body.length) { const g = mergeGeometries(body.map(n => bare(n.geometry, ['position', 'normal', 'skinIndex', 'skinWeight'])), false);
    if (g) { const m = new THREE.SkinnedMesh(g, ink); m.name = 'Ink_Body'; m.userData.ink = true; m.bind(body[0].skeleton, body[0].bindMatrix); body[0].parent.add(m); } }
  // 피규어 캐릭터는 한 번에 하나만 보이므로 외곽선도 저마다 자식으로 달아 같이 켜고 끈다
  for (const n of chars) { const m = new THREE.SkinnedMesh(pushMask(bare(n.geometry, ['position', 'normal', 'skinIndex', 'skinWeight']), n.skeleton), inkChar); m.name = 'Ink_Char'; m.userData.ink = true; m.bind(n.skeleton, n.bindMatrix); n.add(m); }
  for (const n of rigid) { const m = new THREE.Mesh(n.geometry, ink); m.name = 'Ink'; m.userData.ink = true; n.add(m); }
  return root;
}

// 가구 외곽선: 놓인 가구 전부의 위치만 모아 한 덩어리로 만들고(그리기 한 번), 겹친 꼭짓점을 붙여 법선을 다시 구한다.
// 가구는 모서리마다 법선이 갈라져 있어서 그대로 부풀리면 모서리에서 외곽선이 끊긴다
export function inkStatic(g, props) {
  g.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), geos = [];
  for (const p of props) p.traverse(o => { if (!o.isMesh || Array.isArray(o.material) || o.material.transparent || o.material.name === 'Screen') return;
    const ge = bare(o.geometry, ['position']).clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); geos.push(ge.index ? ge.toNonIndexed() : ge); });
  if (!geos.length) return null;
  const hull = mergeVertices(mergeGeometries(geos, false)); hull.computeVertexNormals(); geos.forEach(x => x.dispose());
  const m = new THREE.Mesh(hull, inkProp); m.name = 'Ink_Room'; m.userData.ink = true; g.add(m); return m;
}
// 각진 도형(상자)의 외곽선용: 모서리에서 갈라진 법선을 붙여 선이 끊기지 않게 한다
export const hullGeo = g => { const h = mergeVertices(bare(g, ['position'])); h.computeVertexNormals(); return h; };
