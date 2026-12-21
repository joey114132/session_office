// three.js 미니어처 사무실: 월드 빌드, 카메라, 길찾기, 캐릭터 행동
import * as THREE from '/static/vendor/three.module.min.js';
import { GLTFLoader } from '/static/vendor/GLTFLoader.js';
import { toonMat, toonScene, inkWorker, inkStatic, inkW, inkPW, ink } from './toon.js';
import * as SkeletonUtils from '/static/vendor/SkeletonUtils.js';
import { mergeGeometries } from '/static/vendor/BufferGeometryUtils.js';
import { standinWorker, standinOffice } from './standins.js';
import { Pet, MAX_PETS, Deux, BOT_HAND } from './pets.js';
import { Fx } from './fx.js';
import { Traffic, HORIZON } from './traffic.js';
import { lookFor, dressFor, lookSig, FIELDS, SEAT_HIDE, HAIRS, EXTRAS, SPECIES, SPECIES_PARTS, OLD_PARTS, WEAPONS } from './look.js';

export let AZ = 28 * Math.PI / 180;
export const EL = 36 * Math.PI / 180;
const TAU = Math.PI * 2, REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd = (a, b) => a + Math.random() * (b - a);
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };
const hash = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
const FWD = new THREE.Vector3(), RIGHT = new THREE.Vector3(), UP = new THREE.Vector3();
// 카메라 방위각을 바꾼다: 세로 화면에서는 방을 정면에 가깝게 봐야 깊은 방이 화면을 채운다
function setAz(a) { AZ = a; FWD.set(-Math.sin(a) * Math.cos(EL), -Math.sin(EL), -Math.cos(a) * Math.cos(EL)); RIGHT.set(Math.cos(a), 0, -Math.sin(a)); UP.crossVectors(RIGHT, FWD); }
setAz(AZ);
// 표정: 지금 하는 동작이 표정을 정한다. 목록에 없는 동작은 Neutral. 하품은 입이 동그랗게 벌어진 얼굴(Surprised)을 쓴다
const FACES = ['Neutral', 'Happy', 'Focused', 'Worried', 'Sleepy', 'Sad', 'Surprised'];
const FACE_OF = { Sit_Type: 'Neutral', Sit_Think: 'Neutral', Sit_Sleep: 'Sleepy', Sit_Slump: 'Sad', Sit_Stretch: 'Happy', Sit_Cheer: 'Happy', Wave: 'Happy', Cheer: 'Happy', Ask: 'Worried', Shrug: 'Worried', Yawn: 'Surprised', Pet: 'Happy', Carry_Coffee: 'Happy' };   // 새싹이: 찌푸린 Focused 눈은 화나 보였다(Codex 12-07)
const SEAT_Y = { desk: 0.3, sofa: 0.24, bean: 0.2 };   // 피규어는 다리가 없다시피 해서 앉을 때 몸을 의자 높이로 올린다(안 그러면 모니터에 얼굴이 가린다) // 실제 Sit 애니메이션 높이에 맞춰 조정하는 값
export const STATE_GLOW = { working: 0x4dff9a, done: 0xffc83d, question: 0xff6b88, idle: 0x5a6ca0 };

export async function loadAssets() {
  const loader = new GLTFLoader(), out = { real: {} };
  for (const k of ['worker', 'office']) {
    try { out[k] = await loader.loadAsync(`/static/models/${k}.glb`); toonScene(out[k].scene); if (k === 'worker') inkWorker(out[k].scene); else recolor(out[k].scene); out.real[k] = true; }
    catch { out[k] = k === 'worker' ? standinWorker() : standinOffice(); out.real[k] = false; }
  }
  return out;
}

// ---------- 레이아웃과 길 그래프 ----------
function layoutFor(slots, cols, dims, crop, extra = 0) {
  const cellW = dims.deskW + 0.85, cellD = dims.deskD + 1.3 + extra, rows = Math.ceil(slots / cols);
  const seatOff = dims.deskD / 2 + 0.25, accOff = seatOff + 0.62, zb = -accOff, wallZ = zb - 0.9;   // 책상 뒤(먼 쪽)에 앉아 카메라를 본다: 길은 줄마다 책상 뒤에 있다
  const xL = -2.3, xR = Math.max(cols * cellW + 0.4, 4.7);
  const zs = []; for (let r = 0; r <= rows; r++) zs.push(r * cellD - accOff);
  const L = { slots, cols, rows, cellW, cellD, seatOff, accOff, zs, xL, xR, wallZ, zEnd: zs[zs.length - 1] + 0.6, crop, extra, cx0: -0.35, cx1: Math.max(cols * cellW, 4.4) + 0.35, dims, nodes: [], adj: [], desks: [], spots: {} };
  const addNode = (x, z) => { L.nodes.push({ x, z }); L.adj.push([]); return L.nodes.length - 1; };
  const link = (a, b) => { L.adj[a].push(b); L.adj[b].push(a); };
  const rowNodes = zs.map(() => []);
  zs.forEach((z, k) => { for (let i = 0; i <= cols; i++) rowNodes[k].push({ x: i * cellW, id: addNode(i * cellW, z) }); });
  for (let k = 0; k + 1 < zs.length; k++) for (let i = 0; i <= cols; i++) link(rowNodes[k][i].id, rowNodes[k + 1][i].id);
  for (let s = 0; s < slots; s++) {
    const col = s % cols, row = Math.floor(s / cols), x = (col + 0.5) * cellW, z = row * cellD;
    const acc = addNode(x, zs[row]); rowNodes[row].push({ x, id: acc });
    L.desks.push({ x, z, seatX: x, seatZ: z - seatOff, acc, standX: x + dims.deskW / 2 + 0.2, standZ: z - seatOff + 0.05, standNode: rowNodes[row][col + 1].id });
  }
  const spot = (key, x) => { const id = addNode(x, zb); rowNodes[0].push({ x, id }); L.spots[key] = { id, x, z: zb, yaw: Math.PI }; };
  spot('shelf', 0.8); spot('coffee', 2.1); spot('cooler', 2.85); spot('board', 3.9);
  const ca = 1, cb = zs.length === 2 ? 0 : zs.length - 1;
  const stub = (key, x, k, seatX, type) => { const id = addNode(x, zs[k]); link(id, rowNodes[k][0].id);
    L.spots[key] = { id, x, z: zs[k], seatX, seatZ: zs[k], yaw: Math.PI / 2, sit: type }; };
  stub('sofa', -1.0, ca, xL + 0.5, 'sofa'); stub('bean', -0.9, cb, -1.45, 'bean');
  rowNodes.forEach(r => { r.sort((a, b) => a.x - b.x); for (let i = 0; i + 1 < r.length; i++) link(r[i].id, r[i + 1].id); });
  L.nearest = (x, z) => { let b = 0, bd = 1e9; L.nodes.forEach((n, i) => { const d = (n.x - x) ** 2 + (n.z - z) ** 2; if (d < bd) { bd = d; b = i; } }); return b; };
  L.route = (a, b, avoid = []) => { // 다익스트라: 노드 수가 150 아래라 배열로 충분. avoid: 관제가 피하라고 한 노드(목적지와 출발지는 예외)
    const n = L.nodes.length, dist = new Array(n).fill(1e9), prev = new Array(n).fill(-1), done = new Array(n).fill(false); dist[a] = 0;
    for (;;) { let u = -1; for (let i = 0; i < n; i++) if (!done[i] && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0 || dist[u] >= 1e9 || u === b) break; done[u] = true;
      for (const v of L.adj[u]) { if (v !== b && avoid.includes(v)) continue; const w = dist[u] + Math.hypot(L.nodes[u].x - L.nodes[v].x, L.nodes[u].z - L.nodes[v].z); if (w < dist[v]) { dist[v] = w; prev[v] = u; } } }
    const out = []; for (let c = b; c >= 0; c = prev[c]) { out.push(c); if (c === a) break; } return out.reverse();
  };
  return L;
}

function fitFor(L, W, H) {
  const xs = L.crop ? [L.cx0, L.cx1] : [L.xL - 0.15, L.xR], zs = [L.wallZ - 0.15, L.zEnd], ys = [-0.3, L.crop ? 1.55 : 2.1]; // 세로 화면: 책상 구역만 잡는다(소파와 벽 윗부분은 화면 밖)
  let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
  for (const x of xs) for (const z of zs) for (const y of ys) { const p = new THREE.Vector3(x, y, z), sx = p.dot(RIGHT), sy = p.dot(UP); a = Math.min(a, sx); b = Math.max(b, sx); c = Math.min(c, sy); d = Math.max(d, sy); }
  const pad = L.crop ? 6 : 14, zoom = Math.min((W - pad * 2) / (b - a), (H - pad * 2) / (d - c));
  return { zoom, cx: (a + b) / 2, cy: (c + d) / 2, w: b - a, h: d - c, fw: W, fh: H };
}

function plankTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  for (let i = 0; i < 4; i++) { const l = 52 + Math.random() * 7; g.fillStyle = `hsl(28 34% ${l}%)`; g.fillRect(0, i * 64, 256, 64);
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(0, i * 64, 256, 2); const off = (i % 2) * 128; g.fillRect(off, i * 64, 2, 64);
  }   // 나뭇결 잔선은 뺐다: 툰 톤에서는 판자 색과 이음매만 남긴 단색이 맞다
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
function radialTexture(inner = 'rgba(255,255,255,1)') {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function skyTexture() {
  const c = document.createElement('canvas'); c.width = 16; c.height = 128; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128);
  gr.addColorStop(0, '#16224d'); gr.addColorStop(0.55, '#2d4a86'); gr.addColorStop(0.85, '#e58a5b'); gr.addColorStop(1, '#ffc27a');
  g.fillStyle = gr; g.fillRect(0, 0, 16, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// 표정: 얼굴이 텍스처라 표정마다 그림 한 장을 바꿔 끼운다(blender/build_chars.py emotions). 처음 쓸 때 받는다
const EMO = { Happy: 'happy', Sleepy: 'sleep', Sad: 'cry', Worried: 'worry', Focused: 'focus' }, POKE = ['wow', 'love', 'wink', 'sad', 'happy'], ftex = new Map();   // POKE: 눌렀을 때 고르는 얼굴
function faceTex(sp, e) { const k = sp + '_' + e; let t = ftex.get(k);
  if (!t) { t = new THREE.TextureLoader().load(`/static/models/faces/${k}.png`, x => { x.userData.ok = true; }); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; ftex.set(k, t); }
  return t.userData.ok ? t : null; }

// ---------- 캐릭터 덧동작 ----------
// 캐릭터는 일꾼 뼈대에 바로 묶여 있어 걷기와 타이핑은 그대로 따른다. 여기서는 클립 위에 고개 들기와 무기 휘두르기만 얹는다
function charRig(m, sp) {
  const mesh = m.getObjectByName(sp.show[0]); if (!mesh || !mesh.isSkinnedMesh) return null;
  const f = re => mesh.skeleton.bones.find(b => re.test(b.name)), bs = [f(/^Head$/), f(/^Spine$/), f(/^UpperArm\.?R$/), f(/^LowerArm\.?R$/)]; if (bs.some(b => !b)) return null;
  const Q = () => new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), q = Q(), st = bs.map(() => ({ pre: Q(), put: Q().set(9, 9, 9, 9) })), sm = x => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
  // 믹서는 값이 바뀐 뼈만 다시 쓴다: 지난 프레임에 얹은 회전이 그대로 남아 있으면 먼저 걷어 내야 쌓이지 않는다
  const add = (i, ang) => { const b = bs[i], s = st[i]; if (b.quaternion.equals(s.put)) b.quaternion.copy(s.pre); s.pre.copy(b.quaternion); b.quaternion.multiply(q.setFromAxisAngle(X, ang)); s.put.copy(b.quaternion); };
  // sw: 무기를 휘두르는 진행도 0..1(없으면 평소). 오른팔을 들었다가 앞으로 내리치고 허리를 살짝 숙인다
  return sw => { let k = 0, hit = 0; if (sw >= 0) { k = Math.min(1, sw / 0.15, (1 - sw) / 0.25); hit = sm((sw - 0.35) / 0.2); }
    add(0, -0.3); add(1, 0.3 * hit * k); add(2, (ARM_UP + (ARM_DOWN - ARM_UP) * hit) * k); add(3, ELBOW * (1 - hit) * k); };   // 고개는 늘 카메라 쪽으로 조금 든다: 위에서 보면 숙인 얼굴이 안 보인다
}
const ARM_UP = -2.6, ARM_DOWN = -1.2, ELBOW = -0.6;

// 걷기 팔다리 줄이기(사용자 2026-12-10 "애들 팔이나 다리 움직일때 좀 이상해"): 사람 비율 걷기 클립을 짧은 팔다리의 둥근 캐릭터에 그대로 쓰니
// 팔(51°)과 다리(60°)가 몸통을 뚫고 등 뒤로 삐져나와 외곽선이 배 위에 고리로 그려졌다. 클립을 처음 쓸 때 한 번, 팔다리 키프레임을
// 그 클립 안의 평균 자세 쪽으로 당겨 흔들림을 CALM_KEEP 만큼만 남긴다. 커피를 든 걸음은 팔이 컵을 들어야 하니 다리만 줄인다
const CALM_KEEP = 0.45, calmed = new WeakSet();
// 팔 드는 동작 줄이기(사용자 2026-12-10 "기지개를 피거나 그러는게 mesh가 찢어지는 느낌"): 팔다리와 몸통이 한 덩어리 메시라 위팔이 rest 에서
// 112~148°(Sit_Stretch, Cheer, Wave, Ask), 아래팔이 118~130°(Yawn, Sit_Slump) 돌면 어깨 둘레 면이 늘어져 띠가 생긴다. 모든 클립에서 팔 회전을
// rest 기준 ARM_MAX 로 자른다(방향은 그대로). 타자 동작도 이 한도 안으로 줄어든다
const ARM_MAX = { UpperArm: 0.25, LowerArm: 0.45 };   // 2026-12-21 사용자 "팔이나 다리가 찢어지는게 어색": 0.8/1.3 에서는 팔 밑에 막이 생겼다. 0.25/0.45 에서 막이 거의 사라짐(Codex before/after)
function limitArms(c, rest) { const r = new THREE.Quaternion(), a = new THREE.Quaternion();
  for (const t of c.tracks) { const k = t.name.match(/^(UpperArm|LowerArm)([LR])\.quaternion$/), b = k && rest(k[1] + k[2]); if (!b) continue; r.copy(b.quaternion); const v = t.values;
    for (let i = 0; i < v.length; i += 4) { a.fromArray(v, i); const ang = r.angleTo(a); if (ang > ARM_MAX[k[1]]) { a.copy(r.clone().slerp(a, ARM_MAX[k[1]] / ang)); a.toArray(v, i); } } } }
function calmClip(c, rest) { if (calmed.has(c)) return; calmed.add(c); limitArms(c, rest); const name = c.name.split('|').pop(), carry = name === 'Carry_Coffee'; if (name !== 'Walk' && !carry) return;
  const re = carry ? /^(UpperLeg|LowerLeg|Foot)[LR]\.quaternion$/ : /^(UpperArm|LowerArm|UpperLeg|LowerLeg|Foot)[LR]\.quaternion$/, a = new THREE.Quaternion(), m = new THREE.Quaternion();
  for (const t of c.tracks) { if (!re.test(t.name)) continue; const v = t.values, n = v.length / 4; let x = 0, y = 0, z = 0, w = 0;
    for (let i = 0; i < n; i++) { const s = (v[i * 4] * v[0] + v[i * 4 + 1] * v[1] + v[i * 4 + 2] * v[2] + v[i * 4 + 3] * v[3]) < 0 ? -1 : 1; x += s * v[i * 4]; y += s * v[i * 4 + 1]; z += s * v[i * 4 + 2]; w += s * v[i * 4 + 3]; }
    m.set(x, y, z, w).normalize();
    for (let i = 0; i < n; i++) { a.fromArray(v, i * 4); a.copy(m.clone().slerp(a, CALM_KEEP)); a.toArray(v, i * 4); } } }

// 결투 무기(사용자 2026-12-10 "가지고 있는 그 무기로"): 손에 든 Toy_Stick 은 통짜 몸에 가려 안 보여서, 같은 geometry 와 재질을 복사해
// 결투 동안만 몸 앞에 든다. 가장 긴 축을 앞(+Z)으로 돌리고, 두 끝 중 굵은 쪽을 앞(찌르는 끝)으로 둔다. 길이 LEN, 가운데가 손 자리다
function makeSpear(w, LEN = SPEAR_LEN) {
  if (w && !w.isMesh) w = w.children.filter(c => c.isMesh).sort((a, b) => b.geometry.attributes.position.count - a.geometry.attributes.position.count)[0];   // Toy_Sword 는 재질 둘이라 Group 이다: 큰 부분(나무)만 결투 창으로 쓴다
  const g = new THREE.Group(); g.visible = false; if (!w) return g;
  const geo = w.geometry.clone(), p = geo.attributes.position, n = p.count, c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) c.add(v.fromBufferAttribute(p, i)); c.divideScalar(n); geo.translate(-c.x, -c.y, -c.z);
  const C = [0, 0, 0, 0, 0, 0, 0, 0, 0];   // 공분산의 가장 큰 고유벡터(거듭제곱법)가 막대의 긴 축
  for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, i); const a = [v.x, v.y, v.z]; for (let r = 0; r < 3; r++) for (let q = 0; q < 3; q++) C[r * 3 + q] += a[r] * a[q]; }
  let ax = new THREE.Vector3(1, 1, 1); for (let it = 0; it < 30; it++) ax.set(C[0] * ax.x + C[1] * ax.y + C[2] * ax.z, C[3] * ax.x + C[4] * ax.y + C[5] * ax.z, C[6] * ax.x + C[7] * ax.y + C[8] * ax.z).normalize();
  let lo = 0, hi = 0, wl = 0, wh = 0; const t = [];
  for (let i = 0; i < n; i++) { const d = v.fromBufferAttribute(p, i).dot(ax); t.push(d); lo = Math.min(lo, d); hi = Math.max(hi, d); }
  for (let i = 0; i < n; i++) { const r = v.fromBufferAttribute(p, i).clone().addScaledVector(ax, -t[i]).length(); if (t[i] > hi * 0.6) wh = Math.max(wh, r); if (t[i] < lo * 0.6) wl = Math.max(wl, r); }
  if (wl > wh) ax.negate();
  geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(ax, new THREE.Vector3(0, 0, 1))); geo.scale(LEN / (hi - lo), LEN / (hi - lo), LEN / (hi - lo));
  geo.computeBoundingBox(); geo.translate(0, 0, -(geo.boundingBox.min.z + geo.boundingBox.max.z) / 2);   // 길이 방향 정중앙을 손 자리로: 꼭짓점은 갈래 쪽에 몰려 있어 평균으로 맞추면 끝이 짧아진다
  const inkMat = (w.children.find(k => k.name === 'Ink') || {}).material || ink, m = new THREE.Mesh(geo, w.material); m.add(new THREE.Mesh(geo, inkMat)); g.add(m);
  return g; }
