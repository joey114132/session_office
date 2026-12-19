// 서브에이전트는 강아지로, 배경 쉘은 고양이로 그린다: 세션의 책상 옆 작은 구역을 돌아다니는 로우폴리 동물
import { toonMat, ink, ink as INK, hullGeo } from './toon.js';
import * as THREE from '/static/vendor/three.module.min.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const COATS = { dog: [0xd9a066, 0x8b5a2b, 0xf2efe6, 0xb7743f], cat: [0xe8943a, 0x8d8f98, 0x7d8bc9, 0xf0dfc0] };   // 검은 털은 뺐다(위에서 보면 검은 구멍처럼 보였다)
export const MAX_PETS = 4;   // 한 책상 옆에 그리는 최대 마릿수(서브에이전트가 더 많아도 4마리까지만)

let G = null;
const mats = new Map();
const mat = c => { let m = mats.get(c); if (!m) mats.set(c, m = toonMat({ color: c })); return m; };
function geos() {
  return G || (G = { body: new THREE.CapsuleGeometry(0.062, 0.13, 3, 10).rotateX(Math.PI / 2), head: new THREE.SphereGeometry(0.072, 14, 10),
    snout: new THREE.BoxGeometry(0.05, 0.04, 0.06), muzzle: new THREE.SphereGeometry(0.03, 8, 6), ear: new THREE.ConeGeometry(0.03, 0.055, 4),
    flop: new THREE.BoxGeometry(0.022, 0.065, 0.045), leg: new THREE.CylinderGeometry(0.017, 0.015, 0.09, 6).translate(0, -0.045, 0),
    tailC: new THREE.CylinderGeometry(0.011, 0.013, 0.17, 6).translate(0, 0.085, 0), tailD: new THREE.CylinderGeometry(0.01, 0.018, 0.1, 6).translate(0, 0.05, 0),
    dot: new THREE.SphereGeometry(0.011, 6, 5) });
}

