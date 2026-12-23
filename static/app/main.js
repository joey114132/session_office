// 세션 사무실 진입점: 폴링, 헤더, 아래 세션 띠, 표시(! ?)와 이름표 오버레이, 계정 메뉴, 뒤로가기 층
import { initSettings } from './prefs.js';
import { Office, loadAssets } from '/static/app/office.js';
import { createChat } from '/static/app/chat.js';
import { lookFor, dressFor, fieldLabel } from '/static/app/look.js';
import { createViewer } from '/static/app/viewer.js';
import { createManage } from '/static/app/manage.js';
import { createFind } from '/static/app/find.js';

const $ = id => document.getElementById(id);
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const LABEL = { working: "작업 중", done: "끝남", question: "질문 있음", idle: "쉬는 중", limited: "한도" };
const COLOR = { working: "var(--work)", done: "var(--done)", question: "var(--ask)", idle: "var(--idle)", limited: "var(--lim)" };
const MARK = { done: "!", question: "?" };
const PANEL = matchMedia("(min-width:1000px),(orientation:landscape) and (max-height:520px)");
let endedAt = (() => { try { return JSON.parse(localStorage.getItem("office.ended") || "{}") || {}; } catch (e) { return {}; } })();   // pane -> 멈춘 시각(ms). 새로고침해도 순서가 유지되게 저장한다
let limitedIds = [], limDismissed = "", sessions = [], selected = null, prev = {}, first = true, audio = null, busy = false, account = null, office = null, flyPane = null;
let openParam = new URLSearchParams(location.search).get("open") || sessionStorage.getItem("office.open"); // 안드로이드 래퍼가 알림을 눌러 들어오면 그 세션을 바로 연다. 스스로 새로고침한 뒤에도 열려 있던 대화를 다시 연다
const PHONE = matchMedia("(max-width:699px),(max-height:520px)");

localStorage.removeItem("so_token");