const STAB_HIT = 0.37, SPEAR_LEN = 0.75;   // 박자 안에서 창끝이 닿는 때
const ease3 = x => 1 - Math.pow(1 - x, 3), easeIO = x => x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
// 한 박자(0..1) 동안 창이 나간 정도: -0.3 까지 당겼다가 1 까지 빠르게 찌르고, 멈췄다가 0 으로 돌아온다
function stabCurve(p) { if (p < 0.25) return -0.3 * easeIO(p / 0.25); if (p < STAB_HIT) return -0.3 + 1.3 * ease3((p - 0.25) / (STAB_HIT - 0.25)); if (p < 0.5) return 1; return 1 - easeIO(Math.min(1, (p - 0.5) / 0.45)); }
// 결투 기술(사용자 2026-12-17 "격투 다양하게"): 박자마다 공격 하나. ext 창 나감, rx 창 끝 위아래(음수면 듦), ry 좌우 휘두름, hits 맞는 때들
const MOVES = ['stab', 'stab', 'lunge', 'chop', 'sweep'];
function moveCurve(m, p) {
  if (m === 'lunge') { const t = p < 0.5 ? p * 2 : (p - 0.5) * 2; return { ext: 0.85 * stabCurve(t), rx: 0, ry: 0, hits: [STAB_HIT / 2, 0.5 + STAB_HIT / 2] }; }
  if (m === 'chop' || m === 'sweep') { const a = p < 0.3 ? 0 : p < 0.42 ? ease3((p - 0.3) / 0.12) : p < 0.55 ? 1 : 1 - easeIO(Math.min(1, (p - 0.55) / 0.45)), w = p < 0.3 ? easeIO(p / 0.3) : 0;
    if (m === 'chop') return { ext: 0.6 * a, rx: p < 0.42 ? -1.2 * w - 1.2 * (1 - a) * (p >= 0.3) + 0.35 * a : 0.35 * a, ry: 0, hits: [0.4] };
    return { ext: 0.55 * a + 0.2 * w, rx: 0, ry: p < 0.3 ? 0.9 * w : p < 0.55 ? 0.9 - 1.8 * a : -0.9 * a, hits: [0.38] }; }
  return { ext: stabCurve(p), rx: 0, ry: 0, hits: [STAB_HIT] }; }
const BOT_R = 0.17;   // DEUX 로봇 기둥의 충돌 반지름(예전 사람 둘 합 0.38 에서 사람 몫을 뺀 값)
const DUEL_N = 8, DUEL_BEAT = 0.7, DUEL_GAP = 0.75, SPEAR_AT = [-0.15, 0.5, 0.1], BODY_FRONT = 0.14, BOT_FRONT = 0;   // 주고받는 횟수, 한 번의 박자(초), 결투장 가운데서 각자의 거리, 창을 드는 자리(몸 기준), 창끝이 닿는 깊이(몸 앞면은 중심에서 종별 0.19~0.32 실측, 조금 파고들게 그보다 작게)

// ---------- 캐릭터 ----------
// 재질은 메시마다 한 번만 복제해 색을 칠한다. 분야 도구(Kit)와 흰 옷(Coat) 재질은 분야가 바뀔 때마다 다시 칠해야 해서 따로 모아 둔다
function prepLook(m, look) {
  const tint = [];
  m.traverse(n => { if (!n.isMesh || n.userData.ink) return;   // 외곽선은 모두가 같이 쓰는 재질 하나라 칠하지 않는다
    let item = null; for (let p = n; p && p !== m; p = p.parent) if (look.colors[p.name]) { item = p.name; break; }
    const dark = item === 'Backpack' && /_2$/.test(n.name) ? 0.72 : 1;
    const fix = mt => { mt = mt.clone(); const k = mt.name;
      if (k === 'Kit' || k === 'Coat') tint.push({ mt, base: mt.color.clone() });
      else if (/^Char_/.test(k)) { mt.emissiveMap = mt.map; mt.emissive.setScalar(0.82); mt.color.setScalar(0.22); }
      else if (k === 'Stick') mt.color.set(SPECIES[look.species].stick);   // 평평한 그림체: 명암 단차를 약하게(줄인 메시의 법선 얼룩도 가린다)
      else if (k === 'Skin') mt.color.set(look.skin); else if (k === 'Hair') mt.color.set(look.hairColor);
      else if (k === 'Shirt' || (k === 'Pants' && !item)) mt.color.set(look.skin);   // 새싹이는 옷 없이 몸 전체가 한 색
      else if (k === 'Shoe' && !item) { const f = SPECIES[look.species].feet; if (f) mt.color.set(f); else mt.color.set(look.skin).multiplyScalar(0.82); }   // 병아리만 주황 발, 나머지는 몸보다 조금 진한 발
      else if (item && k !== 'Eye') mt.color.set(look.colors[item]).multiplyScalar(dark);
      else if (k === 'Eye' && /^Face_/.test(n.name)) mt.color.set(look.eyeColor || '#1b1f33');   // 눈동자 색도 세션마다 다르다
      else if (item && k === 'Eye') mt.color.set('#4f63ad');   // 헤드폰처럼 눈 재질을 쓰는 장식도 검정 대신 남색(얼굴의 눈은 그대로)
      return mt; };
    n.material = Array.isArray(n.material) ? n.material.map(fix) : fix(n.material);
    for (const mt of [].concat(n.material)) if (['Skin', 'Shirt', 'Pants'].includes(mt.name) && mt.emissive && !item) mt.emissive.copy(mt.color).multiplyScalar(0.22); });   // 그늘 쪽 몸이 회색으로 죽지 않게
  // 머리 크기(headScale)는 피규어에는 쓰지 않는다: 통짜 메시라 머리 뼈만 키우면 목이 찢어진다
  return tint;
}

// 검은 가구(재질 Navy)는 그림자와 뭉쳐 보였다(사용자 2026-12-06): 의자는 청록, 모니터와 기계는 밝은 회색으로 바꾼다
const P = new THREE.Vector3(), COARSE = matchMedia('(pointer: coarse)').matches || location.search.includes('phone');   // ?phone: PC 에서 폰 설정으로 재 보기
function recolor(root) { let chair = null;
  root.traverse(n => { if (!n.isMesh || Array.isArray(n.material) || n.material.name !== 'Navy') return; let c = false; for (let q = n; q; q = q.parent) if (q.name === 'Chair') c = true;
    if (c) { if (!chair) { chair = n.material.clone(); chair.name = 'Chair'; chair.color.setHex(0x3fa9a3); } n.material = chair; } else n.material.color.setHex(0xd5dae6); }); }

// 움직이지 않는 가구는 재질별로 한 덩어리로 합친다: 책상 16개 x 메시 7개를 그리면 그리기 호출이 수백 번이다
function mergeStatic(g, own) {
  g.updateMatrixWorld(true); const inv = new THREE.Matrix4().copy(g.matrixWorld).invert(), groups = new Map();
  g.traverse(o => { if (o.isMesh && !o.isSkinnedMesh && !Array.isArray(o.material) && o.material.name !== 'Screen' && !o.material.transparent) {
    const k = o.material.uuid; if (!groups.has(k)) groups.set(k, { mat: o.material, list: [] }); groups.get(k).list.push(o); } });
  for (const { mat, list } of groups.values()) {
    if (list.length < 2) continue;
    const geos = list.map(o => { const ge = o.geometry.clone(), keep = ['position', 'normal', 'uv', ...(mat.vertexColors ? ['color'] : [])];
      for (const n of Object.keys(ge.attributes)) if (!keep.includes(n)) ge.deleteAttribute(n);
      ge.morphAttributes = {}; if (!ge.attributes.normal) ge.computeVertexNormals();
      const n = ge.attributes.position.count;
      if (!ge.attributes.uv) ge.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      if (mat.vertexColors && !ge.attributes.color) ge.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
      return ge.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); });
    if (geos.some(x => !x.index) && geos.some(x => x.index)) geos.forEach((x, i) => { if (x.index) geos[i] = x.toNonIndexed(); });
    const merged = mergeGeometries(geos, false); if (!merged) continue;
    const m = new THREE.Mesh(own(merged), mat); m.castShadow = true; m.receiveShadow = false; g.add(m);
    list.forEach(o => o.parent.remove(o)); geos.forEach(x => x.dispose());
  }
}