export class Pet {
  // kind: 'dog'(서브에이전트) 또는 'cat'(배경 쉘). seed: 같은 세션의 같은 자리는 늘 같은 털색이 되도록 정한 숫자
  constructor(kind, seed) {
    const g = geos(), coat = mat(COATS[kind][seed % 4]), dark = mat(kind === 'dog' ? 0x7a4e2c : 0x5d6390), ink = mat(0x15151a);
    const add = (geo, m, x, y, z, parent = this.root) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); parent.add(o); return o; };
    this.kind = kind; this.root = new THREE.Group(); this.root.scale.setScalar(kind === 'dog' ? 1.5 : 1.3);   // 실제 비율보다 크게: 폰 전체 보기에서도 동물로 읽히게
    this.bodyG = new THREE.Group(); this.root.add(this.bodyG);
    this.inks = []; const line = o => { const h = new THREE.Mesh(o.geometry.userData.hull || (o.geometry.userData.hull = hullGeo(o.geometry)), INK); this.inks.push(h); o.add(h); return o; };   // 강아지와 고양이도 일꾼처럼 굵은 외곽선
    line(add(g.body, coat, 0, 0.135, 0, this.bodyG));
    this.head = new THREE.Group(); this.head.position.set(0, 0.2, 0.12); this.bodyG.add(this.head);
    line(add(g.head, coat, 0, 0, 0, this.head));
    if (kind === 'dog') { add(g.snout, coat, 0, -0.015, 0.075, this.head); add(g.dot, ink, 0, 0, 0.108, this.head); add(g.flop, dark, -0.07, -0.005, 0, this.head); add(g.flop, dark, 0.07, -0.005, 0, this.head); }
    else { add(g.muzzle, coat, 0, -0.02, 0.058, this.head); add(g.dot, mat(0xe58a8a), 0, -0.012, 0.086, this.head); add(g.ear, coat, -0.042, 0.075, 0, this.head); add(g.ear, coat, 0.042, 0.075, 0, this.head); }
    add(g.dot, ink, -0.03, 0.018, 0.064, this.head); add(g.dot, ink, 0.03, 0.018, 0.064, this.head);
    this.legs = [[-0.04, 0.075], [0.04, 0.075], [-0.04, -0.075], [0.04, -0.075]].map(([x, z]) => add(g.leg, coat, x, 0.09, z));
    this.tail = add(kind === 'cat' ? g.tailC : g.tailD, kind === 'cat' ? coat : dark, 0, 0.16, -0.115, this.bodyG); this.tail.rotation.x = -0.7;
    this.home = { x0: 0, x1: 0, z0: 0, z1: 0 }; this.to = null; this.rest = rnd(0, 2); this.yaw = rnd(-1, 1); this.ph = rnd(0, 6); this.placed = false;
  }
  // 돌아다닐 구역(책상 옆 바닥). 구역이 바뀌면 그 안으로 바로 옮긴다
  setHome(h) { const o = this.home; if (this.placed && o.x0 === h.x0 && o.z0 === h.z0 && o.x1 === h.x1 && o.z1 === h.z1) return;
    this.home = h; this.placed = true; this.to = null; this.root.position.set(rnd(h.x0, h.x1), 0, rnd(h.z0, h.z1)); }
  update(dt, t) {
    const p = this.root.position, h = this.home, wag = this.kind === 'dog' ? 9 : 2.2;
    let moving = false;
    if (this.to) { const dx = this.to.x - p.x, dz = this.to.z - p.z, d = Math.hypot(dx, dz), step = (this.kind === 'dog' ? 0.42 : 0.3) * dt;
      if (d <= step) { this.to = null; this.rest = rnd(1.2, 5); } else { p.x += dx / d * step; p.z += dz / d * step; moving = true;
        let e = (Math.atan2(dx, dz) - this.yaw) % (Math.PI * 2); if (e > Math.PI) e -= Math.PI * 2; if (e < -Math.PI) e += Math.PI * 2; this.yaw += e * Math.min(1, dt * 8); } }
    else if ((this.rest -= dt) <= 0) this.to = { x: rnd(h.x0, h.x1), z: rnd(h.z0, h.z1) };
    const s = Math.sin(t * 14 + this.ph);
    this.legs.forEach((l, i) => { l.rotation.x = moving ? (i === 0 || i === 3 ? s : -s) * 0.6 : 0; });
    this.bodyG.position.y = moving ? Math.abs(s) * 0.012 : Math.sin(t * 2 + this.ph) * 0.004;   // 걸을 때는 통통, 쉴 때는 숨쉬기
    this.tail.rotation.z = Math.sin(t * wag + this.ph) * (this.kind === 'dog' ? 0.6 : 0.35);
    this.head.rotation.z = moving ? 0 : Math.sin(t * 0.7 + this.ph) * 0.18;                        // 쉴 때 고개를 갸웃
    this.root.rotation.y = this.yaw;
  }
}

// DEUX 로봇(사용자 2026-12-06: "듀스도 넣어서 활기차게"): 네모난 받침, 오르내리는 기둥, 눈 두 개가 있는 가로 막대, 양 끝에 매달린 팔.
// 책상 줄 뒤 통로를 오가다 멈춰서 손을 흔들거나 기둥을 올렸다 내린다. 굵은 선은 받침, 기둥, 막대, 팔, 손에 두른다(관절 구슬과 눈은 뺀다)
let DG = null;
const dgeos = () => DG || (DG = { base: new THREE.BoxGeometry(0.4, 0.1, 0.4).translate(0, 0.05, 0), top: new THREE.BoxGeometry(0.36, 0.04, 0.36).translate(0, 0.12, 0),
  col: new THREE.CylinderGeometry(0.05, 0.055, 0.5, 10).translate(0, 0.39, 0), rod: new THREE.CylinderGeometry(0.036, 0.036, 0.5, 10).translate(0, -0.25, 0),
  bar: new THREE.CapsuleGeometry(0.07, 0.42, 3, 10).rotateZ(Math.PI / 2), eye: new THREE.BoxGeometry(0.034, 0.08, 0.02),
  arm: new THREE.CylinderGeometry(0.03, 0.028, 0.2, 8).translate(0, -0.1, 0), joint: new THREE.SphereGeometry(0.036, 8, 6), hand: new THREE.BoxGeometry(0.06, 0.09, 0.05).translate(0, -0.045, 0) });