async function realApi(path, body) {
  const r = await fetch(path, { method: body ? "POST" : "GET", headers: { "X-Office": "1", "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined, cache: "no-store", signal: AbortSignal.timeout(path.startsWith("/api/search") ? 45000 : body ? 30000 : 15000) });   // 끊긴 요청이 단추를 계속 잠그지 않게
  const j = await r.json();
  if (!r.ok && !("ok" in j)) throw new Error(j.error || r.status);
  return j;
}
const api = (path, body) => (window.api || realApi)(path, body); // 시험에서는 window.api 로 바꿔 끼운다

let toastT = 0;
function toast(t) { const e = $("toast"); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { e.hidden = true; }, 4200); }

// ---------- 뒤로가기 층: 시트와 계정 메뉴가 열리면 기록을 하나 쌓고, 안드로이드 뒤로가기가 위에서부터 닫는다 ----------
const layers = []; let ignorePops = 0; const afterPops = [];
function pushLayer(name, close) { history.pushState({ so: name }, ""); layers.push({ name, close }); }
const whenSettled = f => { if (ignorePops > 0) afterPops.push(f); else f(); };   // history.back() 가 끝나기 전에 쌓으면 방금 쌓은 층이 되돌려진다
function popLayer(name) { const i = layers.map(l => l.name).lastIndexOf(name); if (i < 0) return; const top = i === layers.length - 1; layers.splice(i, 1); if (top) { ignorePops++; history.back(); } }
addEventListener("popstate", () => { if (ignorePops > 0) { ignorePops--; if (!ignorePops) afterPops.splice(0).forEach(f => f()); return; } const l = layers.pop(); if (l) l.close(true); });

// ---------- 시트 ----------
const viewer = createViewer({ push: pushLayer, pop: popLayer });
const chat = createChat({ api, refreshState: () => tick(), toast, viewer, paintAvatars: () => paintAvatars() });
const manage = createManage({ api, toast, pushLayer, popLayer, refresh: () => tick() });
const find = createFind({ api, toast, pushLayer, popLayer, nameOf: p => (sessions.find(s => s.pane === p) || {}).name, openPane: p => sessions.some(s => s.pane === p) && (whenSettled(() => window.__openPane(p)), true),
  openWhenReady: async p => { for (let i = 0; i < 30; i++) { if (window.__openPane(p)) return true; await new Promise(r => setTimeout(r, 1000)); await tick(); } return false; } });
initSettings({ pushLayer, popLayer });
const view = s => ({ ...s, color: COLOR[s.state], label: LABEL[s.state], fieldLabel: fieldLabel(s.field) });
// ---------- 세션 닫기: 꾹 눌러 집은 일꾼을 아래 가운데 휴지통에 놓는다 ----------
// 닫은 세션은 ＋ 창의 "닫은 세션 다시 열기"에서 되살릴 수 있다
const overTrash = (x, y) => { const r = $("trash").getBoundingClientRect(), m = 18; return x >= r.left - m && x <= r.right + m && y >= r.top - m && y <= r.bottom + m; };
function holdMove(x, y) { const o = overTrash(x, y); $("dragav").style.translate = `${x}px ${y}px`; $("dragav").classList.toggle("in", o); $("trash").classList.toggle("over", o); }
let holdWarned = false;
function holdStart(pane, x, y) {
  const s = sessions.find(v => v.pane === pane), av = $("dragav"), u = office.avatar(pane); if (!s) return;
  holdWarned = s.state === "working"; $("trash-t").replaceChildren(el("b", "", s.name), " 여기 놓아 닫기" + (holdWarned ? " (아직 일하는 중)" : ""));
  av.style.backgroundImage = u ? `url(${u})` : ""; av.hidden = false; $("trash").classList.add("on"); holdMove(x, y);
}
async function holdDrop(pane, x, y, released) {
  const hit = released && overTrash(x, y), s = sessions.find(v => v.pane === pane); $("dragav").hidden = true; $("dragav").classList.remove("in"); $("trash").classList.remove("on", "over");
  if (hit && s) closeSession(pane, holdWarned);
}
// warned: 닫기 전에 "일하는 중"이라는 경고를 본 경우에만 참. 경고 없이 누른 사이 일을 시작한 세션은 닫지 않는다
async function closeSession(pane, warned) {
  const s = sessions.find(v => v.pane === pane); if (!s) return;
  let r; try { r = await api("/api/session", { action: "close", pane, force: !!warned }); } catch (e) { r = { ok: false }; }
  toast(r && r.ok ? "“" + s.name + "” 세션을 닫았습니다" : r && r.detail === "working" ? "그 사이 일을 시작했습니다. 닫으려면 다시 해 주세요" : "닫지 못했습니다");
  if (r && r.ok) { if (chat.pane === pane) closeSheet(); for (const ms of [800, 2500]) setTimeout(() => tick(), ms); }
}
// ---------- 세션 박스를 꾹 누르면(또는 오른쪽 클릭) 뜨는 메뉴: 이름 바꾸기, 세션 닫기 ----------
let cmPane = null, cmArm = 0, cmSkipClick = 0, cmWarned = false;
function cmClose(fromPop) { const m = $("cardmenu"); if (m.hidden) return; m.hidden = true; cmPane = null; cmArm = 0; if (!fromPop) popLayer("cardmenu"); }
function cmOpen(pane, card) {
  const s = sessions.find(v => v.pane === pane), m = $("cardmenu"); if (!s) return; if (!m.hidden) cmClose();
  cmPane = pane; cmArm = 0; $("cm-name").textContent = s.name; $("cm-kill").textContent = "세션 닫기"; $("cm-kill").classList.remove("arm"); m.hidden = false;
  const r = card.getBoundingClientRect(), mw = m.offsetWidth, mh = m.offsetHeight, side = PANEL.matches && r.right + mw + 16 < innerWidth;   // 왼쪽 열이면 박스 오른쪽에, 아래 띠면 박스 위에
  m.style.left = Math.round(side ? r.right + 8 : Math.min(Math.max(8, r.left), innerWidth - mw - 8)) + "px";
  m.style.top = Math.round(side ? Math.min(Math.max(8, r.top), innerHeight - mh - 8) : Math.max(8, r.top - mh - 8)) + "px";
  if (navigator.vibrate) navigator.vibrate(15); pushLayer("cardmenu", () => cmClose(true)); $("cm-rename").focus({ preventScroll: true });
}
$("cm-rename").onclick = () => { const p = cmPane; cmClose(); if (p) { openSheet(p, { fly: true }); chat.rename(); } };
$("cm-kill").onclick = () => {
  const p = cmPane, s = sessions.find(v => v.pane === p), k = $("cm-kill"); if (!s) return cmClose();
  if (!cmArm) { cmArm = Date.now(); cmWarned = s.state === "working"; k.textContent = "정말 닫기" + (cmWarned ? " (일하는 중)" : ""); k.classList.add("arm"); return; }   // 한 번 더 눌러야 닫힌다
  if (Date.now() - cmArm < 400) return; cmClose(); closeSession(p, cmWarned);
};
$("cardmenu").onkeydown = e => { if (e.key === "Escape") { e.stopPropagation(); cmClose(); } };
document.addEventListener("pointerdown", e => { if (!$("cardmenu").hidden && !$("cardmenu").contains(e.target)) cmClose(); });
// 창이 좁아 세션 띠가 가로로 놓이면 마우스 휠의 세로 굴림을 가로 넘김으로 바꾼다 (user 2026-12-21 "마우스로는 안됨")
for (const id of ["strip", "queue"]) $(id).addEventListener("wheel", e => {
  const s = e.currentTarget;
  if (e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || s.scrollWidth <= s.clientWidth + 1 || getComputedStyle(s).overflowX === "hidden") return;
  s.scrollLeft += e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY; e.preventDefault();
}, { passive: false });
{ const strip = $("strip"); let t = 0, sx = 0, sy = 0; const stop = () => { clearTimeout(t); t = 0; };
  strip.addEventListener("pointerdown", e => { const c = e.target.closest(".card"); stop(); if (!c || !c.dataset.pane || e.button) return; sx = e.clientX; sy = e.clientY;
    t = setTimeout(() => { t = 0; cmSkipClick = Date.now(); cmOpen(c.dataset.pane, c); }, 500); });
  strip.addEventListener("pointermove", e => { if (t && Math.hypot(e.clientX - sx, e.clientY - sy) > 8) stop(); });   // 띠를 밀어 넘기는 중이면 꾹 누르기가 아니다
  for (const n of ["pointerup", "pointercancel", "pointerleave"]) strip.addEventListener(n, stop);
  strip.addEventListener("contextmenu", e => { const c = e.target.closest(".card"); if (!c || !c.dataset.pane) return; e.preventDefault(); stop(); if ($("cardmenu").hidden) { cmSkipClick = Date.now(); cmOpen(c.dataset.pane, c); } });
  strip.addEventListener("click", e => { if (Date.now() - cmSkipClick < 700) { e.stopPropagation(); e.preventDefault(); } }, true);   // 꾹 누른 손을 뗄 때 오는 click 으로 대화가 열리지 않게
}
function openSheet(pane, o = {}) {
  const s = sessions.find(x => x.pane === pane); if (!s) return; closeAcct();
  const was = !!chat.pane; selected = pane; if (!was) { openedAt = performance.now(); backView = office && office.L ? { ...office.view, moved: office.userMoved } : null; }   // 닫을 때 돌아갈 화면
  document.body.classList.add("open"); sessionStorage.setItem("office.open", pane); if (!was) pushLayer("sheet", () => closeSheet(true));
  if (office) { office.setSelected(pane); office.lockLayout = true; office.resize(); }   // 패널이 열려 무대가 줄어든 크기를 먼저 반영한 뒤 카메라 목표를 잡는다
  if (office) office.follow = true; flyPane = pane; tryFly();   // 열면 그 일꾼에게 다가가고, 열려 있는 동안 따라간다
  chat.open(pane, view(s)); find.opened(pane); render();
}
// 안드로이드 앱이 알림을 눌렀을 때 이미 떠 있는 페이지에서 그 세션을 연다(새로고침 없음, 다른 대화의 쓰던 글은 세션별 초안이라 그대로). 디버그용이 아니라 항상 있다
window.__openPane = pane => {
  if (first) { openParam = String(pane); return true; }   // 첫 상태를 받기 전이면 받자마자 연다
  if (!sessions.some(s => s.pane === pane)) return false;
  openSheet(pane, { fly: true }); return true;
};
function closeSheet(fromPop) {
  if (!chat.pane) return; closeAcct(); chat.close(); sessionStorage.removeItem("office.open"); document.body.classList.remove("open"); selected = null; if (office) { office.setSelected(null); office.follow = false; }
  if (!fromPop) popLayer("sheet");
  // 닫으면 열기 전 화면으로 돌아간다(전체 보기였으면 전체 보기로): 다가간 채로 남으면 매번 손으로 줌 아웃해야 한다
  const bv = backView; backView = null;
  $("t").blur(); setTimeout(() => { if (office) { office.lockLayout = false; office.resize(); if (bv && office.L) { if (bv.moved) { office.userMoved = true; office.animTo({ tx: bv.tx, tz: bv.tz, zoom: bv.zoom }, 400); } else office.resetView(); } } render(); }, 0);
}
// 위쪽 ?, ! 숫자를 누르면 그 상태의 다음 세션을 연다(사무실에서 누구인지 찾지 않아도 된다)
for (const k of ["question", "done"]) { const e = $("c-" + k).parentElement; e.setAttribute("role", "button"); e.tabIndex = 0; e.classList.add("jump");
  const go = () => { const l = sessions.filter(s => s.state === k); if (!l.length) { toast(k === "question" ? "질문 중인 세션이 없습니다" : "끝난 세션이 없습니다"); return; }
    const n = l[(l.findIndex(s => s.pane === (chat.pane || lastJump)) + 1) % l.length]; lastJump = n.pane; openSheet(n.pane, { fly: true }); };   // 닫고 다시 눌러도 방금 본 세션의 다음으로 간다
  e.onclick = go; e.onkeydown = ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); go(); } }; }