class Agent {
  constructor(o, s) {
    this.o = o; this.pane = s.pane; this.kind = s.kind; this.mode = null; this.queue = []; this.task = null; this.desk = 0;
    this.root = new THREE.Group(); this.yaw = Math.PI; this.sitTarget = 0; this.atSeat = false; this.extraNode = -1; this.lane = 1; this.stuck = 0; this.ghost = 0; this.lx = 0; this.lz = 0;   // 모두 우측통행: 마주 오는 둘은 늘 서로 다른 쪽으로 비켜 간다
    const look = this.look = lookFor(s.pane, s.kind);
    const m = this.model = SkeletonUtils.clone(o.assets.worker.scene); m.scale.multiplyScalar(o.workerScale * look.height); this.rad = 0.9 * (SPECIES[look.species].r || 0.21) * o.workerScale * look.height;   // 충돌 반지름: 둥근 실루엣이라 조금은 겹쳐도 된다
    this.inks = []; m.traverse(n => { if (n.isMesh || n.isSkinnedMesh) { n.frustumCulled = false; n.castShadow = false; if (n.name === 'Ink' && !/^Head/.test(n.parent.parent && n.parent.parent.name)) this.inks.push(n); } });
    this.root.add(m);
    this.cup = m.getObjectByName('Cup'); this.hats = { codex: m.getObjectByName('Hat_Codex'), agy: m.getObjectByName('Hat_Agy'), phones: m.getObjectByName('Headphones') };
    [this.cup, ...Object.values(this.hats)].forEach(x => { if (x) x.visible = false; });
    m.traverse(n => { if (/^Face_/.test(n.name) && n.isSkinnedMesh) n.visible = false; });   // 얼굴 네 벌 중 이 세션의 한 벌만 쓴다
    this.faces = {}; for (const f of FACES) { const n = m.getObjectByName('Face_' + f + (look.faceStyle || '')) || m.getObjectByName('Face_' + f); if (n) { this.faces[f] = n; n.visible = f === 'Neutral'; } }
    for (const f in this.faces) this.faces[f].visible = false; this.faces = {};   // 피규어 캐릭터는 얼굴이 텍스처라 표정 메시를 쓰지 않는다
    for (const w of WEAPONS) { const n = m.getObjectByName(w); if (n) { n.visible = false; if (w === look.weapon) this.weapon = n; } } this.spear = makeSpear(this.weapon); this.root.add(this.spear); this.face = ''; this.wantFace = 'Neutral'; this.surprise = 0; this.rig = charRig(m, SPECIES[look.species]);
    this.kits = []; m.traverse(n => { if (/^Kit_[A-Za-z]+_[A-Za-z]+(_[LR])?$/.test(n.name) && !/^Kit_/.test(n.parent.name)) this.kits.push(n); });
    this.tint = prepLook(m, look); const cm = m.getObjectByName(SPECIES[look.species].show[0]); if (cm) this.charMat = cm.material;   // prepLook 이 재질을 복제한 뒤에 잡아야 표정이 화면의 재질에 끼워진다
    this.dr = null; this.field = null; this.kitNodes = []; this.dress(s.field || '');
    // 이 캐릭터가 끝까지 안 쓰는 옛 부품(얼굴 메시, 머리, 분야 도구, 다른 종족)은 떼어 낸다: 숨겨만 두면 일꾼마다 노드 340개의 행렬을 매 프레임 다시 계산한다
    { const sp = SPECIES[look.species], keep = new Set([...sp.show, ...sp.top, 'Hat_Codex', 'Hat_Agy', 'Cup', look.weapon]), dead = [];
      m.traverse(n => { if (!n.visible && !n.isBone && !keep.has(n.name)) dead.push(n); }); dead.forEach(n => n.removeFromParent()); }
    this.mixer = new THREE.AnimationMixer(m); this.acts = {};
    for (const c of o.assets.worker.animations) { calmClip(c, n => m.getObjectByName(n)); this.acts[c.name.split('|').pop().toLowerCase()] = this.mixer.clipAction(c); }
    this.curAct = null; this.curName = '';
    if (this.acts.idle) { this.acts.idle.play(); this.mixer.update(0); if (this.rig) this.rig(); } // 첫 프레임 전에 클립을 걸어 둔다: 안 그러면 기본 자세에서 컵이 1배로 보인다
    const sh = new THREE.Mesh(o.blobGeo, o.blobMat); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.012; this.shadow = sh;
    o.agentsGroup.add(this.root, sh); this.setHats();
  }
  // 분야에 맞는 겉모습: 머리, 장식, 도구 묶음을 다시 정하고 색을 칠한다. 캐릭터 모델은 다시 만들지 않는다
  dress(field) {
    if (field === this.field) return; this.field = field;
    const m = this.model, d = this.dr = dressFor(this.look, field), F = FIELDS[field], set = (n, on) => { const o = m.getObjectByName(n); if (o) o.visible = on; };
    [...HAIRS, ...EXTRAS, 'Sprout', ...SPECIES_PARTS].forEach(n => set(n, false)); set(d.hair, true); d.extras.forEach(n => set(n, true)); SPECIES[this.look.species].show.forEach(n => set(n, true));
    [...OLD_PARTS, d.hair, ...d.extras].forEach(n => set(n, false)); d.kit = ''; d.phones = false;   // 옛 몸에 맞춘 머리, 장식, 분야 도구, 헤드폰은 피규어 몸에 묻힌다
    this.kitNodes = this.kits.map(n => ({ n, on: !!d.kit && n.name.startsWith(d.kit) && !d.skip.includes(n.name) }));
    for (const { mt, base } of this.tint) { mt.color.copy(base); if (F) { if (mt.name === 'Kit') mt.color.set(F.color); else if (F.coat) mt.color.set(F.coat); } }
    this.setHats(); this.seatHide();
  }
  // 앉아 있을 때 책상을 뚫는 손 도구는 끈다(장갑은 그대로)
  seatHide() { const h = this.curName === 'Sit_Sleep' ? SEAT_HIDE.sleep : /^Sit_/.test(this.curName) ? SEAT_HIDE.type : []; for (const k of this.kitNodes) { const v = k.on && !h.includes(k.n.name); if (k.n.visible !== v) k.n.visible = v; }
    if (this.weapon) this.weapon.visible = !this.ov && !/^Sit_|^Carry_Coffee$/.test(this.curName); }   // 무기는 서 있을 때만: 앉으면 책상을 뚫고 컵을 들 때는 같은 손이다
  setHats() { const h = this.hats, d = this.dr || {}; if (h.codex) h.codex.visible = d.forced === 'Hat_Codex'; if (h.agy) h.agy.visible = d.forced === 'Hat_Agy'; if (h.phones) h.phones.visible = this.mode === 'working' && !!d.phones;
    // 머리 위 종족 장식(새싹, 버섯갓, 털뭉치, 뿔, 여우 귀)은 codex, agy 모자를 쓴 세션에서만 끈다(모자를 뚫고 나온다). 다른 머리 장식은 look.js 가 아예 고르지 않는다
    for (const n of SPECIES[this.look.species].top) { const o = this.model.getObjectByName(n); if (o) o.visible = !d.forced; } }
  has(name) { return !!this.acts[name.toLowerCase()]; }
  setFace(f) { if (f === this.face || !this.charMat) return; const e = f === 'Surprised' ? (this.poke || (this.poke = POKE[Math.random() * POKE.length | 0])) : EMO[f] || 'base', t = faceTex(this.look.species, e); if (!t) return;   // 아직 못 받은 그림이면 다음 프레임에 다시 본다
    this.charMat.map = this.charMat.emissiveMap = t; this.face = f; if (f !== 'Surprised') this.poke = null; }
  // once: 한 번만 재생하고 마지막 자세에서 멈추는 동작(환호, 기지개, 하품 같은 것)
  play(name, fade = 0.25, once = false) {
    const a = this.acts[name.toLowerCase()] || this.acts.idle; if (!a || (a === this.curAct && !once)) return;
    const L = this.look, walk = /^(walk|carry)/i.test(name); // 걷는 속도에 발걸음이 맞게 걷기 애니메이션도 같은 배율로 돌린다
    a.enabled = true; a.setEffectiveTimeScale(walk ? L.speed : L.tempo).setEffectiveWeight(1); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = once;
    a.reset().fadeIn(fade).play(); a.time = once ? 0 : ((L.phase + rnd(0, 0.3)) % 1) * a.getClip().duration;
    if (this.curAct && this.curAct !== a) this.curAct.fadeOut(fade); this.curAct = a; this.curName = name; this.wantFace = FACE_OF[name] || 'Neutral'; this.seatHide();
  }
  get pos() { return this.root.position; }
  get sleeping() { return this.curName === 'Sit_Sleep'; }
  place(x, z, yaw) { this.pos.set(x, 0, z); this.yaw = yaw; }
  // 경로: 현재 위치에서 노드 b 까지, 마지막은 정확한 지점(final)
  route(to, finals = [], avoid = []) {
    const L = this.o.L; let start; this.trGoal = [to, finals];   // 관제가 길을 다시 잡을 때 쓰는 목적지
    if (this.atSeat && this.extraNode < 0) start = L.desks[this.desk].acc; else if (this.extraNode >= 0) start = this.extraNode; else start = L.nearest(this.pos.x, this.pos.z);
    const pts = L.route(start, to, avoid).map(id => ({ x: L.nodes[id].x, z: L.nodes[id].z, id }));
    const f = finals.map(p => ({ ...p, exact: true })); if (f.length) pts.push(...f); else if (pts.length) pts[pts.length - 1].exact = true;
    return pts;
  }
  goSeat(speed = 1, carry = false) { const d = this.o.L.desks[this.desk]; return { k: 'go', lazy: () => this.route(d.acc, [{ x: d.seatX, z: d.seatZ }]), speed, carry, seat: 'desk' }; }
  // 쉬는 사람이 전부 엎드려 자면 교실처럼 보인다(Codex 2026-12-07): 넷 중 하나만 잔다
  seatStay(anim, dur) { const d = this.o.L.desks[this.desk]; if (anim === 'Sit_Sleep' && this.mode === 'idle' && Math.random() > 0.25) anim = this.has('Sit_Think') ? 'Sit_Think' : 'Sit_Type'; return { k: 'stay', anim, dur, yaw: 0, snap: { x: d.seatX, z: d.seatZ }, sitY: SEAT_Y.desk, seat: 'desk' }; }
  // 한 번짜리 동작: 길이는 클립 길이에서 정한다. 클립이 없으면 null(부르는 쪽이 걸러 낸다)
  shot(anim, base) { const a = this.acts[anim.toLowerCase()]; return a ? { k: 'stay', yaw: 'cam', ...base, anim, once: true, dur: a.getClip().duration / this.look.tempo } : null; }
  stand(anim, dur) { return { k: 'stay', anim, dur, yaw: 'cam' }; }
  // 상태가 그대로 이어지는 동안 되풀이되는 몸짓: 일할 때 가끔 생각하거나 기지개를 켜고, 끝났을 때 손을 흔들다 환호하고, 물을 때 손을 들다 어깨를 으쓱한다
  planMode() {
    const m = this.mode, q = [];
    if (m === 'working') { q.push(this.seatStay('Sit_Type', rnd(9, 22))); const r = Math.random();
      if (r < 0.35 && this.has('Sit_Think')) q.push(this.seatStay('Sit_Think', rnd(4, 7))); else if (r < 0.55) q.push(this.shot('Sit_Stretch', this.seatStay('Sit_Stretch', 0))); }
    else if (m === 'done') q.push(this.seatStay(this.has('Sit_Think') ? 'Sit_Think' : 'Sit_Type', rnd(6, 10)), this.shot('Sit_Cheer', this.seatStay('Sit_Cheer', 0)));
    else if (m === 'question') { q.push(this.stand('Ask', rnd(5, 8))); if (this.has('Shrug')) q.push(this.stand('Shrug', rnd(3, 5))); }
    else if (m === 'limited') q.push(this.seatStay(this.has('Sit_Slump') ? 'Sit_Slump' : 'Sit_Sleep', Infinity));
    this.queue = q.filter(Boolean);
  }
  goSpot(key, speed = 1) { const sp = this.o.L.spots[key]; return { k: 'go', lazy: () => this.route(sp.id), speed }; }
  stayAt(key, anim, dur) { return { k: 'stay', anim, dur, yaw: this.o.L.spots[key].yaw }; }
  napAt(key, dur) { const sp = this.o.L.spots[key]; return [{ k: 'go', lazy: () => this.route(sp.id, [{ x: sp.seatX, z: sp.seatZ }]), speed: 1, seat: key },
    { k: 'stay', anim: 'Sit_Sleep', dur, yaw: sp.yaw, snap: { x: sp.seatX, z: sp.seatZ }, sitY: SEAT_Y[sp.sit], seat: key }]; }

