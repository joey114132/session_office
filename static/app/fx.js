// 사무실 장면의 효과: 빛 속 먼지, 일하는 모니터에서 올라오는 불티, 끝났을 때 색종이, 질문 바닥 고리
import * as THREE from '/static/vendor/three.module.min.js';

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rnd = (a, b) => a + Math.random() * (b - a);
const N = 420, DUST = 28;                          // 입자 풀 크기. 앞쪽 DUST 개는 늘 떠 있는 먼지, 나머지는 불티와 색종이가 돌려 쓴다
const CONFETTI = [0xffc83d, 0xff6b88, 0x4dff9a, 0x6bb8ff, 0xffffff];
const tmp = new THREE.Color();

export class Fx {
  // tex: 둥근 빛 그림(사무실이 이미 가진 것), pr: 화면 배율
  constructor(parent, tex, pr) {
    this.pos = new Float32Array(N * 3); this.col = new Float32Array(N * 3); this.p = [];
    for (let i = 0; i < N; i++) { this.p.push({ life: 0, max: 1, vx: 0, vy: 0, vz: 0, g: 0, r: 0, gr: 0, b: 0, kind: 0 }); this.pos[i * 3 + 1] = -99; }
    const geo = this.geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    this.mat = new THREE.PointsMaterial({ size: 7 * pr, map: tex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: false });
    this.points = new THREE.Points(geo, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 4; parent.add(this.points);
    this.ringGeo = new THREE.RingGeometry(0.34, 0.4, 40); this.rings = new Map(); this.parent = parent; this.next = DUST; this.box = null; this.spark = 0;
  }
  // 방의 크기가 정해지면 먼지를 그 안에 흩어 놓는다
  setRoom(box) { this.box = box; if (REDUCED) return; for (let i = 0; i < DUST; i++) this.seedDust(i, true); }
  seedDust(i, anywhere) {
    const b = this.box, q = this.p[i]; q.kind = 1; q.max = rnd(7, 14); q.life = anywhere ? rnd(0, q.max) : q.max; q.vx = rnd(-0.02, 0.02); q.vy = rnd(0.005, 0.03); q.vz = rnd(-0.02, 0.02); q.g = 0;
    q.r = 1.0; q.gr = 0.78; q.b = 0.5; this.pos[i * 3] = rnd(b.x0, b.x1); this.pos[i * 3 + 1] = rnd(0.3, 1.9); this.pos[i * 3 + 2] = rnd(b.z0, b.z1);
  }
  emit(x, y, z, vx, vy, vz, life, hex, g = 0) {
    const i = this.next; this.next = this.next + 1 >= N ? DUST : this.next + 1; const q = this.p[i]; tmp.setHex(hex);
    q.kind = 2; q.life = q.max = life; q.vx = vx; q.vy = vy; q.vz = vz; q.g = g; q.r = tmp.r; q.gr = tmp.g; q.b = tmp.b; this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
  }
  // 일이 끝난 순간: 머리 위에서 색종이가 터진다
  burst(x, y, z) { if (REDUCED) return; for (let k = 0; k < 36; k++) { const a = rnd(0, Math.PI * 2), s = rnd(0.35, 1.1); this.emit(x + rnd(-0.1, 0.1), y + rnd(-0.08, 0.08), z + rnd(-0.1, 0.1), Math.cos(a) * s, rnd(1.2, 2.4), Math.sin(a) * s, rnd(0.9, 1.5), CONFETTI[k % CONFETTI.length], 3.4); } }
  // 일하는 책상의 모니터 양옆에서 가끔 불티가 올라온다
  sparks(desks, dt) {
    if (REDUCED || !desks.length) return; this.spark -= dt; if (this.spark > 0) return; this.spark = 0.16 / Math.sqrt(desks.length);
    const d = desks[Math.floor(Math.random() * desks.length)]; this.emit(d.x + (Math.random() < 0.5 ? -1 : 1) * rnd(0.2, 0.3), 0.6, d.z - 0.1, rnd(-0.04, 0.04), rnd(0.22, 0.4), rnd(-0.03, 0.03), rnd(1.0, 1.6), 0x4dff9a);
  }
  // 질문 중인 일꾼의 발밑에 퍼져 나가는 분홍 고리. list: [{pane, x, z}]
  setRings(list) {
    const seen = new Set();
    for (const s of list) { seen.add(s.pane); let r = this.rings.get(s.pane);
      if (!r) { r = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: 0xff6b88, transparent: true, depthWrite: false, side: THREE.DoubleSide })); r.rotation.x = -Math.PI / 2; r.renderOrder = 2; this.parent.add(r); this.rings.set(s.pane, r); }
      r.position.set(s.x, 0.02, s.z); }
    for (const [p, r] of this.rings) if (!seen.has(p)) { this.parent.remove(r); r.material.dispose(); this.rings.delete(p); }
  }
  update(dt, t) {
    for (const r of this.rings.values()) { const k = REDUCED ? 0.4 : (t * 0.7) % 1, e = 1 - (1 - k) * (1 - k); r.scale.setScalar(0.7 + e * 1.3); r.material.opacity = REDUCED ? 0.6 : 0.85 * (1 - k); }   // 빠르게 퍼지고 천천히 사라진다
    const P = this.pos, C = this.col;
    for (let i = 0; i < N; i++) { const q = this.p[i]; if (q.life <= 0) continue; q.life -= dt;
      if (q.life <= 0) { if (q.kind === 1 && this.box) this.seedDust(i, false); else { P[i * 3 + 1] = -99; C[i * 3] = C[i * 3 + 1] = C[i * 3 + 2] = 0; } continue; }
      q.vy -= q.g * dt; P[i * 3] += q.vx * dt; P[i * 3 + 1] += q.vy * dt; P[i * 3 + 2] += q.vz * dt;
      const u = q.life / q.max, a = q.kind === 1 ? 0.14 * Math.sin(u * Math.PI) * (0.6 + 0.4 * Math.sin(t * 2 + i)) : Math.min(1, u * 2.2);   // 먼지는 은은하게 깜빡이고, 나머지는 끝에서 꺼진다
      C[i * 3] = q.r * a; C[i * 3 + 1] = q.gr * a; C[i * 3 + 2] = q.b * a; }
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true;
  }
}