function tryFly() { if (flyPane && office && office.L && office.agents.has(flyPane)) { office.focus(flyPane, 400); flyPane = null; } }
// 터치로 일꾼을 누르면 손을 뗄 때 대화가 열리고, 같은 터치의 click 이 조금 뒤에 막 나타난 배경에 떨어진다. 그 click 으로는 닫지 않는다
let openedAt = 0, backView = null, autoAt = 0, lastJump = null;
$("close").onclick = () => closeSheet(); $("shade").onclick = () => { if (performance.now() - openedAt > 500) closeSheet(); };
$("skip").onclick = () => { const pane = chat.pane, s = sessions.find(x => x.pane === pane); if (pane) api("/api/ack", { pane, seq: s ? s.seq : undefined }).then(tick).catch(() => {}); };   // 화면에 그린 상태의 seq 까지만 넘긴다

// ---------- 화면 ----------
function render() {
  $("empty").hidden = sessions.length > 0;
  for (const k of ["question", "done", "working"]) $("c-" + k).textContent = sessions.filter(s => s.state === k).length;
  const q = $("queue"), qk = JSON.stringify(sessions.filter(s => MARK[s.state]).map(s => [s.pane, s.name, s.state]));
  if (q.dataset.k !== qk) { q.dataset.k = qk; q.replaceChildren();                    // 내용이 바뀔 때만 다시 만든다: 폴링마다 갈아치우면 누르던 손가락과 포커스를 잃는다
  sessions.filter(s => MARK[s.state]).forEach(s => {   // 나를 기다리는 세션: 이름과 표시만
    const b = el("button", "chip"); b.type = "button"; b.setAttribute("aria-label", s.name + ", " + LABEL[s.state]);
    const mk = el("b", "", MARK[s.state]); mk.style.background = COLOR[s.state]; if (s.state === "question") mk.style.color = "#fff";
    const qa = el("span", "av"); qa.dataset.pane = s.pane; b.append(qa, mk, el("i", "", s.name)); b.onclick = () => openSheet(s.pane, { fly: true }); q.appendChild(b);
  }); }
  const n = sessions.filter(s => MARK[s.state]).length;
  document.title = (n ? `(${n}) ` : "") + "세션 사무실";
  renderStrip();
  if (office) { office.setSessions(sessions); paintAvatars(); tryFly(); } else renderFlat();
  renderAcct(); renderLimit();
  applyInsets();
}

function renderFlat() {
  const ul = $("flat-list"); ul.replaceChildren();
  [...sessions].sort((a, b) => a.pane.localeCompare(b.pane, undefined, { numeric: true })).forEach(s => {
    const li = el("li"), b = el("button"); b.type = "button";
    const d = el("i", "dot"); d.style.background = COLOR[s.state];
    const t = el("i"), st = el("strong", "", s.name), sm = el("small", "", LABEL[s.state]);
    t.append(st, sm); b.append(d, t);
    if (MARK[s.state]) { const m = el("b", "", MARK[s.state]); m.style.color = COLOR[s.state]; b.append(m); }
    b.onclick = () => openSheet(s.pane); li.appendChild(b); ul.appendChild(li);
  });
}

// ---------- 실제 머리 그림: 3D 일꾼의 머리를 한 번 구워 띠, 대기 칩, 대화 머리글에 쓴다 ----------
function paintAvatars() {
  if (!office) return;
  for (const n of document.querySelectorAll(".av[data-pane]")) { const u = office.avatar(n.dataset.pane); if (u && n.dataset.u !== u) { n.dataset.u = u; n.style.backgroundImage = `url(${u})`; n.classList.add("img"); } }
}