  spawn(mode) {
    const L = this.o.L, d = L.desks[this.desk]; this.mode = mode; this.queue = []; this.task = null; this.setHats(); this.extraNode = -1; if (this.ov) { this.ov = null; this.model.rotation.x = 0; this.model.position.y = 0; }
    if (mode === 'question') { this.place(d.standX, d.standZ, AZ); this.atSeat = false; this.queue = [this.stand('Ask', rnd(4, 9))]; }
    // 끝난 일꾼은 누를 때까지 자기 의자에 앉아 기다린다(걸어 다니면 누르기 어렵다)
    else if (mode === 'done') { this.place(d.seatX, d.seatZ, 0); this.atSeat = true; this.queue = [this.seatStay(this.has('Sit_Think') ? 'Sit_Think' : 'Sit_Type', rnd(4, 9))]; }
    else { this.place(d.seatX, d.seatZ, 0); this.atSeat = true; this.queue = [this.seatStay(mode === 'working' ? 'Sit_Type' : mode === 'limited' && this.has('Sit_Slump') ? 'Sit_Slump' : 'Sit_Sleep', mode === 'working' ? rnd(5, 20) : Infinity)]; if (mode === 'idle') this.queue[0].dur = rnd(2, 14); }
    this.pos.y = 0; this.sitTarget = this.atSeat ? SEAT_Y.desk : 0;
  }
  setMode(mode) {
    if (mode === this.mode) return; const from = this.mode; this.mode = mode; this.queue = []; this.task = null; this.setHats(); if (this.cup) this.cup.visible = false;
    if (mode === 'working') this.queue = [this.goSeat(1.6), from === 'question' ? this.shot('Sit_Cheer', this.seatStay('Sit_Cheer', 0)) : null, this.seatStay('Sit_Type', rnd(9, 22))].filter(Boolean);   // 답을 받고 다시 일하러 갈 때는 주먹을 한 번 쥔다
    else if (mode === 'done') this.queue = [this.atSeat ? null : this.goSeat(1.6), this.shot('Sit_Cheer', this.seatStay('Sit_Cheer', 0))].filter(Boolean);
    else if (mode === 'question') { const d = this.o.L.desks[this.desk];
      this.queue = [{ k: 'go', lazy: () => this.route(d.standNode, [{ x: d.standX, z: d.standZ }]), speed: 1.6 }, this.stand('Ask', rnd(5, 9))].filter(Boolean); }
    else if (mode === 'limited') this.queue = [this.goSeat(1.2), this.seatStay(this.has('Sit_Slump') ? 'Sit_Slump' : 'Sit_Sleep', Infinity)]; // 한도에 걸려 책상에서 축 처져 멈춘다
    else if (this.atSeat) this.queue = [this.seatStay('Sit_Sleep', rnd(3, 7))];
  }
  planIdle() {
    const o = this.o, L = this.look, q = [], rest = (a, b) => rnd(a, b) / L.wander; // 성격: 좋아하는 곳과 버릇이 가중치를 바꾸고, 돌아다니는 빈도는 쉬는 시간을 바꾼다
    const W = { coffee: 3, cooler: 2, shelf: 1.5, board: 1.2, sofa: 2.2, bean: 1.6, visit: 2, desk: 2, duel: 5, stroll: 6 };
    W[L.favorite] += 4; if (L.crop) W.sofa = W.bean = 0;   // 세로 화면에서는 소파와 빈백이 화면 밖이라 거기서 쉬지 않는다
    if (L.habit === 'napper') { W.sofa *= 2; W.bean *= 2; } else if (L.habit === 'coffee') W.coffee *= 2.5; else if (L.habit === 'chatty') W.visit *= 2.5; else W.board *= 2.5;
    const look = this.has('Look_Around') && Math.random() < 0.5 ? 'Look_Around' : 'Idle';
    if (this.petCount && this.has('Pet')) W.pet = 2.5;   // 옆에 동물이 있으면 가끔 가서 쓰다듬는다
    // 관제(사용자 2026-12-07: "do not make ppl congested"): 한 곳에는 한 명만 가고, 자리를 뜬 사람이 이미 많으면 새로 나서지 않는다
    const away = [...o.agents.values()].filter(x => x !== this && !x.atSeat), busy = new Set(away.map(x => x.dest)); this.dest = null;
    for (const k in W) if (busy.has(k)) W[k] = 0;
    // 나간 사람이 절반을 넘으면 몰리지 않는 산책만, 70% 를 넘으면 아무도 새로 나서지 않는다(2026-12-10: 절반에서 막으니 자리 고르기의 90% 가 이 상한 때문이었다)
    if (away.length >= Math.max(2, Math.ceil(o.agents.size * 0.7))) { for (const k in W) if (k !== 'desk') W[k] = 0; }
    else if (away.length >= Math.max(2, Math.ceil(o.agents.size / 2))) for (const k in W) if (k !== 'desk' && k !== 'stroll') W[k] = 0;
    let R = Math.random() * Object.values(W).reduce((a, b) => a + b, 0), key = 'desk'; for (const k in W) { R -= W[k]; if (R <= 0) { key = k; break; } }
    if (key !== 'desk' && key !== 'visit') this.dest = key;
    if (key === 'coffee') { q.push(this.goSpot('coffee'), this.stayAt('coffee', 'Idle', rnd(3, 5)));
      if (Math.random() < 0.55) q.push(this.goSeat(0.9, true), this.seatStay('Sit_Type', 2), this.seatStay('Sit_Sleep', rest(5, 10))); }
    else if (key === 'cooler') q.push(this.goSpot('cooler'), this.stayAt('cooler', look, rnd(3, 4.5)), Math.random() < 0.35 ? this.shot('Yawn', { yaw: o.L.spots.cooler.yaw }) : null);
    else if (key === 'shelf') q.push(this.goSpot('shelf'), this.stayAt('shelf', look, rnd(4, 6)));
    else if (key === 'board') q.push(this.goSpot('board'), this.stayAt('board', 'Idle', rnd(L.habit === 'stargazer' ? 7 : 4, L.habit === 'stargazer' ? 11 : 6)));
    else if (key === 'sofa') q.push(...this.napAt('sofa', rnd(8, 14)));
    else if (key === 'bean') q.push(...this.napAt('bean', rnd(8, 14)));
    else if (key === 'visit') { const others = [...o.agents.values()].filter(x => x !== this && x.desk !== this.desk && x.atSeat && !busy.has('visit' + x.desk));   // 자리에 있고 다른 손님이 없는 책상만 찾아간다
      const t = others[Math.floor(Math.random() * others.length)];
      if (t) { this.dest = 'visit' + t.desk; const dd = o.L.desks[t.desk]; q.push({ k: 'go', lazy: () => this.route(dd.acc), speed: 1 }, { k: 'stay', anim: 'Wave', dur: rnd(2, 3), yaw: 0 }); if (Math.random() < 0.6) q.push(this.goSeat(), this.seatStay('Sit_Sleep', rest(3, 6))); } }
    else if (key === 'duel') { const c = [...o.agents.values()].filter(x => x !== this && x.mode === 'idle' && x.atSeat && !x.ov && !x.dest), t = c[Math.floor(Math.random() * c.length)];
      const bots = ((o.world && o.world.deux) || []).filter(r => !r.duel && !r.ov && !(r.hold > 0));   // DEUX 와도 싸운다(사용자 2026-12-10): 반쯤은 통로의 DEUX 에게 간다
      if (bots.length && (!t || Math.random() < 0.5)) this.startBotDuel(bots[Math.floor(Math.random() * bots.length)]); else if (t) this.startDuel(t); return; }
    // 산책(사용자 2026-12-10 "애들도 잘 안돌아다니는데"): 쉬는 곳은 한 명씩이라 8명쯤 나가면 다 차서 나머지는 앉아만 있었다.
    // 정해진 곳 없이 빈 길 노드 한두 곳을 걷다 온다. 남과 1 이상 떨어지고 다른 산책자가 고르지 않은 노드만 골라 몰리지 않는다
    else if (key === 'stroll') { const ag = [...o.agents.values()], xs = o.L.desks.map(d => d.x), lo = Math.min(...xs) - 0.5, hi = Math.max(...xs) + 0.5;
      const pick = () => { const c = o.L.nodes.map((n, id) => ({ n, id })).filter(({ n, id }) => !busy.has('stroll' + id) && (!L.crop || (n.x >= lo && n.x <= hi)) && Math.hypot(n.x - this.pos.x, n.z - this.pos.z) > 2 && ag.every(x => x === this || Math.hypot(x.pos.x - n.x, x.pos.z - n.z) > 1));
        return c.length ? c[Math.floor(Math.random() * c.length)].id : -1; };
      const a = pick(); if (a >= 0) { this.dest = 'stroll' + a; busy.add(this.dest); q.push({ k: 'go', lazy: () => this.route(a), speed: rnd(0.8, 1.1) }, { k: 'stay', anim: look, dur: rnd(1.5, 3.5), yaw: rnd(-Math.PI, Math.PI) });
        if (Math.random() < 0.5) { const b = pick(); if (b >= 0) q.push({ k: 'go', lazy: () => this.route(b), speed: rnd(0.8, 1.1) }, { k: 'stay', anim: look, dur: rnd(1.5, 3), yaw: rnd(-Math.PI, Math.PI) }); }
        q.push(this.goSeat(), this.seatStay('Sit_Sleep', rest(4, 8))); } else this.dest = null; }
    else if (key === 'pet') { const d = o.L.desks[this.desk], px = d.x - o.L.dims.deskW / 2 - 0.46, pz = d.z - o.L.seatOff + 0.3;
      q.push({ k: 'go', lazy: () => this.route(d.acc, [{ x: px, z: pz }]), speed: 1 }, this.shot('Pet', { yaw: Math.PI / 2 }), this.goSeat(), this.seatStay('Sit_Sleep', rest(4, 8))); }
    else q.push(this.atSeat ? null : this.goSeat(), this.seatStay('Sit_Sleep', rest(8, 14)));   // 이미 앉아 있으면 통로로 나갔다 오지 않는다
    this.queue = q.filter(Boolean); if (!this.queue.length) this.queue = [this.atSeat ? null : this.goSeat(), this.seatStay('Sit_Sleep', 6)].filter(Boolean);
  }
  // 결투(사용자 2026-12-07 "fight each other with their weapons"): 쉬는 둘이 화이트보드 앞에서 만나 번갈아 여섯 번 휘두르고, 진 쪽이 넘어지고 이긴 쪽이 환호한 뒤 자리로 돌아간다
  startDuel(t) { const sp = this.o.L.spots.board, D = { a: this, b: t, win: Math.random() < 0.5 };
    const mk = (who, sx) => [{ k: 'go', lazy: () => who.route(sp.id, [{ x: sp.x + sx, z: sp.z }]), speed: 1.4 }, { k: 'stay', anim: 'Idle', dur: Infinity, duel: D, yaw: sx < 0 ? Math.PI / 2 : -Math.PI / 2 }, who.goSeat(), who.seatStay('Sit_Sleep', rnd(4, 8))];
    this.dest = t.dest = 'duel'; this.queue = mk(this, -DUEL_GAP); t.queue = mk(t, DUEL_GAP); this.task = t.task = null; }
  // DEUX 와의 결투: 일꾼이 DEUX 옆 통로로 걸어가 마주 선다. DEUX 는 그 자리에 멈춰 기다리고(pets.js duelStep), 박자는 이 일꾼이 정한다
  startBotDuel(r) { const p = r.pos, D = { a: this, b: r, bot: true, win: Math.random() < 0.5, made: performance.now() }, g = 2 * DUEL_GAP;
    let x = p.x + (this.pos.x < p.x ? -g : g); if (x < r.x0 - 0.5 || x > r.x1 + 0.5) x = 2 * p.x - x;   // 통로 끝을 넘으면 반대편에 선다
    if (!r.spear && this.weapon) { r.spear = makeSpear(this.weapon); r.arms.find(x => x.sx > 0).el.add(r.spear); }   // 오른손에 쥔다(무기 없는 일꾼이면 다음 상대에게서 받는다)
    r.duel = D; r.dp = null; r.duelAim = undefined; r.path = []; r.duelAt = { x: p.x, z: p.z };
    this.dest = 'duel'; this.task = null;
    this.queue = [{ k: 'go', lazy: () => this.route(this.o.L.nearest(x, p.z), [{ x, z: p.z }]), speed: 1.4 }, { k: 'stay', anim: 'Idle', dur: Infinity, duel: D, yaw: x < p.x ? Math.PI / 2 : -Math.PI / 2 }, this.goSeat(), this.seatStay('Sit_Sleep', rnd(4, 8))]; }
  duel(k, dt) { this.duelRun(k, dt); const D = k.duel; if (k.dur === 0 && D.bot && D.b.duel === D) D.b.endDuel(); }   // 일꾼 쪽이 끝나면 DEUX 도 놓아준다
  duelRun(k, dt) { const D = k.duel, f = D.a === this ? D.b : D.a, bot = !!D.bot;
    if (bot ? f.duel !== D : !(f.task && f.task.duel === D)) { if (bot) { k.dur = 0; return; } if ((k.w = (k.w || 0) + dt) > 25 || !(f.task && f.task.k === 'go' || f.ov) && !f.queue.some(x => x.duel === D)) k.dur = 0; return; }   // 상대가 아직 오는 중이면 기다리고, 그만뒀으면 끝낸다
    // 둘 다 서로를 정면으로 볼 때 시작한다: 늦게 온 쪽이 바로 시작하면 아직 돌아서는 쪽이 옆이나 뒤를 찌른다(2026-12-09 실측 1.2초)
    if (!D.t0) { const facing = x => bot && x === f ? f.duelAim !== undefined && Math.abs(angDiff(f.yaw, f.duelAim)) < 0.12 : x.task && x.task.duel === D && Math.abs(angDiff(x.yaw, x.task.yaw)) < 0.12; if (!(facing(this) && facing(f))) { if ((k.w = (k.w || 0) + dt) > 25) k.dur = 0; return; } D.t0 = performance.now(); D.end = bot || Math.random() < 0.7 ? 'ko' : 'draw'; D.mv = Array.from({ length: DUEL_N }, () => ({ m: MOVES[Math.floor(Math.random() * MOVES.length)], r: bot ? 'hit' : Math.random() < 0.55 ? 'hit' : Math.random() < 0.6 ? 'block' : 'dodge', side: Math.random() < 0.5 ? -1 : 1 })); }   // 상대가 넘어져 못 돌아서면 25초 뒤 그만둔다
    const T = (performance.now() - D.t0) / 1000, n = Math.floor((T - 0.6) / DUEL_BEAT), fr = (T - 0.6) / DUEL_BEAT - n, live = n >= 0 && n < DUEL_N, mine = live && (n % 2 === 0) === (D.a === this);
    if (n < DUEL_N) this.wantFace = 'Focused';
    // 찌르기(사용자 2026-12-09 "창으로 찌르기 같은걸로"): 뒤로 당겨 모으고, 빠르게 찌르고, 잠깐 멈췄다 천천히 돌아온다.
    // 맞는 쪽은 창끝이 닿는 순간(STAB_HIT)에 뒤로 밀렸다가 돌아온다. 박자 사이에는 겨눈 채 살짝 흔들린다
    const mv = live ? D.mv[n] : null, myMove = mine ? moveCurve(mv.m, fr) : null;
    const atkHits = live ? (mine ? myMove.hits : bot ? [STAB_HIT] : moveCurve(mv.m, fr).hits) : [], wave = h => fr >= h ? Math.pow(Math.max(0, 1 - (fr - h) / 0.45), 2) : 0, near = h => Math.exp(-(((fr - h) / 0.16) ** 2));
    const ext = mine ? myMove.ext : 0, react = live && !mine ? mv.r : '', hitW = react ? Math.max(...atkHits.map(wave)) : 0, nearW = react ? Math.max(...atkHits.map(near)) : 0;
    const hit = react === 'hit' ? hitW : react === 'block' ? 0.25 * hitW : 0, st = { rx: mine ? myMove.rx : 0, ry: mine ? myMove.ry : 0, guard: react === 'block' ? nearW : 0, dodge: react === 'dodge' ? 0.24 * nearW * mv.side : 0 };
    // 창끝이 상대 몸 앞면에 닿을 만큼 찌른다(사용자 2026-12-10 "창 끝이 캐릭터한테 닿아야"): 실제 둘 사이 거리에서 쉬는 창끝 자리와 몸 두께를 뺀다
    const far = bot ? Math.hypot(this.pos.x - f.duelAt.x, this.pos.z - f.duelAt.z) : Math.hypot(this.pos.x - f.pos.x, this.pos.z - f.pos.z);
    const reach = Math.max(0.3, far - (bot ? BOT_FRONT : BODY_FRONT) - SPEAR_AT[2] - SPEAR_LEN / 2);
    if (bot) { const theirs = live && !mine;   // DEUX 의 찌르기: 같은 곡선, 바퀴로 밀고 나가는 길이는 손이 옆으로 비킨 만큼을 뺀 앞 거리에서 잰다
      f.dp = { ext: (theirs ? stabCurve(fr) : 0) + (live ? 0 : 0.04 * Math.sin(T * 5 + 2)), hit: mine ? Math.max(...myMove.hits.map(wave)) : 0,
        reach: Math.max(0.2, Math.sqrt(Math.max(0, far * far - BOT_HAND[0] ** 2)) - BODY_FRONT - BOT_HAND[1] - SPEAR_LEN / 2) }; }
    this.spearPose(ext + (live ? 0 : 0.04 * Math.sin(T * 5 + (D.a === this ? 0 : 2))), hit, n >= DUEL_N && D.done && D.end === 'ko' && (D.win ? D.a : D.b) === this, reach, st);
    if (live && (mine || bot)) { const hs = mine ? myMove.hits : [STAB_HIT], got = hs.filter(h => fr >= h).length, key = n * 4 + got;
      if (got && k.hitN !== key && mv.r !== 'dodge') { k.hitN = key; const x = (this.pos.x + f.pos.x) / 2, z = (this.pos.z + f.pos.z) / 2, c = mv.r === 'block' ? 0xbfe8ff : 0xffe08a; for (let i = 0; i < 14; i++) this.o.fx.emit(x, 0.55, z, rnd(-1.2, 1.2), rnd(0.4, 1.6), rnd(-1.2, 1.2), rnd(0.25, 0.5), c); } }   // 맞는 때마다 불꽃: 막으면 파랗고 피하면 없다   // 창끝이 닿는 순간 불꽃
    if (n >= DUEL_N && !D.done) { D.done = true; const [won, lost] = D.win ? [D.a, D.b] : [D.b, D.a]; if (D.end === 'draw') { for (const w of [D.a, D.b]) if (w.play) w.play('Shrug', 0.2, true); } else { lost.fall(1.6); if (won.play) won.play('Cheer', 0.2, true); } }   // 무승부면 둘 다 어깨를 으쓱
    if (T > 0.6 + DUEL_N * DUEL_BEAT + 2.8) { k.dur = 0; this.spearPose(); } }
  // 결투 자세: ext 찌르기 0..1, hit 맞음 0..1, up 이겨서 창을 치켜듦. 인자 없이 부르면 창을 치우고 몸을 제자리로 돌린다
  spearPose(ext, hit, up, reach = 0.5, st = {}) { const sp = this.spear, m = this.model, g = st.guard || 0;
    if (m.userData.z0 === undefined) { m.userData.z0 = m.position.z; m.userData.rx0 = m.rotation.x; m.userData.x0 = m.position.x; }
    if (ext === undefined) { sp.visible = false; m.position.z = m.userData.z0; m.rotation.x = m.userData.rx0; m.position.x = m.userData.x0; sp.rotation.y = 0; return; }
    sp.visible = true; if (this.weapon) this.weapon.visible = false;
    const out = Math.max(0, ext), back = Math.max(0, -ext);   // 찌를 때는 창이 몸보다 멀리 나가고, 당길 때는 몸이 먼저 웅크린다
    sp.position.set(SPEAR_AT[0] * (1 - 0.8 * out) + 0.12 * g, SPEAR_AT[1] + (up ? 0.15 : 0) + 0.12 * g, SPEAR_AT[2] + reach * ext - 0.04 * hit); sp.rotation.x = up ? -1.25 : -0.1 + 0.1 * out + (st.rx || 0) - 1.0 * g; sp.rotation.y = st.ry || 0;   // 막기: 창을 세워 앞을 가린다
    m.position.z = m.userData.z0 + 0.2 * out - 0.05 * back - 0.05 * hit;   // 맞는 쪽은 거의 밀리지 않고 몸만 젖힌다: 많이 밀리면 창끝이 다시 떨어진다
    m.rotation.x = m.userData.rx0 + 0.16 * out - 0.06 * back - 0.25 * hit; m.position.x = m.userData.x0 + (st.dodge || 0); }   // 피하기: 옆으로 비켰다 돌아온다
  begin(k) {
    if (k.k === 'go') { if (!k.sc) { k.sc = 1; k.speed *= this.look.speed; } k.pts = k.lazy(); this.o.traffic.releaseAll(this); this.trStarve = 0; this.holdT = 0; this.atSeat = false; this.extraNode = -1; k.i = 0; this.sitTarget = 0; this.play(k.carry ? 'Carry_Coffee' : 'Walk'); if (this.cup) this.cup.visible = !!k.carry; }
    else { this.play(k.anim, 0.25, !!k.once); this.sitTarget = k.sitY || 0; if (k.seat === 'desk') this.atSeat = true; else if (k.seat) this.extraNode = this.o.L.spots[k.seat].id; if (k.anim !== 'Carry_Coffee' && this.cup && k.anim !== 'Sit_Type') this.cup.visible = false; }
  }
  update(dt) {
    this.mixer.update(dt); if (this.rig) this.rig(this.swing); this.swing = -1; if (this.surprise > 0) this.surprise -= dt; this.setFace(this.surprise > 0 ? 'Surprised' : this.wantFace);   // 눌러서 고르면 잠깐 놀란 얼굴
    if (this.calm > 0) this.calm -= dt; if (this.spear.visible && !(this.task && this.task.duel)) this.spearPose(); if (this.ov) return this.overlay(dt);
    if (!this.task) { this.task = this.queue.shift() || null; if (this.task) this.begin(this.task); else { if (this.mode === 'idle') this.planIdle(); else this.planMode(); if (this.queue.length) { this.task = this.queue.shift(); this.begin(this.task); } } }
    const k = this.task, p = this.pos;
    if (k && k.k === 'go') {
      const t = k.pts[k.i]; if (!t) { this.task = null; this.o.traffic.releaseAll(this); } else {
        let tx = t.x, tz = t.z;
        // 관제(Open-RMF 식): 앞의 길 노드 HORIZON 개를 예약하고 간다. 남이 쥐고 있으면 서서 기다리고, 맞막히거나 오래 막히면 그 노드를 피해 다시 잡는다
        const TR = this.o.traffic; let hold = false;
        for (let j = k.i; j < Math.min(k.pts.length, k.i + HORIZON); j++) { const id = k.pts[j].id; if (id === undefined) continue; this.trWant = id;
          const r = TR.step(this, id, j === k.i ? dt : 0); if (r.go) continue;
          if (r.replan && this.trGoal) { const np = this.route(this.trGoal[0], this.trGoal[1], r.avoid); if (np.length) { TR.releaseAll(this); k.pts = np; k.i = 0; } }   // 옛 길의 예약은 놓는다
          if (j === k.i) hold = true; break; }
        // 마지막 안전장치(2026-12-10 실측: 다시 잡은 길이 계속 같은 곳에서 막혀 8~14초 서 있었다): 6초 넘게 서 있었으면 2초 동안 예약을 무시하고 비집고 지나간다
        if (hold) { this.holdT = (this.holdT || 0) + dt; if (this.holdT > 8) this.holdT = 0; else if (this.holdT > 6) { this.ghost = Math.max(this.ghost, 0.5); hold = false; } } else this.holdT = 0;
        if (hold) { this.stuck = 0; this.lx = p.x; this.lz = p.z; if (this.curName !== 'Idle') this.play('Idle', 0.2); return; }
        if (this.curName === 'Idle') this.play(k.carry ? 'Carry_Coffee' : 'Walk', 0.2);
        if (!t.exact) { const nx = k.pts[k.i + 1], pv = k.i ? k.pts[k.i - 1] : null, sx = pv ? t.x - pv.x : nx ? nx.x - t.x : 0, sz = pv ? t.z - pv.z : nx ? nx.z - t.z : 0, sl = Math.hypot(sx, sz); // 차선은 고정된 길목 방향에서만 잡는다(움직이는 내 위치로 잡으면 목표가 계속 달아난다)
          if (sl > 1e-3) { tx += (-sz / sl) * this.lane * 0.17; tz += (sx / sl) * this.lane * 0.17; } }
        // 막힘 감지: 걷는데 제자리면(서로 밀어내는 중) 잠깐 남을 통과해서 빠져나간다
        const moved = Math.hypot(p.x - this.lx, p.z - this.lz); this.lx = p.x; this.lz = p.z;
        if (moved < k.speed * dt * 0.35) this.stuck += dt; else this.stuck = Math.max(0, this.stuck - dt * 2);
        if (this.stuck > 0.7) { this.ghost = 1.6; this.stuck = 0; } if (this.ghost > 0) this.ghost -= dt;
        const dx = tx - p.x, dz = tz - p.z, dist = Math.hypot(dx, dz), want = Math.atan2(dx, dz), err = angDiff(this.yaw, want);
        this.yaw += Math.sign(err) * Math.min(Math.abs(err), dt * 10);
        const step = k.speed * dt * (Math.abs(err) > 0.9 ? 0.25 : 1);
        if (dist <= step + 0.03) { p.x = tx; p.z = tz; const pv = k.i ? k.pts[k.i - 1] : null; if (pv && pv.id !== undefined) this.o.traffic.release(this, pv.id);   // 지난 노드는 놓는다
          if (Math.hypot(p.x - (this.sx0 ?? 1e9), p.z - (this.sz0 ?? 1e9)) > 0.5) { this.trStarve = 0; this.sx0 = p.x; this.sz0 = p.z; }   // 실제로 나아갔으면 기다린 합계를 지운다
          k.i++; if (k.i >= k.pts.length) { this.task = null; this.o.traffic.releaseAll(this); } } else { p.x += dx / dist * step; p.z += dz / dist * step; }
      }
    } else if (k) {
      const want = k.yaw === 'cam' ? AZ : k.yaw === undefined ? this.yaw : k.yaw, err = angDiff(this.yaw, want); this.yaw += Math.sign(err) * Math.min(Math.abs(err), dt * 8);
      if (k.snap) { const f = Math.min(1, dt * 8); p.x += (k.snap.x - p.x) * f; p.z += (k.snap.z - p.z) * f; }
      if (k.duel) this.duel(k, dt);
      if (k.dur !== Infinity && (k.dur -= dt) <= 0) this.task = null;
    }
    this.yaw = angDiff(0, this.yaw); p.y += (this.sitTarget - p.y) * Math.min(1, dt * 10);
    this.root.rotation.y = this.yaw; this.shadow.position.set(p.x, 0.012, p.z);
  }
  // 부딪혀 넘어지고 일으켜 주기(사용자 2026-12-06): 하던 일(task)은 그대로 두고 그 위에 잠깐 덮어 쓴다. 넘어지는 동작은 클립이 없어 모델을 통째로 눕힌다
  get helpDur() { const a = this.acts.pet; return a ? a.getClip().duration / this.look.tempo : 1.4; }
  fall(D) { this.spearPose(); this.ov = { k: 'down', t: 0, D }; this.surprise = 0.5; this.play('Idle', 0.1); this.wantFace = 'Happy'; this.handTools(false); if (this.cup) this.cup.visible = false; }
  handTools(on) { for (const k of this.kitNodes) if (/^Hand/.test(k.n.parent && k.n.parent.name)) k.n.visible = on && k.on; if (this.weapon && !on) this.weapon.visible = false; }
  help(who) { const dx = this.pos.x - who.pos.x, dz = this.pos.z - who.pos.z, d = Math.hypot(dx, dz) || 1; if (d < 0.75) { this.pos.x = who.pos.x + dx / d * 0.75; this.pos.z = who.pos.z + dz / d * 0.75; }
    this.ov = { k: 'help', t: 0, D: this.helpDur, yaw: Math.atan2(who.pos.x - this.pos.x, who.pos.z - this.pos.z) }; this.play('Idle', 0.15); this.handTools(false); }
  overlay(dt) {
    const v = this.ov, m = this.model, H = Math.PI / 2; v.t += dt; let end = false;
    if (v.k === 'down') { const up = 0.6 + v.D * 0.55, t = v.t, tilt = t < 0.35 ? (t / 0.35) ** 2 * H : t < up ? H + Math.sin(t * 9) * 0.03 * Math.exp(-(t - 0.35) * 3) : Math.max(0, H * (1 - (t - up) / 0.45));
      m.rotation.x = -tilt; m.position.y = 0.05 * tilt / H; end = t > up + 0.45; }
    else { const e = angDiff(this.yaw, v.yaw); this.yaw += Math.sign(e) * Math.min(Math.abs(e), dt * 8); if (!v.bent && v.t > 0.5) { v.bent = true; this.play(this.has('Pet') ? 'Pet' : 'Wave', 0.2, true); } end = v.t > 0.5 + v.D; }
    if (end) { this.ov = null; this.calm = 2.5; this.handTools(true); this.seatHide(); m.rotation.x = 0; m.position.y = 0; const k = this.task; if (k) this.play(k.k === 'go' ? (k.carry ? 'Carry_Coffee' : 'Walk') : k.anim, 0.25, !!k.once); if (this.cup && k && k.carry) this.cup.visible = true; }
    this.root.rotation.y = this.yaw; this.shadow.position.set(this.pos.x, 0.012, this.pos.z);
  }
  get walking() { return this.task && this.task.k === 'go' && !this.ov; }
  dispose() { this.o.agentsGroup.remove(this.root, this.shadow); this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.model);
    this.model.traverse(n => { if (n.isMesh && !n.userData.ink) (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => m.dispose()); }); }
}

