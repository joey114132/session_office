// 임시 모델: worker.glb / office.glb 가 없을 때 three.js 도형으로 같은 이름과 계약을 흉내 낸다
import { toonMat } from './toon.js';
import * as THREE from '/static/vendor/three.module.min.js';

const lam = (name, color, o = {}) => { const m = toonMat({ color, ...o }); m.name = name; return m; };
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
const grp = (name, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); return g; };
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r, h, s = 12, r2 = r) => new THREE.CylinderGeometry(r2, r, h, s);

const quat = (x, y, z) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z));
const qTrack = (node, frames) => new THREE.QuaternionKeyframeTrack(`${node}.quaternion`, frames.map(f => f[0]),
  frames.flatMap(f => quat(f[1] || 0, f[2] || 0, f[3] || 0).toArray()));
const pTrack = (node, frames) => new THREE.VectorKeyframeTrack(`${node}.position`, frames.map(f => f[0]), frames.flatMap(f => f.slice(1)));
const loop2 = (dur, a, b) => [[0, ...a], [dur / 2, ...b], [dur, ...a]];

export function standinWorker() {
  const M = { Skin: lam('Skin', 0xf1c9a5), Hair: lam('Hair', 0x3b2d28), Shirt: lam('Shirt', 0xe6e8f2), Pants: lam('Pants', 0x3f4a6b),
    Shoe: lam('Shoe', 0x2b2b3a), Eye: lam('Eye', 0x1b1620), Accent: lam('Accent', 0xffc857) };
  const root = grp('Worker');
  const hips = grp('Hips', 0, 0.34, 0); root.add(hips);
  const torso = grp('Torso'); hips.add(torso);
  const body = mesh(new THREE.CapsuleGeometry(0.1, 0.12, 4, 10), M.Shirt, 0, 0.16, 0); body.scale.z = 0.8; torso.add(body);
  const head = grp('Head', 0, 0.33, 0); torso.add(head);
  head.add(mesh(new THREE.SphereGeometry(0.135, 16, 12), M.Skin, 0, 0.13, 0));
  head.add(mesh(new THREE.SphereGeometry(0.145, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), M.Hair, 0, 0.14, -0.012));
  head.add(mesh(new THREE.SphereGeometry(0.018, 8, 6), M.Eye, 0.05, 0.13, 0.125), mesh(new THREE.SphereGeometry(0.018, 8, 6), M.Eye, -0.05, 0.13, 0.125));
  const hc = grp('Hat_Codex', 0, 0.27, 0); hc.add(mesh(cyl(0.11, 0.09, 12), lam('Accent', 0xf6f6f6), 0, 0.04, 0), mesh(new THREE.SphereGeometry(0.12, 10, 6), lam('Accent', 0xf6f6f6), 0, 0.1, 0));
  const ha = grp('Hat_Agy', 0, 0.27, 0); ha.add(mesh(cyl(0.12, 0.03, 12), M.Accent, 0, 0, 0), mesh(cyl(0.1, 0.1, 12, 0.02), M.Accent, 0, 0.06, 0));
  const hp = grp('Headphones', 0, 0.14, 0); const band = mesh(new THREE.TorusGeometry(0.14, 0.014, 6, 16, Math.PI), M.Accent); hp.add(band);
  hp.add(mesh(cyl(0.04, 0.03), M.Accent, 0.14, 0, 0), mesh(cyl(0.04, 0.03), M.Accent, -0.14, 0, 0)); hp.children[1].rotation.z = hp.children[2].rotation.z = Math.PI / 2;
  [hc, ha, hp].forEach(h => { h.visible = false; head.add(h); });
  const arm = (name, x) => { const a = grp(name, x, 0.27, 0); a.add(mesh(cyl(0.04, 0.22, 8), M.Shirt, 0, -0.11, 0), mesh(new THREE.SphereGeometry(0.05, 8, 6), M.Skin, 0, -0.24, 0)); torso.add(a); return a; };
  arm('ArmL', 0.15); const armR = arm('ArmR', -0.15);
  const cup = grp('Cup', 0, -0.24, 0.06); cup.add(mesh(cyl(0.035, 0.07, 10), lam('Accent', 0xfaf2e6))); cup.visible = false; armR.add(cup);
  const leg = (name, x) => { const l = grp(name, x, 0, 0); l.add(mesh(cyl(0.055, 0.32, 8), M.Pants, 0, -0.17, 0), mesh(box(0.1, 0.05, 0.16), M.Shoe, 0, -0.34, 0.03)); hips.add(l); };
  leg('LegL', 0.07); leg('LegR', -0.07);
  root.traverse(o => { if (o.isMesh) o.castShadow = false; });

  const walk = (arm) => [
    new THREE.AnimationClip(arm ? 'Carry_Coffee' : 'Walk', 0.8, [
      qTrack('LegL', [[0, 0.6], [0.4, -0.6], [0.8, 0.6]]), qTrack('LegR', [[0, -0.6], [0.4, 0.6], [0.8, -0.6]]),
      qTrack('ArmL', [[0, -0.5], [0.4, 0.5], [0.8, -0.5]]),
      arm ? qTrack('ArmR', [[0, -1.3, 0, -0.25], [0.8, -1.3, 0, -0.25]]) : qTrack('ArmR', [[0, 0.5], [0.4, -0.5], [0.8, 0.5]]),
      pTrack('Hips', [[0, 0, 0.34, 0], [0.2, 0, 0.355, 0], [0.4, 0, 0.34, 0], [0.6, 0, 0.355, 0], [0.8, 0, 0.34, 0]]),
      qTrack('Torso', [[0, 0, 0.12], [0.4, 0, -0.12], [0.8, 0, 0.12]]) ])][0];
  const seatLegs = [qTrack('LegL', [[0, -1.5], [1, -1.5]]), qTrack('LegR', [[0, -1.5], [1, -1.5]])];
  const clips = [
    new THREE.AnimationClip('Idle', 3, [pTrack('Hips', loop2(3, [0, 0.34, 0], [0, 0.346, 0])), qTrack('ArmL', loop2(3, [0.04], [-0.04])), qTrack('ArmR', loop2(3, [-0.04], [0.04])), qTrack('Head', loop2(3, [0.03], [-0.03]))]),
    walk(false), walk(true),
    new THREE.AnimationClip('Sit_Type', 0.5, [...seatLegs, pTrack('Hips', [[0, 0, 0.3, 0], [0.5, 0, 0.3, 0]]),
      qTrack('ArmL', loop2(0.5, [-1.05], [-1.2])), qTrack('ArmR', loop2(0.5, [-1.2], [-1.05])), qTrack('Head', loop2(0.5, [0.12], [0.2])), qTrack('Torso', [[0, 0.08], [0.5, 0.08]])]),
    new THREE.AnimationClip('Sit_Sleep', 3, [...seatLegs, pTrack('Hips', [[0, 0, 0.3, 0], [3, 0, 0.3, 0]]),
      qTrack('Torso', loop2(3, [0.45], [0.5])), qTrack('Head', loop2(3, [0.8], [0.9])), qTrack('ArmL', [[0, -0.7], [3, -0.7]]), qTrack('ArmR', [[0, -0.7], [3, -0.7]])]),
    new THREE.AnimationClip('Wave', 1, [qTrack('ArmR', [[0, 0, 0, -2.5], [0.5, 0, 0, -2.95], [1, 0, 0, -2.5]]), qTrack('Head', loop2(1, [0, 0, 0.1], [0, 0, -0.1])), pTrack('Hips', loop2(1, [0, 0.34, 0], [0, 0.36, 0]))]),
    new THREE.AnimationClip('Ask', 1.2, [qTrack('ArmR', loop2(1.2, [0, 0, -2.9], [0, 0, -2.75])), qTrack('Head', [[0, 0, 0, 0.18], [1.2, 0, 0, 0.18]]), pTrack('Hips', loop2(1.2, [0, 0.34, 0], [0, 0.35, 0]))]),
  ];
  return { scene: root, animations: clips, standin: true };
}