// ---------- 아래 세션 띠(넓은 화면은 왼쪽 열) ----------
const cards = new Map();
function makeCard(s) {
  const b = el("button", "card"); b.type = "button"; const av = el("span", "av"); av.dataset.pane = s.pane; const st = el("span", "st"), tx = el("span", "tx"), nm = el("span", "nm"), fl = el("small", "fl");
  tx.append(nm, fl); b.append(av, tx, st); b.dataset.pane = s.pane; b.onclick = () => openSheet(s.pane, { fly: true }); return { el: b, av, st, nm, fl };
}
function updateCard(c, s) {
  const L = lookFor(s.pane, s.kind), D = dressFor(L, s.field);   // 3D 캐릭터와 같은 머리(분야 도구가 머리를 바꿀 수 있다)
  c.av.style.setProperty("--shirt", `hsl(${L.shirtHue} 50% 64%)`); c.av.style.setProperty("--skin", L.skin); c.av.style.setProperty("--hair", D.hair === "Hair_H" ? L.skin : L.hairColor);
  const fl = fieldLabel(s.field); if (c.fl.textContent !== fl) c.fl.textContent = fl;
  if (c.nm.textContent !== s.name) c.nm.textContent = s.name;
  c.st.className = "st" + (MARK[s.state] ? " mk" : s.state === "limited" ? " lim" : ""); c.st.style.background = COLOR[s.state]; c.st.textContent = MARK[s.state] || (s.state === "limited" ? "한도" : "");
  c.el.dataset.s = s.state; c.el.setAttribute("aria-label", s.name + ", " + fieldLabel(s.field) + " " + LABEL[s.state]);
  if (s.pane === selected) c.el.setAttribute("aria-current", "true"); else c.el.removeAttribute("aria-current");
}
function renderStrip() {
  const strip = $("strip");
  // 사용자 2026-12-07 "활성화된 세션은 제일 위쪽", "최근 꺼진게 ... 위쪽으로": 작업 중인 세션이 맨 앞(이름순), 그다음 멈춘 세션을 가장 최근에 멈춘 것부터
  const byName = (a, b) => a.pane.localeCompare(b.pane, undefined, { numeric: true }), run = s => s.state === "working";
  const list = [...sessions].sort((a, b) => (run(b) - run(a)) || (run(a) ? 0 : (endedAt[b.pane] || 0) - (endedAt[a.pane] || 0)) || byName(a, b));
  const live = new Set(list.map(s => s.pane));
  for (const [p, c] of cards) if (!live.has(p)) { c.el.remove(); cards.delete(p); }
  list.forEach((s, i) => { let c = cards.get(s.pane); if (!c) { c = makeCard(s); cards.set(s.pane, c); } updateCard(c, s);
    if (strip.children[i] !== c.el) strip.insertBefore(c.el, strip.children[i] || null); });
  const c = selected && cards.get(selected);
  if (c && c.el.dataset.scrolled !== selected) { c.el.dataset.scrolled = selected;
    if (strip.scrollWidth > strip.clientWidth + 2 && PANEL.matches === false) strip.scrollTo({ left: c.el.offsetLeft - (strip.clientWidth - c.el.offsetWidth) / 2, behavior: "smooth" });
    else c.el.scrollIntoView({ block: "nearest" }); }
  if (!selected) for (const x of cards.values()) delete x.el.dataset.scrolled;
}

// 헤더, 아래 띠, 왼쪽 열이 차지한 만큼을 카메라에 알린다
function applyInsets() {
  const hdr = document.querySelector("header"), strip = $("strip"), flat = document.body.classList.contains("flat"), root = document.documentElement.style;
  const hh = Math.round(hdr.getBoundingClientRect().height); root.setProperty("--hh", hh + "px");
  const panel = PANEL.matches, sh = flat ? 0 : strip.offsetHeight, sw = flat ? 0 : strip.offsetWidth;
  root.setProperty("--stripH", panel || flat ? "0px" : sh + "px");
  if (office) office.setInsets({ t: hh, b: panel ? 0 : sh, l: panel ? sw : 0, r: panel && matchMedia("(max-height:520px)").matches && !document.body.classList.contains("open") ? 64 : 0 });   // 낮은 가로 화면: 오른쪽 줌 버튼 자리를 비워 책상이 그 밑에 놓이지 않게
}