// ---------- 사무실 ----------
export class Office {
  constructor(host, cb) {
    this.traffic = new Traffic();   // 사무실 관제(traffic.js)
    this.host = host; this.cb = cb; this.agents = new Map(); this.sessions = []; this.assets = null; this.L = null; this.owned = [];
    this.canvas = document.createElement('canvas'); this.canvas.id = 'gl'; host.prepend(this.canvas);
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.pr = Math.min(devicePixelRatio || 1, COARSE ? 1.25 : 2);   // 폰은 1.25 까지만: 그리는 화소가 2 일 때의 39%
    this.renderer.setPixelRatio(this.pr);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap; this.renderer.shadowMap.autoUpdate = false;
    this.scene = new THREE.Scene(); this.float = new THREE.Group(); this.scene.add(this.float);
    this.agentsGroup = new THREE.Group(); this.float.add(this.agentsGroup); this.pets = new Map();
    this.blobGeo = new THREE.PlaneGeometry(0.62, 0.62); this.blobMat = new THREE.MeshBasicMaterial({ map: radialTexture('rgba(52,28,48,.6)'), transparent: true, depthWrite: false });
    this.glowTex = radialTexture(); this.fx = new Fx(this.float, this.glowTex, this.pr);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -300, 300);
    this.view = { tx: 0, tz: 0, zoom: 40 }; this.fit = null; this.ins = { t: 0, b: 0, l: 0, r: 0 }; this.W = 1; this.H = 1; this.glowOn = true; this.tween = null; this.selected = null;
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.4, 0.54, 48), new THREE.MeshBasicMaterial({ color: 0xffc86b, transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.03; this.ring.renderOrder = 3; this.ring.visible = false; this.float.add(this.ring);
    const hemi = new THREE.HemisphereLight(0x8fa0e0, 0x4a3a40, 1.32); this.float.add(hemi);
    this.key = new THREE.DirectionalLight(0xffc89a, 1.8); this.key.castShadow = true; this.key.shadow.mapSize.set(COARSE ? 1024 : 2048, COARSE ? 1024 : 2048);   // 폰을 2048 로 올렸더니 책상 전체가 회색 빗금으로 덮였다(2026-12-07 확인): 폰은 1024 그대로 this.key.shadow.bias = -0.001; this.key.shadow.normalBias = 0.2;   // 0.05 로는 책상과 화이트보드가 빗금(그림자 여드름)으로 덮였다(2026-12-07, 0.12 도 남음)
    this.float.add(this.key, this.key.target);
    this.stats = []; this.last = performance.now(); this.t = 0; this.dirtyCam = true; this.listeners = [];
    this.bindGestures(); this.resize();
    const ro = new ResizeObserver(() => this.resize()); ro.observe(host);
    this.setActive(true);
  }
  setActive(on) { if (on) { this.last = performance.now(); this.renderer.setAnimationLoop(() => this.frame()); } else this.renderer.setAnimationLoop(null); }
  get maxZoom() { return Math.max(this.fitZoom * 7, 90); }
  zoomBy(f) { const v = this.view, z = Math.min(Math.max(v.zoom * f, this.fitZoom * 0.8), this.maxZoom); this.userMoved = true; this.animTo({ tx: v.tx, tz: v.tz, zoom: z }, 220); }
  // 카메라를 부드럽게 옮긴다(감속 곡선). 모션 줄이기 설정이면 바로 옮긴다
  animTo(to, dur = 400) {
    if (REDUCED || dur <= 0) { Object.assign(this.view, to); this.tween = null; this.dirtyCam = true; return; }
    this.tween = { t0: performance.now(), dur, from: { ...this.view }, to }; this.dirtyCam = true;
  }
  // 화면에서 헤더, 아래 띠, 왼쪽 열을 뺀 자유 영역만 쓴다
  setInsets(i) {
    const n = { t: Math.round(i.t || 0), b: Math.round(i.b || 0), l: Math.round(i.l || 0), r: Math.round(i.r || 0) }, o = this.ins;
    if (n.t === o.t && n.b === o.b && n.l === o.l && n.r === o.r) return; this.ins = n; this.relayout();
  }
  get free() { const i = this.ins; return { w: Math.max(80, this.W - i.l - i.r), h: Math.max(80, this.H - i.t - i.b) }; }
  // 화면 좌표(sx, sy)를 가진 점이 자유 영역의 한가운데 오게 하는 카메라 목표
  centerScreen(sx, sy, zoom) {
    const i = this.ins, f = this.free, dx = i.l + f.w / 2 - this.W / 2, dy = i.t + f.h / 2 - this.H / 2;
    return { ...this.groundFor(sx - dx / zoom, sy + dy / zoom), zoom };
  }
  centerOn(x, z, zoom) { return this.centerScreen(x * RIGHT.x + z * RIGHT.z, x * UP.x + 0.5 * UP.y + z * UP.z, zoom); }
  focus(pane, dur = 400, zoom) {
    const a = this.agents.get(pane); if (!a || !this.L) return false;
    this.userMoved = true; this.animTo(this.centerOn(a.pos.x, a.pos.z, zoom || Math.min(Math.max(this.fitZoom * 2.6, 110), this.maxZoom)), dur); return true;
  }
  setSelected(pane) { if ((pane || null) !== this.selected) { this.selAt = performance.now(); const a = pane && this.agents.get(pane); if (a && !REDUCED) a.surprise = 0.9; } this.selected = pane || null; this.ring.visible = !!(pane && this.agents.has(pane)); }
  resize() {
    const r = this.host.getBoundingClientRect(); this.W = Math.max(1, Math.round(r.width)); this.H = Math.max(1, Math.round(r.height));
    this.renderer.setSize(this.W, this.H, false); this.canvas.style.width = this.W + 'px'; this.canvas.style.height = this.H + 'px';
    clearTimeout(this._rz); this._rz = setTimeout(() => this.relayout(), 120); this.refit(this.view.zoom < 0 || !this.fit); this.dirtyCam = true;
  }
  setAssets(assets) {
    this.assets = assets; const w = assets.worker.scene;
    const bb = new THREE.Box3().setFromObject(w), h = bb.max.y - bb.min.y; this.workerScale = h > 0.2 && Math.abs(h - 1) > 0.18 ? 1 / h : 1;
    const dsk = assets.office.scene.getObjectByName('Desk'); let dw = 1.1, dd = 0.6;
    if (dsk) { const c = dsk.clone(true); c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); const b = new THREE.Box3().setFromObject(c), s = b.getSize(new THREE.Vector3()); if (s.x > 0.3 && s.z > 0.2) { dw = s.x; dd = s.z; } }
    this.dims = { deskW: dw, deskD: dd };
    for (const a of this.agents.values()) a.dispose(); this.agents.clear(); this.L = null; this.relayout(true);
  }
  setSessions(list) {
    this.sessions = [...list].sort((a, b) => a.pane.localeCompare(b.pane, undefined, { numeric: true }));
    if (!this.assets) return; const slots = Math.max(4, this.sessions.length);
    if (!this.L || this.L.slots !== slots) this.relayout(); else this.syncAgents();
  }
  relayout(force) {
    if (!this.assets) return; const slots = Math.max(4, this.sessions.length); let best = null;
    if (this.lockLayout && this.L && !force && this.L.slots === slots) { this.refit(false); return; } // 대화 패널이 무대를 줄여도 배치는 그대로 둔다(캐릭터가 순간이동하지 않게)
    const fr = this.free, portrait = fr.w / fr.h < 0.85, azs = portrait ? [14, 0] : [28, 10], cmin = portrait ? 2 : 1, cmax = portrait ? 3 : Math.min(slots, 8); // 세로 화면: 줄마다 책상 2~3개, 정면에 가깝게
    for (const az of azs) { setAz(az * Math.PI / 180);
      for (let cols = cmin; cols <= cmax; cols++) { let L = layoutFor(slots, cols, this.dims, portrait), f = fitFor(L, fr.w, fr.h); const f0 = f.zoom;
        for (let e = 0.15; e <= 2.6; e += 0.15) { const L2 = layoutFor(slots, cols, this.dims, portrait, e), f2 = fitFor(L2, fr.w, fr.h); if (f2.zoom < f0 * 0.995) break; L = L2; f = f2; }   // 줌이 가로로 막혀 세로가 남으면 줄 사이를 벌려 남는 높이를 채운다
        const z = f.zoom * (az === azs[0] ? 1.15 : 1); // 비스듬한 각도를 15% 더 쳐 준다
        if (!best || z > best.z * 1.002) best = { L, f, z, az }; } }
    setAz(best.az * Math.PI / 180);
    if (!force && this.L && this.L.cols === best.L.cols && this.L.extra === best.L.extra && this.L.slots === best.L.slots && this.az === best.az) { this.refit(false); return; }
    this.az = best.az; this.L = best.L; this.buildWorld(); this.syncAgents(true); this.refit(true);
  }
  refit(snap) {
    if (!this.L) return; const fr = this.free; this.fit = fitFor(this.L, fr.w, fr.h);
    this.fitZoom = this.fit.zoom; this.fitTarget = this.centerScreen(this.fit.cx, this.fit.cy, this.fit.zoom);
    if (snap || !this.userMoved) { this.view = { ...this.fitTarget }; this.tween = null; this.dirtyCam = true; }
  }
  // 방 전체가 자유 영역을 얼마나 채우는지(가로와 세로 중 큰 쪽)
  fillRatio() { const f = this.fit, fr = this.free; return Math.max(f.w * f.zoom / fr.w, f.h * f.zoom / fr.h); }
  groundFor(sx, sy, ty = 0.5) {
    const a = RIGHT.x, b = RIGHT.z, c = UP.x, d = UP.z, r2 = sy - ty * UP.y, det = a * d - b * c; return { tx: (sx * d - b * r2) / det, tz: (a * r2 - c * sx) / det };
  }
  resetView() { this.userMoved = false; this.animTo({ ...this.fitTarget }, 400); }
  clamp() {
    const L = this.L, v = this.view; if (!L) return; v.zoom = Math.min(Math.max(v.zoom, this.fitZoom * 0.8), this.maxZoom);
    v.tx = Math.min(Math.max(v.tx, L.xL - 1), L.xR + 1); v.tz = Math.min(Math.max(v.tz, L.wallZ - 1), L.zEnd + 1);
  }
  applyCam() {
    const c = this.cam, v = this.view, W = this.W, H = this.H;
    c.left = -W / 2; c.right = W / 2; c.top = H / 2; c.bottom = -H / 2; c.zoom = v.zoom; c.updateProjectionMatrix(); inkW.value = Math.min(Math.max(4.4 / v.zoom, 0.008), 0.06); inkPW.value = Math.min(Math.max(2.3 / v.zoom, 0.004), 0.03);   // 사람 약 2.8px, 가구는 그 절반. 아래쪽 하한이 높으면 확대할수록 선이 다시 굵어졌다
    c.position.set(v.tx - FWD.x * 80, 0.5 - FWD.y * 80, v.tz - FWD.z * 80); c.lookAt(v.tx, 0.5, v.tz); c.updateMatrixWorld(true);
    this.key.shadow.camera.updateProjectionMatrix();
  }
  ground(px, py, y = 0.4) {
    const ndc = new THREE.Vector2((px / this.W) * 2 - 1, -(py / this.H) * 2 + 1), rc = new THREE.Raycaster(); rc.setFromCamera(ndc, this.cam);
    const out = new THREE.Vector3(); return rc.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), out) ? out : null;
  }
  project(x, y, z) { const v = new THREE.Vector3(x, y, z).project(this.cam); return { x: (v.x + 1) / 2 * this.W, y: (1 - v.y) / 2 * this.H }; }
  // g: 그 화면 점 아래에 계속 있어야 하는 바닥 점(없으면 지금 그 아래 있는 점). 한 프레임에 여러 번 불려도 밀리지 않게 카메라를 먼저 맞추고 잰다
  zoomAt(px, py, z, g) {
    if (!g) { this.applyCam(); g = this.ground(px, py); } const before = g; this.view.zoom = z; this.clamp(); this.applyCam(); const after = this.ground(px, py);
    // 대화가 열려 따라가는 중에는 그 일꾼을 가운데 둔 채 크기만 바꾼다
    if (before && after && !this.follow) { this.view.tx += before.x - after.x; this.view.tz += before.z - after.z; this.clamp(); } this.userMoved = true; this.dirtyCam = true;
  }
  bindGestures() {
    const cv = this.canvas, pts = new Map(); let st = null, moved = false, pinch = null, lastTap = null, hold = 0, drag = null; cv.style.touchAction = 'none';
    // 일꾼이나 자리를 0.5초 꾹 누르면 그 세션을 집는다: 그 뒤로는 화면이 밀리지 않고 손가락을 따라간다(놓는 곳은 onDrop 이 정한다)
    const unhold = () => { clearTimeout(hold); hold = 0; };
    cv.addEventListener('contextmenu', e => e.preventDefault());
    const rel = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    cv.addEventListener('pointerdown', e => { try { cv.setPointerCapture(e.pointerId); } catch (x) {} pts.set(e.pointerId, rel(e)); this.tween = null;
      if (pts.size === 1) { st = { ...rel(e), t: performance.now() }; moved = false; this.anchor = this.ground(st.x, st.y);
        const hit = this.cb.onHold && this.pickAll(st.x, st.y, 36)[0], cx = e.clientX, cy = e.clientY; unhold();
        if (hit) hold = setTimeout(() => { hold = 0; if (!st || moved || pts.size !== 1) return; drag = hit.pane; moved = true; if (navigator.vibrate) navigator.vibrate(15); this.cb.onHold(drag, cx, cy); }, 500); }
      else if (pts.size === 2) { unhold(); const [a, b] = [...pts.values()]; this.applyCam(); pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, z: this.view.zoom, g: this.ground((a.x + b.x) / 2, (a.y + b.y) / 2) }; moved = true; } });
    cv.addEventListener('pointermove', e => {
      const p = rel(e); if (!pts.has(e.pointerId)) { if (e.pointerType === 'mouse') { const hit = this.pick(p.x, p.y); cv.style.cursor = hit ? 'pointer' : 'grab'; } return; }
      pts.set(e.pointerId, p); if (drag) { this.cb.onDrag(e.clientX, e.clientY); return; }
      if (pts.size === 2 && pinch) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y) || 1, want = pinch.z * d / pinch.d; this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, want, pinch.g);
        // 한계에 닿으면 기준을 다시 잡는다: 반대로 움직이면 바로 따라온다
        if (this.view.zoom !== want) { pinch.d = d; pinch.z = this.view.zoom; } }
      else if (pts.size === 1 && st) { if (!moved && Math.hypot(p.x - st.x, p.y - st.y) > 7) { moved = true; unhold(); this.anchor = this.ground(st.x, st.y); }
        if (moved && this.anchor) { this.applyCam(); const now = this.ground(p.x, p.y); if (now) { this.view.tx += this.anchor.x - now.x; this.view.tz += this.anchor.z - now.z; this.clamp(); this.userMoved = true; this.follow = false; this.dirtyCam = true; } } } });
    const up = e => { const had = pts.delete(e.pointerId); if (!had) return; if (pts.size < 2) pinch = null; unhold();
      // 두 손가락 중 하나를 떼면 남은 손가락 자리에서 밀기를 새로 시작한다(예전 기준점을 쓰면 화면이 튄다)
      if (pts.size === 1 && !drag) { const q = [...pts.values()][0]; st = { ...q, t: 0 }; moved = true; this.applyCam(); this.anchor = this.ground(q.x, q.y); }
      if (drag) { const pane = drag; drag = null; st = null; this.cb.onDrop(pane, e.clientX, e.clientY, e.type === 'pointerup' && pts.size === 0); return; }
      if (pts.size === 0 && st && !moved && performance.now() - st.t < 450 && e.type === 'pointerup') {
        const hits = this.pickAll(st.x, st.y, 36);
        if (hits.length) { lastTap = null; this.cb.onPick(hits[0].pane); }   // 여럿이 반경 안에 있어도 가장 가까운 세션을 바로 연다(확대부터 하면 안 열린 것처럼 보인다)
        else { const now = performance.now(); if (lastTap && now - lastTap.t < 340 && Math.hypot(lastTap.x - st.x, lastTap.y - st.y) < 36) { this.resetView(); lastTap = null; } else lastTap = { x: st.x, y: st.y, t: now }; } }
      if (pts.size === 0) st = null; };
    cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
    cv.addEventListener('dblclick', e => { const p = rel(e); if (!this.pick(p.x, p.y)) this.resetView(); });
    cv.addEventListener('wheel', e => { e.preventDefault(); const p = rel(e); this.tween = null; this.zoomAt(p.x, p.y, this.view.zoom * Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  }
  // 반지름 r(CSS px) 안에 든 세션을 가까운 순으로. 같은 세션의 책상과 캐릭터는 가까운 쪽 하나로 센다
  pickAll(px, py, r = 36) {
    if (!this.L) return []; const best = new Map();
    const test = (pane, x, y, z, add) => { const p = this.project(x, y, z), d = Math.hypot(p.x - px, p.y - py) + add; if (d <= r && d < (best.get(pane) ?? 1e9)) best.set(pane, d); };
    this.sessions.forEach((s, i) => { const d = this.L.desks[i]; if (!d) return; test(s.pane, d.x, 0.45, d.z, 4); const a = this.agents.get(s.pane); if (a) test(s.pane, a.pos.x, 0.5, a.pos.z, 0); });
    return [...best].map(([pane, d]) => ({ pane, d })).sort((a, b) => a.d - b.d);
  }
  pick(px, py) { const h = this.pickAll(px, py, Math.min(64, Math.max(28, this.view.zoom * 0.5))); return h.length ? h[0].pane : null; }
  // 일꾼의 실제 머리를 96px 그림 하나로 구워 낸다(같은 모습이면 다시 굽지 않는다). 띠, 대기 칩, 대화 머리글이 이 그림을 쓴다
  avatar(pane) {
    const a = this.agents.get(pane); if (!a || !a.model) return null;
    const key = lookSig(a.look) + '|' + JSON.stringify(a.dr ? [a.dr.hair, a.dr.extras, a.dr.kit, a.dr.phones] : 0), hit = (this.avCache || (this.avCache = new Map())).get(key); if (hit) return hit;
    const S = 96, r = this.renderer, wrap = new THREE.Scene(), m = SkeletonUtils.clone(a.model); m.position.set(0, 0, 0); m.quaternion.identity(); wrap.add(m);
    m.traverse(n => { if (/^Face_/.test(n.name) && n.isSkinnedMesh) n.visible = n.name === 'Face_Neutral' + (a.look.faceStyle || ''); });   // 머리 그림은 늘 기본 표정으로 굽는다
    wrap.add(new THREE.HemisphereLight(0xffffff, 0xb08a70, 1.9)); const dl = new THREE.DirectionalLight(0xfff0e0, 2.2); dl.position.set(1.2, 2, 3); wrap.add(dl); wrap.updateMatrixWorld(true);
    const head = m.getObjectByName('Head'); if (!head) return null; const c = head.getWorldPosition(new THREE.Vector3());
    c.y += 0.28; const half = 0.55;   // 새 캐릭터는 머리 중심이 목뼈보다 0.28 위에 있고 머리 반폭이 0.5 다(예전 값은 사람 체형 기준이라 몸통이 찍혔다)
     const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 10); cam.position.set(c.x, c.y, c.z + 3); cam.lookAt(c);
    const rt = new THREE.WebGLRenderTarget(S, S, { colorSpace: THREE.SRGBColorSpace }), prevT = r.getRenderTarget(), prevC = new THREE.Color(), prevA = r.getClearAlpha(); r.getClearColor(prevC);
    r.setRenderTarget(rt); r.setClearColor(0x000000, 0); r.clear(); const sm = r.shadowMap.needsUpdate; r.render(wrap, cam); r.shadowMap.needsUpdate = sm; r.setRenderTarget(prevT); r.setClearColor(prevC, prevA);
    const px = new Uint8Array(S * S * 4); r.readRenderTargetPixels(rt, 0, 0, S, S, px); rt.dispose();
    const cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d'), id = g.createImageData(S, S);
    for (let y = 0; y < S; y++) id.data.set(px.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4); g.putImageData(id, 0, 0);
    const url = cv.toDataURL('image/png'); this.avCache.set(key, url); return url;
  }
  anchors(pane) {
    const a = this.agents.get(pane), i = this.sessions.findIndex(s => s.pane === pane), d = i >= 0 && this.L ? this.L.desks[i] : null; if (!a || !d) return null;
    const up = (a.mode === 'done' || a.mode === 'question' ? 1.22 : 1.12) * a.look.height; // 머리끝 + 든 손
    return { head: this.project(a.pos.x, a.pos.y + up, a.pos.z), tag: this.project(d.x, 0.78, d.z + 0.1)   // 이름표는 모니터 아래 책상 위에 둔다: 뒷줄 일꾼의 머리를 덮지 않는다
    , sleeping: a.sleeping, unit: this.view.zoom };
  }

  // ---------- 월드 ----------
  disposeWorld() { for (const o of this.owned) o.dispose && o.dispose(); this.owned = []; if (this.world) this.float.remove(this.world.group); }
  buildWorld() {
    this.disposeWorld(); const L = this.L, A = this.assets, g = new THREE.Group(), own = o => (this.owned.push(o), o), ws = []; this.world = { group: g, screens: ws };
    const W = L.xR - L.xL, D = L.zEnd - L.wallZ, cx = (L.xL + L.xR) / 2, cz = (L.wallZ + L.zEnd) / 2;
    const tex = own(plankTexture()); tex.repeat.set(W / 1.8, D / 1.8);
    const side = own(toonMat({ color: 0x3b2d3a })), top = own(toonMat({ map: tex }));
    const slab = new THREE.Mesh(own(new THREE.BoxGeometry(W + 0.2, 0.3, D + 0.2)), [side, side, top, side, side, side]); slab.position.set(cx - 0.1 + 0.1, -0.15, cz + 0.1 - 0.1); slab.receiveShadow = true; g.add(slab);
    const shadow = new THREE.Mesh(own(new THREE.PlaneGeometry(W * 1.5, D * 1.5)), own(new THREE.MeshBasicMaterial({ map: own(radialTexture('rgba(0,0,0,.55)')), transparent: true, depthWrite: false })));
    shadow.rotation.x = -Math.PI / 2; shadow.position.set(cx, -0.9, cz); g.add(shadow);
    const wm = (c) => own(toonMat({ color: c })), cream = wm(0xe8d7c0), teal = wm(0x5f8a93), cap = wm(0xf4ead8), wallH = 2.1, lowH = 0.85;
    const bx = (w, h, d, x, y, z, m) => { const b = new THREE.Mesh(own(new THREE.BoxGeometry(w, h, d)), m); b.position.set(x, y, z); b.receiveShadow = true; b.castShadow = false; g.add(b); return b; };
    bx(W + 0.12, lowH, 0.12, cx - 0.06, lowH / 2, L.wallZ - 0.06, teal); bx(W + 0.12, wallH - lowH, 0.12, cx - 0.06, lowH + (wallH - lowH) / 2, L.wallZ - 0.06, cream); bx(W + 0.2, 0.06, 0.2, cx - 0.06, wallH + 0.03, L.wallZ - 0.06, cap);
    bx(0.12, lowH, D, L.xL - 0.06, lowH / 2, cz, teal); bx(0.12, wallH - lowH, D, L.xL - 0.06, lowH + (wallH - lowH) / 2, cz, cream); bx(0.2, 0.06, D + 0.1, L.xL - 0.06, wallH + 0.03, cz, cap);
    const sky = own(skyTexture()), skyM = own(new THREE.MeshBasicMaterial({ map: sky })), frame = wm(0xf4ead8);
    for (let x = 1.7; x < L.xR - 0.7; x += 2.2) { if (Math.abs(x - 3.9) < 1.35) continue;
      const w = new THREE.Mesh(own(new THREE.PlaneGeometry(1.0, 0.7)), skyM); w.position.set(x, 1.55, L.wallZ + 0.01); g.add(w);
      bx(1.14, 0.06, 0.05, x, 1.93, L.wallZ + 0.02, frame); bx(1.14, 0.06, 0.05, x, 1.17, L.wallZ + 0.02, frame); bx(0.06, 0.8, 0.05, x - 0.54, 1.55, L.wallZ + 0.02, frame); bx(0.06, 0.8, 0.05, x + 0.54, 1.55, L.wallZ + 0.02, frame); bx(0.04, 0.7, 0.04, x, 1.55, L.wallZ + 0.02, frame); }
    const tpl = n => A.office.scene.getObjectByName(n);
    const inst = n => { const t = tpl(n); if (!t) return null; const c = t.clone(true); c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.quaternion.identity();
      c.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false;   // 가구는 그림자를 드리우기만 한다: 받게 하면 책상 윗면이 빗금(그림자 노이즈)으로 덮였다(2026-12-07)
 if (o.material && o.material.name === 'Screen') { o.material = own(o.material.clone()); c.userData.screen = o.material; } } }); return c; };
    const props = [], put = (n, x, z, yaw = 0) => { const o = inst(n); if (!o) return null; o.position.set(x, 0, z); o.rotation.y = yaw; g.add(o); props.push(o); return o; };
    L.desks.forEach((d, i) => { const desk = put('Desk', d.x, d.z, Math.PI); put('Chair', d.seatX, d.seatZ, 0);
      const glow = new THREE.Mesh(own(new THREE.PlaneGeometry(1.0, 0.7)), own(new THREE.MeshBasicMaterial({ map: this.glowTex, color: 0x4dff9a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })));
      glow.rotation.x = -Math.PI / 2; glow.position.set(d.x, 0.45, d.z - 0.14); g.add(glow); (this.world.glowMesh || (this.world.glowMesh = [])).push(glow); ws.push({ screen: desk && desk.userData.screen, glow: glow.material }); });
    const sp = L.spots; put('Bookshelf', sp.shelf.x, L.wallZ + 0.3); put('CoffeeMachine', sp.coffee.x, L.wallZ + 0.3); put('WaterCooler', sp.cooler.x, L.wallZ + 0.3); put('Whiteboard', sp.board.x, L.wallZ + 0.04);
    put('Plant', L.xR - 0.45, L.wallZ + 0.4); put('Plant', L.xL + 0.4, Math.min(L.zs[1] + 0.9, L.zEnd - 0.3)); put('Plant', L.xR - 0.45, L.zEnd - 0.35);
    put('Sofa', L.xL + 0.5, sp.sofa.z, Math.PI / 2); put('Rug', -1.0, sp.sofa.z, Math.PI / 2); put('Beanbag', -1.45, sp.bean.z);
    const lamps = [[L.xL + 0.35, sp.sofa.z - 1.0], [L.xR - 0.9, L.wallZ + 0.9]];
    this.world.lamps = lamps.map(([x, z]) => { put('FloorLamp', x, z); if (COARSE) return null; const pl = new THREE.PointLight(0xffb066, 5, 6, 2); pl.position.set(x, 1.3, z); g.add(pl); return pl; }).filter(Boolean);   // 폰은 스탠드 불빛을 빼다: 빛 하나가 화면의 모든 화소 계산에 더해진다
    this.fx.setRoom({ x0: L.xL + 0.2, x1: L.xR - 0.2, z0: L.wallZ + 0.2, z1: L.zEnd - 0.2 });
    const hull = inkStatic(g, props); if (hull) own(hull.geometry);
    mergeStatic(g, own);
    { const lanes = L.zs.slice(0, L.rows), xs = L.desks.map(d => d.x), x0 = Math.min(...xs) - 0.2, x1 = Math.max(...xs) + 0.2, side = Math.min(x1 + L.dims.deskW / 2 + 0.3, L.xR - 0.3);
      if (this.traffic) for (const w of new Set(this.traffic.owner.values())) if (!(w instanceof Agent)) this.traffic.releaseAll(w);   // 배치를 다시 만들면 옛 DEUX 의 예약을 놓는다: 안 놓으면 통로 한가운데 노드가 영영 막힌다(2026-12-10 실측)
      this.world.deux = lanes.length ? [0xf4f2ee, 0x8fb4ee].slice(0, L.desks.length > 4 ? 2 : 1).map(c => { const r = new Deux(c, lanes, x0, x1, side, () => this.world.deux, () => [...this.agents.values()].filter(a => !a.atSeat).map(a => a.pos), () => [...this.agents.values()].map(a => a.pos)), sh = new THREE.Mesh(this.blobGeo, this.blobMat); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.011; sh.scale.setScalar(0.95); r.root.add(sh); g.add(r.root); return r; }) : []; }
    const tops = new THREE.Group(); g.add(tops); this.world.tops = tops; this.topNodes = []; this.syncTops();
    this.float.add(g); const k = this.key; k.position.set(cx + 4, 8, cz + 3); k.target.position.set(cx, 0, cz);
    const sc = k.shadow.camera, ext = Math.max(W, D) * 0.85; sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 40; sc.updateProjectionMatrix();
    this.renderer.shadowMap.needsUpdate = true;
  }
  syncAgents(rebuilt) {
    const seen = new Set();
    this.sessions.forEach((s, i) => { seen.add(s.pane); let a = this.agents.get(s.pane);
      if (!a) { a = new Agent(this, s); this.agents.set(s.pane, a); a.desk = i; a.spawn(s.state === 'question' || s.state === 'done' || s.state === 'working' || s.state === 'limited' ? s.state : 'idle'); }
      else { a.kind = s.kind; a.dress(s.field || ''); const was = a.desk; a.desk = i;
        if (!rebuilt && a.mode !== 'done' && s.state === 'done') { const d = this.L.desks[i]; this.fx.burst(d.seatX, 1.25, d.seatZ); }   // 방금 끝난 일: 앉아 있는 의자 위에서 색종이
        if (rebuilt || was !== i) a.spawn(s.state === 'idle' ? 'idle' : s.state); }
      a.petCount = (s.pets | 0) + (s.shells | 0); a.setMode(s.state === 'unknown' ? 'idle' : s.state); });
    for (const [p, a] of this.agents) if (!seen.has(p)) { this.traffic.releaseAll(a); a.dispose(); this.agents.delete(p); }   // 사라진 세션의 예약도 놓는다
    this.syncTops(); this.syncPets();
  }
  // 돌고 있는 서브에이전트는 강아지, 배경 쉘은 고양이로 자기 책상 바로 왼쪽 바닥에 둔다(통로 가운데로 나가면 누구 동물인지 헷갈린다. 세션마다 최대 MAX_PETS 마리, 통로가 좁은 세로 화면은 두 마리)
  syncPets() {
    const L = this.L; if (!L) return; const seen = new Set(), cap = L.crop ? 2 : MAX_PETS;
    this.sessions.forEach((s, i) => {
      const d = L.desks[i], dogs = Math.min(s.pets | 0, cap), cats = Math.min(s.shells | 0, cap); if (!d || !(dogs + cats)) return;
      const want = []; for (let k = 0; want.length < cap && k < cap; k++) { if (k < dogs) want.push('dog'); if (k < cats && want.length < cap) want.push('cat'); }   // 둘 다 있으면 번갈아 채워 한쪽이 가려지지 않게
      seen.add(s.pane); let list = this.pets.get(s.pane); if (!list) this.pets.set(s.pane, list = []);
      for (let k = 0; k < Math.max(list.length, want.length); k++) {
        if (list[k] && list[k].kind === want[k]) continue; if (list[k]) this.agentsGroup.remove(list[k].root);
        if (!want[k]) continue; const pet = new Pet(want[k], hash(s.pane) + k * 7), sh = new THREE.Mesh(this.blobGeo, this.blobMat); sh.rotation.x = -Math.PI / 2; sh.position.y = 0.011; sh.scale.setScalar(0.42); pet.root.add(sh); this.agentsGroup.add(pet.root); list[k] = pet; }
      list.length = want.length;
      const e = d.x - L.dims.deskW / 2, h = { x0: e - 0.2, x1: e - 0.06, z0: d.z - L.seatOff + 0.12, z1: d.z + 0.16 }; for (const pet of list) pet.setHome(h); });
    for (const [p, list] of this.pets) if (!seen.has(p)) { for (const pet of list) this.agentsGroup.remove(pet.root); this.pets.delete(p); }
  }
  // 책상 위 분야 장식: 정적 가구 묶음에 섞지 않고 따로 둔다(분야가 바뀌면 이것만 바꾼다). 키보드 왼쪽 뒤 모서리, 책상 윗면 0.42
  syncTops() {
    const g = this.world && this.world.tops; if (!g || !this.L) return; const T = this.topNodes || (this.topNodes = []);
    this.sessions.forEach((s, i) => { const d = this.L.desks[i]; if (!d) return; const F = FIELDS[s.field], want = F ? F.top : '', cur = T[i];
      if (cur && cur.key === want && cur.x === d.x && cur.z === d.z) return; if (cur && cur.obj) g.remove(cur.obj);
      let obj = null, t = F && this.assets.office.scene.getObjectByName('Top_' + F.top); if (t) { obj = t.clone(true); obj.position.set(d.x - 0.36, 0.42, d.z - 0.14); g.add(obj); }
      T[i] = { key: want, obj, x: d.x, z: d.z }; });
    for (let i = this.sessions.length; i < T.length; i++) if (T[i] && T[i].obj) g.remove(T[i].obj); T.length = Math.min(T.length, this.sessions.length);
  }
  updateScreens(t) {
    if (!this.world) return;
    this.sessions.forEach((s, i) => { const w = this.world.screens[i]; if (!w) return; const col = STATE_GLOW[s.state] || STATE_GLOW.idle, on = s.state !== 'idle', pulse = 0.85 + Math.sin(t * (s.state === 'working' ? 3 : 5) + i) * 0.15;
      if (w.screen && w.screen.emissive) { w.screen.emissive.setHex(col); w.screen.emissiveIntensity = on ? 1.1 * pulse : 0.18; if (w.screen.color) w.screen.color.setHex(on ? 0x0a1a14 : 0x34507e); }
      w.glow.color.setHex(col); w.glow.opacity = on ? 0.5 * pulse : 0.05; const gm = this.world.glowMesh && this.world.glowMesh[i]; if (gm) gm.visible = on; });   // 쉬는 책상의 거의 투명한 빛은 그리지 않는다(책상마다 한 번씩 아낀다)
  }
  frame() {
    // 손대지 않을 때는 한 장 걸러 그린다(초당 30장): 일꾼 몸짓은 그 정도로 충분하고 그리는 일이 절반이 된다. 밀기, 확대, 따라가기 중에는 매 장 그린다
    if (!this.tween && !this.dirtyCam && !(this.follow && this.selected) && performance.now() - this.last < 30) return;
    const t0 = performance.now(), dt = Math.min(0.05, (t0 - this.last) / 1000); this.last = t0; this.t += dt;
    if (this.tween) { const T = this.tween, p = Math.min(1, (t0 - T.t0) / T.dur), e = 1 - Math.pow(1 - p, 4), v = this.view; // ease-out quart
      v.tx = T.from.tx + (T.to.tx - T.from.tx) * e; v.tz = T.from.tz + (T.to.tz - T.from.tz) * e; v.zoom = T.from.zoom + (T.to.zoom - T.from.zoom) * e; if (p >= 1) this.tween = null; this.dirtyCam = true; }
    const sel = this.selected && this.agents.get(this.selected);
    // 대화가 열려 있는 일꾼을 카메라가 계속 따라간다(손으로 화면을 밀면 그 대화 동안은 놓아 준다)
    if (this.follow && sel && !this.tween && this.L) { const to = this.centerOn(sel.pos.x, sel.pos.z, this.view.zoom), k = REDUCED ? 1 : 1 - Math.exp(-dt * 5), v = this.view;
      if (Math.abs(to.tx - v.tx) + Math.abs(to.tz - v.tz) > 1e-4) { v.tx += (to.tx - v.tx) * k; v.tz += (to.tz - v.tz) * k; this.clamp(); this.dirtyCam = true; } }
    if (sel) { const age = (performance.now() - (this.selAt || 0)) / 1000, s = REDUCED ? 1 : 1 + 0.35 * Math.exp(-age * 5) * Math.cos(age * 14); this.ring.visible = true;   // 고르는 순간 한 번만 맥박치고 가만히 있는다
      this.ring.position.x = sel.pos.x; this.ring.position.z = sel.pos.z; this.ring.scale.set(s * sel.look.height, s * sel.look.height, 1); } else if (this.ring.visible) this.ring.visible = false;
    const far = COARSE && this.view.zoom < this.fitZoom * 1.5;   // 폰 전체 보기: 손 도구와 몸통 장식의 외곽선을 끈다. 몸, 머리카락, 모자의 외곽선은 남아 윤곽이 굵게 보인다
    for (const a of this.agents.values()) { a.update(dt); if (!a.walking) this.traffic.releaseAll(a);   // 걷지 않는 사람(앉음, 일 바뀜, 넘어짐)은 예약을 쥐지 않는다
      P.copy(a.root.position).project(this.cam); a.root.visible = Math.abs(P.x) < 1.3 && P.y > -1.6 && P.y < 1.2;
      if (a.inkFar !== far) { a.inkFar = far; for (const n of a.inks) n.visible = !far; } }
    if (this.petFar !== far) { this.fx.mat.opacity = far ? 0.4 : 1;   // 전체 보기에서는 떠다니는 빛 알갱이를 흐리게: 작은 점이 화면을 지저분하게 보이게 했다
      this.petFar = far; for (const l of this.pets.values()) for (const p of l) p.inks.forEach(n => n.visible = !far); }   // 화면 밖 일꾼은 그리지 않는다(확대했을 때 대부분이 화면 밖이다)
    if (this.world && this.world.deux) for (const r of this.world.deux) { if (!r.traffic && this.L) r.traffic = { t: this.traffic, L: this.L }; r.update(dt, this.t); if (!this.L) continue;
      if (r.duel) { this.traffic.releaseAll(r); continue; }   // 결투 중에는 길을 쥐지 않는다: 오래 서 있으니 지나가는 사람이 돌아가게 둔다
      const id = this.L.nearest(r.root.position.x, r.root.position.z); this.traffic.occupy(r, id);
      for (const a of this.agents.values()) if (a.task && a.task.k === 'go' && a.curName === 'Idle' && a.trWant === id) { r.yieldTo(a.pos); break; } }   // 내 노드를 기다리는 사람이 있으면 비킨다   // 로봇은 서 있는 길 노드를 점유한다
    for (const list of this.pets.values()) for (const pet of list) pet.update(dt, this.t);
    if (this.L) { const work = [], ask = [];
      this.sessions.forEach((s, i) => { const d = this.L.desks[i], a = this.agents.get(s.pane); if (!d || !a) return; if (s.state === 'working' && a.atSeat) work.push(d); else if (s.state === 'question') ask.push({ pane: s.pane, x: a.pos.x, z: a.pos.z }); });
      this.fx.sparks(work, dt); this.fx.setRings(ask); this.fx.update(dt, this.t);
      if (!REDUCED && this.world && this.world.lamps) this.world.lamps.forEach((pl, i) => { pl.intensity = 5 + Math.sin(this.t * 1.7 + i * 2.1) * 0.3; }); }   // 스탠드 불빛이 살짝 일렁인다
    const all = [...this.agents.values()], w = all.filter(a => a.walking), bots = (this.world && this.world.deux) || [];
    const canFall = true, free = a => !a.ov && !(a.calm > 0);   // 부딪히면 무조건 넘어진다(사용자 2026-12-07). 막 일어난 사람은 2.5초 동안 다시 넘어지지 않는다
    // 서 있는 일꾼(책상 옆에서 묻는 중, 커피 앞, 넘어진 사람과 돕는 사람)과 로봇은 비켜 가야 하는 장애물이다. 걷는 쪽만 밀린다
    const obs = [...all.filter(a => a.ov || (!a.walking && !a.atSeat && a.extraNode < 0)).map(a => ({ p: a.pos, r: a.rad })), ...bots.map(r => ({ p: r.root.position, r: BOT_R }))];   // 종마다 몸 반지름이 다르다(사용자 2026-12-17 "consider collision for the chars")
    for (const a of w) { if (a.ghost > 0) continue; for (const { p: q, r } of obs) { const dx = a.pos.x - q.x, dz = a.pos.z - q.z, d = Math.hypot(dx, dz), R = a.rad + r;
      if (d < R && d > 1e-4) { const f = (R - d) * Math.min(1, dt * 8) / d; a.pos.x += (dx - dz * 0.6) * f; a.pos.z += (dz + dx * 0.6) * f; } } }
    if (canFall) { for (const r of bots) for (const a of w) { if (!free(a) || !free(r)) continue; const q = r.root.position;
      if (Math.hypot(a.pos.x - q.x, a.pos.z - q.z) < 0.9 * (a.rad + BOT_R)) { if (Math.random() < 0.5) { a.fall(1.4); r.hold = 2.6; r.holdYaw = Math.atan2(a.pos.x - q.x, a.pos.z - q.z); }   // 사람이 넘어지면 로봇이 멈춰서 팔을 내밀고
        else { a.help(r); r.fall(a.ov.D); } } }                                                                                                                   // 로봇이 넘어지면 사람이 일으켜 준다
      if (bots.length > 1 && free(bots[0]) && free(bots[1]) && bots[0].root.position.distanceTo(bots[1].root.position) < 0.45) { const [x, y] = Math.random() < 0.5 ? bots : [bots[1], bots[0]]; x.fall(2.6); y.hold = 2.6; y.holdYaw = Math.atan2(x.pos.x - y.pos.x, x.pos.z - y.pos.z); } }
    for (let i = 0; i < w.length; i++) for (let j = i + 1; j < w.length; j++) { if (w[i].ghost > 0 || w[j].ghost > 0 || w[i].ov || w[j].ov) continue;
      const A = w[i].pos, B = w[j].pos, dx = A.x - B.x, dz = A.z - B.z, d = Math.hypot(dx, dz), R = w[i].rad + w[j].rad; if (d < R && d > 1e-4) { const f = (R - d) * 0.5 * Math.min(1, dt * 6) / d;
        // 마주 보고 밀면 둘 다 제자리다: 밀어내는 방향을 각자의 오른쪽으로 조금 틀어 서로 돌아 나가게 한다
        const sx = (dx - dz * 0.6) * f, sz = (dz + dx * 0.6) * f; A.x += sx; A.z += sz; B.x -= sx; B.z -= sz;
        if (d < 0.75 * R && canFall && free(w[i]) && free(w[j])) { const [x, y] = Math.random() < 0.5 ? [w[i], w[j]] : [w[j], w[i]]; y.help(x); x.fall(y.ov.D); } } }
    this.updateScreens(this.t);   // 방 전체를 위아래로 띄우던 움직임은 뺐다: 그림자는 한 번만 굽는데 방이 움직이면 굽던 순간의 높이와 어긋나 책상이 회색 빗금으로 덮였다(2026-12-07)
    if (this.dirtyCam) { this.clamp(); this.applyCam(); } else this.cam.updateMatrixWorld();
    this.renderer.render(this.scene, this.cam);
    const ms = performance.now() - t0; this.stats.push(ms); if (this.stats.length > 240) this.stats.shift();
    this.cb.onFrame && this.cb.onFrame(this.dirtyCam); this.dirtyCam = false;
    if (!this.noAdapt && this.stats.length === 240 && this.t - (this.lastAdapt || 0) > 4) { const avg = this.stats.reduce((a, b) => a + b, 0) / 240; this.lastAdapt = this.t; if (avg > 14 && this.pr > 1) { this.pr = Math.max(1, this.pr - 0.5); this.renderer.setPixelRatio(this.pr); this.renderer.setSize(this.W, this.H, false); this.stats = []; } }
  }
}
