// 사무실 관제(사용자 2026-12-07 "관제해 애들 openrmf gogo"): Open-RMF 의 교통 일정과 협상을 길 그래프 위에 작게 옮긴 것.
// 1) 예약: 길 노드 하나는 한 번에 한 명만 쓴다. 걷는 사람은 지금 노드와 다음 노드(HORIZON 개)를 미리 예약하고, 지나가면 놓는다.
// 2) 협상: 다음 노드가 남의 것이면 기다린다. 서로의 노드를 원하면(맞막힘) 우선순위가 낮은 쪽이 그 노드를 피해 길을 다시 잡는다.
//    오래 기다리면(WAIT_REPLAN 초) 누구든 다시 잡는다. 로봇은 서 있는 노드를 늘 점유한 것으로 친다.
export const HORIZON = 2, WAIT_REPLAN = 1.6, STARVE = 4;

export class Traffic {
  constructor() { this.owner = new Map(); this.held = new Map(); this.seq = 0; this.stats = { waits: 0, replans: 0, deadlocks: 0, waitTime: 0 }; }
  rank(who) { return who.prio !== undefined ? who.prio : (who.trId || (who.trId = ++this.seq)); }   // 먼저 등장한 쪽이 우선
  // who 가 노드를 쓸 수 있으면 예약하고 true. who.prio 는 숫자(작을수록 우선)
  claim(who, id) {
    const o = this.owner.get(id); if (o && o !== who) return false;
    if (!o) { this.owner.set(id, who); (this.held.get(who) || this.held.set(who, new Set()).get(who)).add(id); }
    return true;
  }
  ownerOf(id) { return this.owner.get(id) || null; }
  release(who, id) { if (this.owner.get(id) === who) this.owner.delete(id); const h = this.held.get(who); if (h) h.delete(id); }
  releaseAll(who, keep = null) { const h = this.held.get(who); if (!h) return; for (const id of [...h]) if (id !== keep) this.release(who, id); }
  // 로봇처럼 그래프를 안 쓰는 것: 서 있는 노드 하나만 점유한다(전에 쥐던 노드는 놓는다)
  occupy(who, id) { const h = this.held.get(who); if (h && h.size === 1 && h.has(id)) return; this.releaseAll(who); this.claim(who, id); }
  // 다음 노드로 가도 되나. 안 되면 { wait } 또는 { replan, avoid } 를 돌려준다
  step(who, want, dt) {
    if (this.claim(who, want)) { who.trWait = 0; return { go: true }; }   // trStarve 는 여기서 지우지 않는다: 다시 잡은 길의 첫 노드는 늘 바로 잡혀서 합계가 영영 안 찬다. 걷는 쪽이 실제로 나아갔을 때 지운다
    const o = this.owner.get(want); who.trWait = (who.trWait || 0) + dt; who.trStarve = (who.trStarve || 0) + dt;
    // 밀림 방지(2026-12-10 실측: 사람이 계속 지나가는 통로 노드 앞에서 19초 서 있었다): 다시 잡아도 같은 노드에서 STARVE 초 넘게 기다리면
    // 지나가는 사람에게서 넘겨받는다. 둘이 겹치는 잠깐은 서로 밀어내기가 비껴가게 한다. 서 있는 로봇의 노드는 넘겨받지 않는다(로봇이 비켜 준다)
    if (who.trStarve > STARVE && o && o.walking) { this.release(o, want); this.claim(who, want); who.trWait = 0; who.trStarve = 0; this.stats.steals = (this.stats.steals || 0) + 1; return { go: true }; } this.stats.waitTime += dt; if (who.trWait <= dt) this.stats.waits++;
    const swap = o && o.trWant !== undefined && this.held.get(who) && this.held.get(who).has(o.trWant);   // 맞막힘: 상대가 내 노드를 원한다
    if (swap && this.rank(who) > this.rank(o)) { this.stats.deadlocks++; this.stats.replans++; who.trWait = 0; return { replan: true, avoid: [want] }; }
    if (who.trWait > WAIT_REPLAN) { this.stats.replans++; who.trWait = 0; return { replan: true, avoid: [want] }; }
    return { wait: true };
  }
}

// 자체 시험: node --input-type=module -e "import('./traffic.js').then(m=>console.log(m.selfTest()))"
export function selfTest() {
  const t = new Traffic(), a = { prio: 1 }, b = { prio: 2 }, r = {};
  const ok = [];
  ok.push(t.claim(a, 1) && t.claim(a, 2));                 // a 가 1, 2 예약
  ok.push(!t.claim(b, 2));                                  // b 는 2 를 못 쓴다
  t.claim(b, 3); b.trWant = 2; a.trWant = 3;                // a 는 3, b 는 2 를 원한다(맞막힘)
  const sa = t.step(a, 3, 0.1), sb = t.step(b, 2, 0.1);
  ok.push(!!sa.wait && !!sb.replan && sb.avoid[0] === 2);   // 우선순위가 낮은 b 가 돌아간다
  t.release(a, 2); ok.push(t.claim(b, 2));                  // a 가 놓으면 b 가 쓴다
  t.occupy(r, 5); ok.push(!t.claim(a, 5)); t.occupy(r, 6); ok.push(t.claim(a, 5));   // 로봇은 서 있는 노드만 점유
  const w = { prio: 9 }; t.claim(r, 7); let rep = 0; for (let i = 0; i < 20; i++) if (t.step(w, 7, 0.1).replan) rep++;
  ok.push(rep === 1);                                       // 오래(1.6초 넘게) 막히면 한 번 다시 잡는다
  t.releaseAll(a); ok.push(![...t.owner.values()].includes(a));
  // 밀림 방지: 지나가는 사람들이 번갈아 쥐는 노드라도 STARVE 초 넘게 기다린 사람은 넘겨받는다. 로봇의 노드는 넘겨받지 않는다
  const p1 = { prio: 1, walking: true }, s = { prio: 5 }; t.claim(p1, 20); let got = false;
  for (let i = 0; i < 60 && !got; i++) got = !!t.step(s, 20, 0.1).go;
  ok.push(got && t.ownerOf(20) === s && !t.held.get(p1).has(20));
  const s2 = { prio: 6 }; t.occupy(r, 21); let got2 = false; for (let i = 0; i < 60; i++) got2 = got2 || !!t.step(s2, 21, 0.1).go;
  ok.push(!got2 && t.ownerOf(21) === r);
  return { pass: ok.every(Boolean), ok };
}