// ---------- 표시와 이름표 (3D 머리 위치를 화면에 투영) ----------
const ovEls = new Map(), BADGE = 48, TAGH = 44;
function ovFor(s) {
  let e = ovEls.get(s.pane); if (e) return e;
  const dot = el("i", "sdot"), zz = el("span", "zz", "z"), badge = el("button", "badge"), tag = el("button", "tag");
  badge.type = tag.type = "button"; badge.append(el("span"));
  const pill = el("span", "pill"), d = el("i", "dot"), nm = el("b"); pill.append(d, nm); tag.append(pill);
  badge.onclick = tag.onclick = () => openSheet(s.pane);
  // 걷는 일꾼을 따라 움직이면 누르는 사이에 손가락 밑에서 빠져나가 click 이 안 걸린다: 포인터가 올라와 있는 동안은 그 자리에 세운다
  for (const [n, k] of [[badge, "badge"], [tag, "tag"]]) {
    n.addEventListener("pointerenter", () => { e.hold = k; }); n.addEventListener("pointerdown", () => { e.hold = k; });
    for (const ev of ["pointerleave", "pointercancel"]) n.addEventListener(ev, () => { if (e.hold === k) e.hold = null; });
  }
  dot.hidden = zz.hidden = badge.hidden = tag.hidden = true; $("ov").append(dot, zz, badge, tag);
  e = { pane: s.pane, dot, zz, badge, tag, pill, d, nm, tw: 44, tkey: "", bkey: "", pos: {}, rect: {}, hold: null }; ovEls.set(s.pane, e); return e;
}
const setHidden = (n, h) => { if (n.hidden !== h) n.hidden = h; };
const place = (e, n, x, y) => { const t = `translate(${Math.round(x)}px,${Math.round(y)}px)`; if (e.pos[n] !== t) { e.pos[n] = t; e[n].style.transform = t; } };
const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// 이름표 폭은 한 번 재서 고정한다: 글꼴이 늦게 오면 좁게 재져 이름이 잘리므로, 글꼴이 준비되면 다시 재게 한다
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { for (const e of ovEls.values()) e.tkey = ""; });
function overlay() {
  if (!office || !office.L) return;
  const I = office.ins, W = office.W, H = office.H, X0 = I.l + 2, X1 = W - I.r - 2, Y0 = I.t + 2, Y1 = H - I.b - 2, live = new Set(), items = [];
  const zoomedIn = office.view.zoom >= Math.max(office.fitZoom * 1.7, 78), tagMax = zoomedIn ? 150 : 100;
  for (const s of sessions) {
    live.add(s.pane); const a = office.anchors(s.pane); if (!a) continue; const e = ovFor(s), mk = MARK[s.state], sel = s.pane === selected;
    const near = a.head.x > X0 - 20 && a.head.x < X1 + 20 && a.head.y > Y0 - 10 && a.head.y < Y1 + 60;
    // 작업 중과 쉬는 중은 머리 위 작은 색 점 하나만
    const showDot = !mk && near && a.head.x > X0 && a.head.x < X1 && a.head.y > Y0 + 10 && a.head.y < Y1;
    setHidden(e.dot, !showDot);
    const lim = s.state === "limited"; if (e.dot.classList.contains("lim") !== lim) e.dot.classList.toggle("lim", lim);   // 한도에 걸린 세션: 머리 위 회색 빈 배터리
    if (showDot) { const c = lim ? "" : COLOR[s.state]; if (e.dot.style.background !== c) e.dot.style.background = c; place(e, "dot", a.head.x - (lim ? 14 : 5), a.head.y - (lim ? 28 : 14)); }
    const sl = a.sleeping && office.view.zoom > 28 && !mk && showDot && !lim; setHidden(e.zz, !sl); if (sl) place(e, "zz", a.head.x + 8, a.head.y - 20);
    if (!near) { setHidden(e.badge, true); setHidden(e.tag, true); continue; }
    if (mk) { const k = s.state + "|" + s.name; if (e.bkey !== k) { e.bkey = k; e.badge.dataset.s = s.state; e.badge.firstChild.textContent = MARK[s.state]; e.badge.setAttribute("aria-label", s.name + ", " + LABEL[s.state]); }
      items.push({ kind: "badge", e, pr: s.state === "question" ? 4 : 3, w: BADGE, h: BADGE, x: a.head.x - BADGE / 2, y: a.head.y - 16 - BADGE / 2, hx: a.head.x, hy: a.head.y, offs: [[0, 0], [36, 26], [-36, 26], [36, -8], [-36, -8], [56, 0], [-56, 0], [0, -56], [56, -56], [-56, -56], [0, 56]] }); }   // 머리 위가 막히면 자기 머리 바로 옆(오른쪽, 왼쪽)을 먼저 본다
    else setHidden(e.badge, true);
    if (sel || mk || (!PHONE.matches && zoomedIn)) {   // ?와 !는 폰에서도 이름을 붙인다(책상이 다 비슷해서 누구 표시인지 헷갈린다). 자리가 없으면 겹침 정리가 이름표를 버린다
      const tk = s.name + "|" + tagMax + "|" + (sel ? 1 : 0);
      if (e.tkey !== tk) { e.tkey = tk; e.nm.textContent = s.name; e.d.style.background = COLOR[s.state]; e.tag.dataset.sel = sel ? "1" : "0"; e.tag.style.width = ""; e.tag.style.maxWidth = tagMax + "px";
        e.tag.setAttribute("aria-label", s.name + ", " + LABEL[s.state]); e.tag.hidden = false; e.tw = Math.max(TAGH, Math.ceil(e.tag.offsetWidth)); e.tag.style.width = e.tw + "px"; }
      e.d.style.background = COLOR[s.state];
      items.push({ kind: "tag", e, pr: sel ? 5 : mk ? (s.state === "question" ? 4 : 3) : 1, w: e.tw, h: TAGH, x: a.tag.x - e.tw / 2, y: a.tag.y - 14, offs: [[0, 0], [0, 46], [0, 92]] });
    } else setHidden(e.tag, true);
  }
  for (const [p, e] of ovEls) if (!live.has(p)) { e.dot.remove(); e.zz.remove(); e.badge.remove(); e.tag.remove(); ovEls.delete(p); }
  // 겹침 정리: 우선순위가 높은 것부터 놓고, 겹치면 비켜 놓고, 자리가 없으면 이름표는 버린다(표시는 위쪽 띠와 줄에 그대로 있다)
  for (const it of items) if (it.e.hold === it.kind && it.e.rect[it.kind]) it.pr = 9;   // 누르는 중인 것은 먼저, 제자리에
  items.sort((x, y) => y.pr - x.pr || (x.kind === "badge" ? -1 : 1));
  const placed = [], ctl = $("ctl"), heads = [], hw = Math.min(34, Math.max(14, office.view.zoom * 0.34));   // 머리 상자는 화면에 보이는 일꾼 크기를 따른다(멀리서 볼 때 크게 잡으면 표시가 멀리 밀려난다)
  for (const s of sessions) { const a = office.anchors(s.pane); if (a) heads.push({ pane: s.pane, x: a.head.x - hw / 2, y: a.head.y - 12, w: hw, h: hw * 1.4 }); }   // 다른 일꾼의 머리: 표시가 되도록 덮지 않는다
  if (ctl.getClientRects().length) { const r = ctl.getBoundingClientRect(), o = $("stage").getBoundingClientRect(); placed.push({ x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height }); }
  for (const it of items) {
    let ok = it.e.hold === it.kind ? it.e.rect[it.kind] || null : null;
    if (!ok) for (const avoidHeads of it.kind === "badge" ? [true, false] : [false]) {   // 머리를 덜 덮는 자리를 먼저, 없으면 머리를 덮더라도 표시는 놓는다
      for (const [dx, dy] of it.offs) {
        const r = { x: Math.min(Math.max(it.x + dx, X0), X1 - it.w), y: Math.min(Math.max(it.y + dy, Y0), Y1 - it.h), w: it.w, h: it.h };
        if (placed.some(p => hit({ x: r.x - 8, y: r.y - 8, w: r.w + 16, h: r.h + 16 }, p))) continue;   // 눌러도 되는 상자끼리 8px 간격
        if (avoidHeads && heads.some(h => h.pane !== it.e.pane && hit({ x: r.x + 5, y: r.y + 5, w: 38, h: 38 }, h))) continue;
        ok = r; break;
      }
      if (ok) break;
    }
    const node = it.kind === "badge" ? it.e.badge : it.e.tag; setHidden(node, !ok);
    if (ok) { placed.push(ok); it.e.rect[it.kind] = ok; place(it.e, it.kind, ok.x, ok.y);
      if (it.kind === "badge") { const dx = it.hx - (ok.x + BADGE / 2), dy = it.hy - (ok.y + BADGE / 2), len = Math.max(0, Math.hypot(dx, dy) - 4), ang = Math.atan2(-dx, dy);   // 그림 한가운데에서 머리 위 4px 까지(그림 뒤에서 시작)
        const sl = len.toFixed(0) + "px", sa = ang.toFixed(3) + "rad"; if (it.e.sl !== sl) { it.e.sl = sl; it.e.badge.style.setProperty("--sl", sl); } if (it.e.sa !== sa) { it.e.sa = sa; it.e.badge.style.setProperty("--sa", sa); } } }
  }
}