const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1fd3ff });
export const BOT_HAND = [0.27, 0.40];   // 결투 때 무기를 쥔 오른손이 몸 중심에서 옆(x), 앞(z): 어깨를 앞으로 1.2 rad 든 팔(0.49) 끝
export class Deux {
  // lanes: 통로의 z 값들, x0..x1: 통로에서 오갈 범위, side: 줄을 바꿀 때 지나는 세로 통로의 x
  // peers: 로봇 전부, crowd: 자리를 뜬 일꾼의 위치들. 둘 다 관제에 쓴다
  constructor(tint, lanes, x0, x1, side, peers = () => [], crowd = () => [], everyone = () => []) { this.peers = peers; this.crowd = crowd; this.everyone = everyone;
    const g = dgeos(), body = mat(tint), grey = mat(0xb9bfcc);
    const add = (geo, m, x, y, z, parent, line) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); parent.add(o); if (line) o.add(new THREE.Mesh(geo.userData.hull || (geo.userData.hull = hullGeo(geo)), ink)); return o; };
    this.root = new THREE.Group(); this.lanes = lanes; this.x0 = x0; this.x1 = x1; this.side = side;
    add(g.base, grey, 0, 0, 0, this.root, true); add(g.top, body, 0, 0, 0, this.root); add(g.col, body, 0, 0, 0, this.root, true);
    this.lift = new THREE.Group(); this.root.add(this.lift); add(g.rod, body, 0, 0, 0, this.lift);
    add(g.bar, body, 0, 0, 0, this.lift, true); add(g.eye, eyeMat, -0.06, 0.012, 0.068, this.lift); add(g.eye, eyeMat, 0.06, 0.012, 0.068, this.lift);
    this.arms = [-1, 1].map(sx => { const sh = new THREE.Group(); sh.position.set(sx * 0.27, -0.07, 0); this.lift.add(sh); add(g.joint, grey, 0, 0, 0, sh); add(g.arm, body, 0, 0, 0, sh, true);
      const el = new THREE.Group(); el.position.y = -0.2; sh.add(el); add(g.joint, grey, 0, 0, 0, el); add(g.arm, body, 0, 0, 0, el, true); add(g.hand, grey, 0, -0.2, 0, el, true); return { sh, el, sx }; });
    this.lane = Math.floor(rnd(0, lanes.length)); this.root.position.set(rnd(x0, x1), 0, lanes[this.lane]); this.path = []; this.rest = rnd(0, 3); this.act = 0; this.hold = 0; this.holdYaw = 0; this.ov = null; this.calm = 0; this.yaw = 0; this.ph = rnd(0, 6); this.h = 1.02;
  }
  // 다음 지점 쪽으로 0.6 안, 앞쪽 반원에 걷는 일꾼이나 다른 로봇이 있으면 막힌 것이다. 두 로봇이 서로 막으면 먼저 만든 쪽이 지나간다
  blocked(to) { const p = this.root.position, dx = to.x - p.x, dz = to.z - p.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    const ahead = q => { const qx = q.x - p.x, qz = q.z - p.z, r = Math.hypot(qx, qz); return r < 0.6 && qx * ux + qz * uz > 0.1; };
    const ps = this.peers(); if (this.crowd().some(ahead) || ps.some(r => r !== this && ahead(r.root.position) && !(ps.indexOf(r) > ps.indexOf(this) && r.wait > 0))) return true;
    // 관제(traffic.js): 0.45 앞의 길 노드를 다른 누가 예약했으면 사람처럼 기다린다. 오래 막히면 아래 update 가 길을 버리고 다시 고른다
    const tr = this.traffic; if (!tr) return false; const id = tr.L.nearest(p.x + ux * 0.45, p.z + uz * 0.45), o = tr.t.ownerOf(id);
    return !!o && o !== this; }
  get pos() { return this.root.position; }
  // 비켜 주기(사용자 2026-12-10 "듀스가 잘 안움직여서 캐릭터들이 정체"): 누가 내가 선 길 노드를 기다리면 쉬던 걸 멈추고 그 사람 반대쪽으로 비킨다.
  // 통로 끝이라 그쪽으로 갈 수 없으면 다른 통로로 옮긴다. 이미 가는 중이면 그대로 간다
  yieldTo(q) { if (this.duel || this.ov || this.hold > 0 || (this.path.length && !(this.wait > 0))) return;
    const p = this.root.position, dir = Math.sign(p.x - q.x) || 1, x = p.x + dir * rnd(1.2, 2.2);
    if (x >= this.x0 && x <= this.x1) { this.path = [{ x, z: p.z }]; this.wait = 0; return; }
    const n = (this.lane + 1 + Math.floor(rnd(0, this.lanes.length - 1))) % this.lanes.length; if (n === this.lane) return;
    this.path = [{ x: this.side, z: p.z }, { x: this.side, z: this.lanes[n] }, { x: rnd(this.x0, this.x1), z: this.lanes[n] }]; this.lane = n; this.wait = 0; }
  // 넘어졌다가 D 초 뒤 혼자 다시 선다(누가 팔을 내밀거나 허리를 숙여 돕는 동안)
  fall(D) { this.ov = { t: 0, D }; this.path = []; }
  // 결투(사용자 2026-12-10 "듀스랑도 싸울수 있게"): 일꾼이 걸어와 마주 서면 그 자리에 멈춰 기둥을 조금 낮추고, 오른손에 장난감 무기를 들고
  // 바퀴로 밀고 나가며 찌른다. 박자와 찌르는 길이는 상대 일꾼의 duel() 이 정해 this.dp 에 넣는다. 일꾼이 사라져도 붙잡혀 있지 않게 시간이 지나면 스스로 끝낸다
  duelStep(dt) { const D = this.duel, a = D.a, at = this.duelAt, p = this.root.position, now = performance.now();
    if (D.t0 ? now - D.t0 > 20000 : now - D.made > 90000) return this.endDuel();   // 붐비는 길로 오면 40초 넘게 걸린 적이 있다(2026-12-10 실측)
    const dx = a.pos.x - at.x, dz = a.pos.z - at.z, d = Math.hypot(dx, dz) || 1;
    this.duelAim = Math.atan2(dx, dz) - Math.asin(Math.min(0.5, BOT_HAND[0] / d));   // 오른손의 무기 줄이 상대 가운데를 지나게 몸을 조금 비튼다
    let e = (this.duelAim - this.yaw) % (Math.PI * 2); if (e > Math.PI) e -= Math.PI * 2; if (e < -Math.PI) e += Math.PI * 2; this.yaw += e * Math.min(1, dt * 6); this.root.rotation.y = this.yaw;
    const dp = this.dp || { ext: 0, hit: 0, reach: 0.5 }, out = Math.max(0, dp.ext), back = Math.max(0, -dp.ext), won = D.done && !D.win, k = Math.min(1, dt * 6);
    const off = dp.reach * dp.ext - 0.05 * dp.hit; p.x = at.x + Math.sin(this.yaw) * off; p.z = at.z + Math.cos(this.yaw) * off;
    this.h += (0.8 - this.h) * k; this.lift.position.y = this.h; this.lift.rotation.x = 0.15 * out - 0.05 * back - 0.25 * dp.hit;
    for (const r of this.arms) { const hold = r.sx > 0 && !won;
      r.sh.rotation.x += ((hold ? -1.2 : won ? 0 : -0.3) - r.sh.rotation.x) * k; r.sh.rotation.z += ((won ? 2.5 * r.sx : 0.06 * r.sx) - r.sh.rotation.z) * k;
      r.el.rotation.x += ((hold ? 0 : -0.12) - r.el.rotation.x) * k; r.el.rotation.z += (0 - r.el.rotation.z) * k; }
    const s = this.spear; if (s) { s.visible = true; s.position.set(0, -0.27, 0); s.rotation.x = 1.2; } }   // 무기는 오른팔 끝(손)에 붙어 있다: 팔을 앞으로 1.2 든 만큼 되돌려 앞을 향하고, 이기면 팔과 함께 치켜든다
  endDuel() { this.duel = null; this.dp = null; if (this.spear) this.spear.visible = false; this.lift.rotation.x = 0;
    if (this.duelAt) { this.root.position.x = this.duelAt.x; this.root.position.z = this.duelAt.z; } this.rest = rnd(1, 3); this.calm = 1; }
  update(dt, t) {
    if (this.calm > 0) this.calm -= dt;
    if (this.ov) { const v = this.ov, H = Math.PI / 2, up = 0.6 + v.D * 0.55; v.t += dt;
      const tilt = v.t < 0.35 ? (v.t / 0.35) ** 2 * H : v.t < up ? H : Math.max(0, H * (1 - (v.t - up) / 0.5)); this.root.rotation.z = tilt; this.root.position.y = 0.2 * tilt / H;
      if (v.t > up + 0.5) { this.ov = null; this.calm = 2.5; this.root.rotation.z = 0; this.root.position.y = 0; this.rest = rnd(1, 3); } return; }
    if (this.duel) return this.duelStep(dt);
    const p = this.root.position; let moving = false, face = null;
    if (this.hold > 0) { this.hold -= dt; face = this.holdYaw; }   // 부딪혀 넘어진 일꾼 앞에 멈춰 두 팔을 내민다
    else if (this.path.length && this.blocked(this.path[0])) { this.wait = (this.wait || 0) + dt; face = this.yaw;   // 관제: 앞길에 사람이나 로봇이 있으면 멈춰서 양보한다
      if (this.wait > 4) { this.wait = 0; this.path = []; this.rest = rnd(1, 2); } }                                // 4초가 지나도 막혀 있으면 길을 포기하고 다시 고른다
    else if (this.path.length) { this.wait = 0; const to = this.path[0], dx = to.x - p.x, dz = to.z - p.z, d = Math.hypot(dx, dz), step = 0.5 * dt;
      if (d <= step) { p.x = to.x; p.z = to.z; this.path.shift(); if (!this.path.length) { this.rest = rnd(2.5, 6); this.act = Math.floor(rnd(0, 3)); } } else { p.x += dx / d * step; p.z += dz / d * step; moving = true; face = Math.atan2(dx, dz); } }
    else if ((this.rest -= dt) <= 0) { const n = Math.floor(rnd(0, this.lanes.length)), x = rnd(this.x0, this.x1);
      if (this.lanes.length > 1 && this.peers().some(r => r !== this && (r.lane === n || (r.path.length && r.path[r.path.length - 1].z === this.lanes[n])))) { this.rest = 1; return; }   // 관제: 다른 로봇이 있거나 가려는 통로로는 가지 않는다
      if (this.crowd().filter(q => Math.abs(q.z - this.lanes[n]) < 0.45).length >= 2) { this.rest = rnd(1.5, 3); return; }   // 사람이 둘 이상 다니는 통로는 비울 때까지 기다린다   // 같은 줄이면 곧장, 다른 줄이면 옆 통로로 돌아간다
      this.path = n === this.lane ? [{ x, z: p.z }] : [{ x: this.side, z: p.z }, { x: this.side, z: this.lanes[n] }, { x, z: this.lanes[n] }]; this.lane = n; }
    else face = 0;                                                                                  // 쉴 때는 카메라 쪽(책상 쪽)을 본다
    if (face !== null) { let e = (face - this.yaw) % (Math.PI * 2); if (e > Math.PI) e -= Math.PI * 2; if (e < -Math.PI) e += Math.PI * 2; this.yaw += e * Math.min(1, dt * 6); }
    this.root.rotation.y = this.yaw;
    let act = this.hold > 0 ? 2 : this.act; if (act === 0 && this.everyone().some(q => Math.hypot(q.x - this.root.position.x, q.z - this.root.position.z) < 0.75)) act = 1;   // 옆에 사람이 있으면 손을 흔들지 않는다(팔이 머리를 지나갔다)
    const wave = !moving && act === 0, up = !moving && act === 1, k = Math.min(1, dt * 6), s = Math.sin(t * 6 + this.ph);
    this.h += ((up ? 1.02 + 0.16 * (0.5 + 0.5 * Math.sin(t * 2.2 + this.ph)) : 1.02) - this.h) * k; this.lift.position.y = this.h + (moving ? Math.abs(s) * 0.006 : 0);
    for (const a of this.arms) { const w = wave && a.sx > 0, sw = moving ? s * 0.3 * a.sx : 0;
      a.sh.rotation.z += ((w ? 2.5 : 0.06 * a.sx) - a.sh.rotation.z) * k; a.sh.rotation.x += (sw - a.sh.rotation.x) * k; a.el.rotation.z += ((w ? 0.5 * Math.sin(t * 9) : 0) - a.el.rotation.z) * k;
      a.el.rotation.x += ((!moving && act === 2 ? -0.9 - 0.3 * Math.sin(t * 3 + a.sx) : -0.12) - a.el.rotation.x) * k; }   // act 2: 두 팔을 앞으로 들어 까딱인다
  }
}