export function standinOffice() {
  const root = new THREE.Group();
  const add = (name, fn) => { const g = grp(name); fn(g); root.add(g); };
  const wood = lam('Wood', 0xc9a27a), woodD = lam('WoodD', 0x8d6a4d), white = lam('White', 0xf1ece4), grey = lam('Grey', 0x59607a);
  add('Desk', g => {
    g.add(mesh(box(1.1, 0.04, 0.6), wood, 0, 0.4, 0));
    [[-0.5, -0.26], [0.5, -0.26], [-0.5, 0.26], [0.5, 0.26]].forEach(([x, z]) => g.add(mesh(box(0.05, 0.38, 0.05), woodD, x, 0.19, z)));
    g.add(mesh(box(0.5, 0.3, 0.035), lam('Bezel', 0x232838), 0, 0.6, -0.12), mesh(box(0.08, 0.14, 0.06), grey, 0, 0.5, -0.12));
    const scr = toonMat({ color: 0x0c1020, emissive: 0x2a3550, emissiveIntensity: 0.4 }); scr.name = 'Screen';
    g.add(mesh(new THREE.PlaneGeometry(0.44, 0.24), scr, 0, 0.6, -0.1));
    g.add(mesh(box(0.34, 0.015, 0.11), lam('Key', 0x3a4156), 0, 0.427, 0.14), mesh(cyl(0.035, 0.07), lam('Accent', 0xf6a5a5), 0.38, 0.455, 0.1));
  });
  add('Chair', g => {
    g.add(mesh(box(0.4, 0.05, 0.4), lam('Seat', 0x5f7fb8), 0, 0.245, 0), mesh(box(0.4, 0.34, 0.05), lam('Seat', 0x5f7fb8), 0, 0.46, -0.2),
      mesh(cyl(0.025, 0.22), grey, 0, 0.12, 0), mesh(cyl(0.2, 0.03, 10, 0.17), grey, 0, 0.02, 0));
  });
  add('Plant', g => { g.add(mesh(cyl(0.14, 0.26, 10, 0.1), lam('Pot', 0xe7a98b), 0, 0.13, 0));
    [[0, 0.5, 0, 0.2], [0.1, 0.4, 0.05, 0.14], [-0.1, 0.42, -0.04, 0.15]].forEach(([x, y, z, r]) => g.add(mesh(new THREE.SphereGeometry(r, 10, 8), lam('Leaf', 0x5fae7a), x, y, z))); });
  add('Sofa', g => { const c = lam('Sofa', 0xd98f8f);
    g.add(mesh(box(1.5, 0.22, 0.65), c, 0, 0.17, 0), mesh(box(1.5, 0.4, 0.16), c, 0, 0.42, -0.25), mesh(box(0.14, 0.3, 0.65), c, 0.72, 0.3, 0), mesh(box(0.14, 0.3, 0.65), c, -0.72, 0.3, 0),
      mesh(box(1.3, 0.08, 0.5), lam('Cush', 0xe9a9a9), 0, 0.31, 0.02)); });
  add('CoffeeMachine', g => { g.add(mesh(box(0.42, 0.42, 0.34), lam('Cab', 0x8ea2b8), 0, 0.21, 0), mesh(box(0.3, 0.32, 0.26), lam('Mach', 0x3a3f52), 0, 0.58, 0),
    mesh(box(0.06, 0.05, 0.02), lam('Led', 0xff6b6b), 0.08, 0.64, 0.14), mesh(cyl(0.03, 0.06), white, 0, 0.47, 0.08)); });
  add('WaterCooler', g => { g.add(mesh(box(0.3, 0.7, 0.3), white, 0, 0.35, 0), mesh(cyl(0.12, 0.3, 14), lam('Jug', 0x8fd3f4, { transparent: true, opacity: 0.85 }), 0, 0.85, 0), mesh(box(0.04, 0.05, 0.04), lam('Tap', 0x5ba3d9), 0, 0.6, 0.16)); });
  add('Bookshelf', g => { g.add(mesh(box(1.1, 1.5, 0.34), woodD, 0, 0.75, 0));
    const cols = [0xe58f8f, 0x8fb7e5, 0xe5d28f, 0x9fd3a7, 0xc9a2e5, 0xf0b27a];
    for (let r = 0; r < 4; r++) { g.add(mesh(box(1.06, 0.03, 0.32), wood, 0, 0.18 + r * 0.36, 0.01));
      for (let i = 0; i < 9; i++) g.add(mesh(box(0.07, 0.24 + ((i * 7 + r * 3) % 5) * 0.015, 0.2), lam('Book', cols[(i + r * 2) % cols.length]), -0.45 + i * 0.11, 0.33 + r * 0.36, 0.04)); } });
  add('Rug', g => { g.add(mesh(cyl(0.9, 0.02, 28), lam('Rug', 0x4b6a8f), 0, 0.01, 0)); g.children[0].scale.z = 0.7; });
  add('FloorLamp', g => { g.add(mesh(cyl(0.12, 0.03), grey, 0, 0.015, 0), mesh(cyl(0.015, 1.2, 6), grey, 0, 0.6, 0),
    mesh(cyl(0.14, 0.24, 14, 0.07), toonMat({ color: 0xffe2a8, emissive: 0xffb866, emissiveIntensity: 1 }), 0, 1.25, 0)); g.children[2].material.name = 'LampGlow'; });
  add('Whiteboard', g => { g.add(mesh(box(1.5, 0.95, 0.04), grey, 0, 1.1, 0), mesh(box(1.42, 0.87, 0.045), white, 0, 1.1, 0.005),
    mesh(box(0.5, 0.025, 0.05), lam('Ink', 0x5b8def), -0.3, 1.25, 0.03), mesh(box(0.7, 0.025, 0.05), lam('Ink', 0xe5738a), -0.2, 1.1, 0.03), mesh(box(0.4, 0.025, 0.05), lam('Ink', 0x3fa66b), -0.35, 0.95, 0.03)); });
  add('Beanbag', g => { const b = mesh(new THREE.SphereGeometry(0.4, 14, 10), lam('Bean', 0xf0c15a), 0, 0.2, 0); b.scale.y = 0.55; g.add(b); });
  return { scene: root, animations: [], standin: true };
}