// ---------- 소리와 진동 ----------
function bell(kind) {
  try {
    if (!audio) return;  // 첫 탭에서 만든다: 브라우저는 손짓 전에는 소리를 막는다
    const t = audio.currentTime;
    (kind === "question" ? [880, 660, 880] : [784, 1047]).forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = "sine"; o.frequency.value = f; o.connect(g); g.connect(audio.destination);
      g.gain.setValueAtTime(0.0001, t + i * .16); g.gain.exponentialRampToValueAtTime(.22, t + i * .16 + .02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * .16 + .32); o.start(t + i * .16); o.stop(t + i * .16 + .34);
    });
  } catch (e) {}
  if (navigator.vibrate) navigator.vibrate(kind === "question" ? [90, 60, 90, 60, 90] : [120, 70, 120]);
}

// ---------- 폴링 ----------
async function tick() {
  if (busy) return;  // 한 번에 하나: 늦게 온 답이 새 답을 덮으면 안 된다
  busy = true;
  try {
    const d = await api("/api/state");
    // 페이지가 서버 파일보다 낡았으면(오래 열어 둔 탭) 쓰던 글이 없을 때 스스로 새로 받는다
    window.__alive = Date.now();   // boot.js 가 보는 살아 있다는 표시
    if (!window.__build) { const b = document.querySelector('meta[name="office-build"]'); window.__build = (b && b.content && b.content !== "__BUILD__") ? b.content : d.build; }
    if (d.build && !window.__build) window.__build = d.build;
    else if (d.build && d.build !== window.__build && !($("t") && $("t").value.trim()) && !chat.busy() && !askBusy) { location.reload(); return; }   // 쓰던 글이나 보내기·선택·중단·계정 요청이 오가는 중이 아닐 때만
    if (d.auto && d.auto.at !== autoAt) { if (Date.now() / 1000 - d.auto.at < 120) toast(!d.auto.to ? "사용 한도에 걸렸지만 넘어갈 계정이 없습니다. 다른 계정도 한도에 걸린 상태입니다" : d.auto.failed ? "계정 자동 전환에 실패했습니다: " + d.auto.failed : "사용 한도에 걸려 " + d.auto.to + " 계정으로 자동 전환했습니다" + (d.auto.resumed ? ". " + d.auto.resumed + "개 세션에 이어서 하라고 보냈습니다" : "")); autoAt = d.auto.at; }
    limitedIds = Array.isArray(d.limited) ? d.limited : [];   // 사용 한도에 걸려 멈춘 pane: 끝남이나 질문으로 세지 않고 종을 울리지 않는다
    sessions = d.sessions.map(s => limitedIds.includes(s.pane) ? { ...s, state: "limited" } : LABEL[s.state] ? s : { ...s, state: "idle" }); account = d.account || null; quota = d.quota && Number.isFinite(d.quota.week_left) ? d.quota : null; renderQuota(); $("err").style.display = "none";
    let ring = null;
    for (const s of sessions) {
      if (!first && MARK[s.state] && prev[s.pane] !== s.state && s.pane !== selected) ring = s.state === "question" ? "question" : (ring || "done");
      if (s.state !== "working" && (prev[s.pane] === "working" || (!first && prev[s.pane] === undefined))) endedAt[s.pane] = Date.now();   // 방금 멈춘 세션
      prev[s.pane] = s.state;
    }
    for (const k of Object.keys(endedAt)) if (!sessions.some(s => s.pane === k)) delete endedAt[k];
    try { localStorage.setItem("office.ended", JSON.stringify(endedAt)); } catch (e) {}
    first = false; render(); if (ring) bell(ring);
    if (openParam) { const p = openParam; openParam = null; const u = new URL(location.href); u.searchParams.delete("open"); history.replaceState(history.state, "", u.pathname + u.search + u.hash);
      if (sessions.some(s => s.pane === p)) openSheet(p, { fly: true }); }
    if (chat.pane) { const s = sessions.find(x => x.pane === chat.pane); if (s) chat.update(view(s)); else closeSheet(); }
  } catch (e) {
    $("err").textContent = "서버에 닿지 않습니다: " + e.message; $("err").style.display = "block";
  } finally { busy = false; }
}

// ---------- 한도 안내: 한도에 걸린 세션이 있으면 헤더 아래 한 줄. 다른 계정으로 바꾸면 서버가 멈춘 세션을 이어 간다 ----------
const shortName = e => e.split("@")[0];
function renderLimit() {
  const b = $("lim"), key = limitedIds.slice().sort().join(",");
  if (!limitedIds.length) { limDismissed = ""; setHidden(b, true); return; }
  if (limDismissed === key) { setHidden(b, true); return; }                                   // 닫았으면 한도 목록이 바뀔 때까지 다시 묻지 않는다
  const others = account ? (account.saved || []).filter(e => e !== account.current) : [], go = $("lim-go");
  $("lim-t").textContent = limitedIds.length + "개 세션이 사용 한도에 걸려 멈췄습니다"; setHidden($("lim-s"), others.length < 2);   // 계정이 둘 넘으면 고른 뒤에 일어나는 일을 한 줄 더
  go.hidden = !others.length; go.dataset.email = others.length === 1 ? others[0] : "";
  go.textContent = others.length === 1 ? shortName(others[0]) + "(으)로 바꾸고 이어가기" : "계정 고르기";
  setHidden(b, false);
}
$("lim-go").onclick = () => { const e = $("lim-go").dataset.email; if (e) askSwitch(e); else openAcct(); };
$("lim-x").onclick = () => { limDismissed = limitedIds.slice().sort().join(","); renderLimit(); applyInsets(); };

// ---------- 계정 ----------
const DAY = 864e5;
function expiry(ms) {
  if (!ms) return { text: "", cls: "" };
  const left = ms - Date.now(); if (left <= 0) return { text: "다시 로그인 필요", cls: "gone" };
  const d = new Date(ms); return { text: `로그인 ${d.getMonth() + 1}월 ${d.getDate()}일까지`, cls: left < 5 * DAY ? "soon" : "" };
}
// 주간 사용량: 터미널 상태줄이 보여 주는 "남은 비율"을 그대로 옮긴다. 자세한 것은 계정 메뉴 맨 위에
let quota = null;
function renderQuota() {
  const el = $("quota"), p = $("acct-q"); el.hidden = p.hidden = !quota; if (!quota) return;
  const w = Math.max(0, Math.min(100, quota.week_left)), rs = String(quota.week_reset || "").replace("-", "/");
  el.querySelector(".q7 b").textContent = w + "%"; el.classList.toggle("low", w <= 30 && w > 10); el.classList.toggle("out", w <= 10);
  const full = "주간 한도 " + w + "% 남음" + (rs ? " (" + rs + " 초기화)" : "");
  // 5시간 한도는 그 숫자가 실제로 뜨는 계정(요금제)에서만 같이 보인다. 주간 한도만 뜨는 계정에서는 주간만 보인다
  const has5 = Number.isFinite(quota.five_left), f = has5 ? Math.max(0, Math.min(100, quota.five_left)) : 0, q5 = el.querySelector(".q5");
  const five = has5 ? "5시간 한도 " + f + "% 남음" + (quota.five_reset ? " (" + quota.five_reset + " 초기화)" : "") : "";
  q5.hidden = !has5; el.classList.toggle("two", has5); if (has5) { q5.querySelector("b").textContent = f + "%"; q5.classList.toggle("low", f <= 30 && f > 10); q5.classList.toggle("out", f <= 10); }
  p.textContent = full + (five ? " · " + five : ""); el.title = p.textContent; el.setAttribute("aria-label", p.textContent);
}
function renderAcct() {
  const btn = $("acct-btn"); btn.hidden = !account; if (!account) return;
  const cur = account.current || "", ex = account.expires || {};
  $("acct-cur").textContent = cur ? cur.split("@")[0] : "계정 없음"; $("acct-av").textContent = (cur[0] || "?").toUpperCase();
  btn.setAttribute("aria-label", "Claude 계정: " + (cur || "없음")); btn.classList.toggle("warn", !!cur && expiry(ex[cur]).cls === "gone");
  const ul = $("acct-list"), key = JSON.stringify([cur, (account.saved || []).map(e => [e, expiry(ex[e]).text])]);
  if (ul.dataset.k === key) return; ul.dataset.k = key; ul.replaceChildren();
  (account.saved || []).forEach(email => {
    const li = el("li"), b = el("button"), tx = el("span", "tx"), nm = el("b", "", email), x = expiry(ex[email]); b.type = "button";
    tx.append(nm); if (x.text) tx.append(el("small", x.cls, x.text));
    b.append(el("span", "ck", email === cur ? "✓" : ""), tx);
    if (email === cur) b.setAttribute("aria-current", "true"); else b.onclick = () => askSwitch(email);
    li.appendChild(b); ul.appendChild(li);
  });
}
// 2026 연말 선물 리셋권: claude.ai 설정 화면에서만 쓸 수 있다. 터미널의 /limit-reset 은 5시간 한도만 푸는 다른 기능이라 쓰지 않는다
const RESET_UNTIL = Date.parse("2026-12-24T23:59:00-08:00");
function renderReset() {
  const a = $("acct-reset"); a.hidden = Date.now() > RESET_UNTIL; if (a.hidden) return;
  const cur = account && account.current;
  a.querySelector("small").textContent = "12/25 16:59까지. 열기만 하고 쓰지는 않습니다." + (cur ? " 브라우저가 " + cur + " 로그인인지 확인하세요." : "");
}
function openAcct() {
  renderReset();
  const m = $("acct"), btn = $("acct-btn"), r = btn.getBoundingClientRect(), w = Math.min(320, innerWidth - 20);
  m.hidden = false; btn.setAttribute("aria-expanded", "true"); m.style.top = Math.round(Math.max(r.bottom, document.querySelector("header .top").getBoundingClientRect().bottom) + 6) + "px";
  m.style.maxHeight = "calc(100dvh - " + (parseFloat(m.style.top) + 10) + "px)"; m.style.overflowY = "auto";
  m.style.right = Math.round(Math.min(Math.max(10, innerWidth - r.right), innerWidth - w - 10)) + "px";
  pushLayer("acct", () => closeAcct(true)); (m.querySelector("[aria-current=true]") || m.querySelector("button")).focus();
}
function closeAcct(fromPop, noFocus) {
  const m = $("acct"); if (m.hidden) return; const had = m.contains(document.activeElement); m.hidden = true; $("acct-btn").setAttribute("aria-expanded", "false");
  if (!fromPop) popLayer("acct"); if (had && !noFocus) $("acct-btn").focus();
}
$("acct-btn").onclick = e => { e.stopPropagation(); if ($("acct").hidden) openAcct(); else closeAcct(); };
$("acct").addEventListener("keydown", e => {
  const bs = [...$("acct").querySelectorAll("button, a:not([hidden])")], i = bs.indexOf(document.activeElement); if (!bs.length) return;
  if (e.key === "ArrowDown") { e.preventDefault(); bs[(i + 1) % bs.length].focus(); } else if (e.key === "ArrowUp") { e.preventDefault(); bs[(i - 1 + bs.length) % bs.length].focus(); }
  else if (e.key === "Home") { e.preventDefault(); bs[0].focus(); } else if (e.key === "End") { e.preventDefault(); bs.at(-1).focus(); }
});
document.addEventListener("pointerdown", e => { if (!$("acct").hidden && !$("acct").contains(e.target) && !$("acct-btn").contains(e.target)) closeAcct(false, true); });
let want = null, askBusy = false;
function askSwitch(email) {
  want = email; closeAcct(false, true); $("ask-t").textContent = email + " 계정으로 바꿉니다"; $("ask").hidden = false;
  whenSettled(() => { if (!$("ask").hidden) pushLayer("ask", () => askClose(true)); }); $("ask-no").focus();   // 뒤로가기가 먼저 닫는다. 실수로 바꾸지 않게 처음 초점은 취소
}
function askClose(fromPop) {
  if (askBusy) { if (fromPop) pushLayer("ask", () => askClose(true)); return; }                // 요청이 가는 중에는 닫지 않는다(뒤로가기가 쌓은 층도 되돌린다)
  if ($("ask").hidden) return; $("ask").hidden = true; want = null; if (!fromPop) popLayer("ask"); if (!$("acct-btn").hidden) $("acct-btn").focus();
}
$("ask-no").onclick = () => askClose();
$("ask-yes").onclick = async () => {
  const email = want; if (!email || askBusy) return; askBusy = true; $("ask-no").disabled = $("ask-yes").disabled = true; $("ask-yes").textContent = "바꾸는 중…";
  try {
    const r = await api("/api/account", { email });
    const n = Array.isArray(r.resumed) ? r.resumed.length : Number(r.resumed) || 0;
    toast(r.ok ? "계정을 바꿨습니다" + (n ? `. ${n}개 세션이 이어서 진행합니다` : "") : "바꾸지 못했습니다: " + (r.detail || ""));
  } catch (e) { toast("바꾸지 못했습니다: " + e.message); }
  finally { askBusy = false; $("ask-no").disabled = $("ask-yes").disabled = false; $("ask-yes").textContent = "바꾸기"; askClose(); }
  tick();
};

// ---------- 공통 ----------
addEventListener("pointerdown", () => {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === "suspended") audio.resume(); } catch (e) {}
});
// Ctrl+화살표로 띠의 이전, 다음 세션 열기(사용자 2026-12-07). 글을 쓰는 중에는 Ctrl+←/→ 가 낱말 이동이라 Ctrl+↑/↓ 만 받는다
document.addEventListener("keydown", e => {
  if (!e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return;
  const typing = e.target.closest && e.target.closest("textarea, input, [contenteditable=true]");
  if (typing && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return;
  if (!$("ask").hidden || !$("acct").hidden) return;
  const order = [...$("strip").querySelectorAll(".card[data-pane]")].map(c => c.dataset.pane); if (!order.length) return;
  const i = order.indexOf(chat.pane), next = order[i < 0 ? (d > 0 ? 0 : order.length - 1) : (i + d + order.length) % order.length];
  e.preventDefault(); if (next !== chat.pane) openSheet(next);
  const card = $("strip").querySelector(`.card[data-pane="${CSS.escape(next)}"]`); if (card) card.scrollIntoView({ block: "nearest", inline: "nearest" });
});
document.addEventListener("keydown", e => { if (e.key !== "Escape") return; if (!$("ask").hidden) askClose(); else if (!$("acct").hidden) closeAcct(); else closeSheet(); });
document.addEventListener("visibilitychange", () => { if (office) office.setActive(!document.hidden); if (!document.hidden) tick(); });
$("zin").onclick = () => office && office.zoomBy(1.4);
$("zout").onclick = () => office && office.zoomBy(1 / 1.4);
$("zfit").onclick = () => office && office.resetView();

function glOk() { try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch (e) { return false; } }

async function boot() {
  const hdr = document.querySelector("header"); new ResizeObserver(applyInsets).observe(hdr); new ResizeObserver(applyInsets).observe($("strip"));
  addEventListener("resize", applyInsets); PANEL.addEventListener("change", applyInsets);
  if (!location.search.includes("flat") && glOk()) {
    try {
      office = new Office($("stage"), { onPick: pane => openSheet(pane), onFrame: overlay, onHold: holdStart, onDrag: holdMove, onDrop: holdDrop });
      if (location.search.includes("debug")) window.__office = office; applyInsets();
      office.setAssets(await loadAssets());
      office.setSessions(sessions); tryFly();
      $("boot").classList.add("gone"); setTimeout(() => $("boot").remove(), 400);
    } catch (e) { console.error(e); office = null; }
  }
  if (!office) { document.body.classList.add("flat"); const b = $("boot"); if (b) b.remove(); renderFlat(); }
  applyInsets(); tick(); setInterval(() => { if (!document.hidden) tick(); }, 3000);
}
boot();
