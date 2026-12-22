// 대화 시트: 자체 폴링(~800ms, since 스탬프), id 로 제자리 갱신, 안전한 Markdown, 세션별 보내기 상태, 서버 추천 답, 키보드 대응
import { render as renderMd, linkify } from './md.js';
import { createMedia } from './media.js';

const $ = id => document.getElementById(id);
const norm = s => String(s).replace(/\s+/g, ' ').trim();
const NEUTRAL = ['계속 진행해', 'ㅇㅋ'];
const coarse = matchMedia('(pointer:coarse)'), phone = matchMedia('(max-width:700px)');
// 터미널 화면을 herdr 와 같은 칸 격자로: 넓은 글자(한글, 한자, 전각, 이모지)를 정확히 2칸 폭에 넣는다
// (고정폭 글꼴에 없는 글자는 다른 글꼴로 그려져 폭이 어긋나고, 오른쪽 미리보기 상자 같은 세로줄이 틀어졌다. 사용자 2026-12-10)
const WIDE = /[\u1100-\u115f\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}]/u;
function termFill(pre, text) {
  if (pre._raw === text) return false; pre._raw = text; pre.textContent = '';
  let run = '';
  for (const ch of text) {
    if (!WIDE.test(ch)) { run += ch; continue; }
    if (run) { pre.append(run); run = ''; }
    const i = document.createElement('i'); i.className = 'w2'; i.textContent = ch; pre.append(i);
  }
  if (run) pre.append(run);
  return true;
}
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

export function createChat({ api, refreshState, toast, viewer, paintAvatars }) {
  const caches = new Map(), els = new Map();
  let pane = null, gen = 0, timer = 0, inflight = 0, sess = null, stopArm = 0, stopFor = '', flashT = 0;   // inflight: 진행 중인 폴링의 세대 번호(0 이면 없음). 낡은 폴링이 새 폴링의 표시를 지우지 못한다
  const T = $('t'), log = $('log'), msgs = $('msgs'), tail = $('tail');
  const media = createMedia({ viewer, scroller: log }); media.bind(msgs);
  const cache = p => { let c = caches.get(p); if (!c) caches.set(p, c = { stamp: '', messages: [], status: '', screen: '', activity: [], suggest: [], draft: '', sending: false, pends: [], note: null, armedAt: 0, interrupting: false,
    expanded: new Set(), ackedSeq: null, waitSince: 0, armed: '', error: '', failed: null, loaded: false, sums: {}, qkey: '', dialog: null, choosing: 0, term: false, qOpen: false, ansErr: '', akey: '', links: [], lkOpen: false, lkey: '', setting: null, setOpen: false, setBusy: false }); return c; };
  const cur = () => (pane ? cache(pane) : null);
  const nearBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  let pinned = true, touched = 0;                                                    // pinned: 열린 뒤 사용자가 위로 올리지 않았으면 맨 아래에 붙어 있는다
  const toBottom = (smooth) => { log.scrollTo({ top: log.scrollHeight, behavior: smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' }); };
  const updJump = () => { $('jump').hidden = nearBottom(); };
  for (const ev of ['wheel', 'touchmove', 'keydown', 'pointerdown']) log.addEventListener(ev, () => { touched = Date.now(); }, { passive: true });
  log.addEventListener('scroll', () => { if (Date.now() - touched < 600) pinned = nearBottom(); updJump(); }, { passive: true });   // 사용자가 움직인 스크롤만 붙박이를 푼다
  const ro = new ResizeObserver(() => { if (pinned) toBottom(false); updJump(); });                                              // 접기, 이미지, 글꼴, 키보드로 높이가 바뀌어도 맨 아래를 지킨다
  ro.observe(msgs); ro.observe(tail); ro.observe(log); ro.observe($('answer'));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { if (pinned) toBottom(false); });

  // ---------- 메시지 ----------
  function fillMsg(e, m) {
    e.role = m.role; e.text = m.text; e.body.replaceChildren(); if (e.grid) { e.grid.remove(); e.grid = null; }
    const paths = []; // 글에서 찾은 로컬 미디어 경로: 글 아래에 타일로 보여 준다
    if (m.role === 'assistant' || m.role === 'tool') e.body.append(renderMd(m.text, paths)); else linkify(m.text, e.body, paths); // 사용자 글은 마크다운 없이 링크만
    e.el.className = 'm ' + m.role + (e.sumEl ? ' sumd' : ''); e.grid = m.role === 'tool' ? null : media.build(paths); if (e.grid) e.el.append(e.grid);
    if (m.role === 'tool') toolDeco(e);
    requestAnimationFrame(() => measure(e));
  }
  // tool 블록: 종류별 색 띠, 한 줄로 접기(누르면 펼침), diff 줄 색과 +N −M (사용자 2026-12-08 "분별력도 있으면 좋겠음")
  const TOOL_KIND = { '✏️': 'edit', '📝': 'write', '💻': 'bash', '🔎': 'read', '❓': 'ask' };
  function toolDeco(e) {
    const c = cur(), head = e.body.firstElementChild;
    e.el.dataset.kind = TOOL_KIND[Object.keys(TOOL_KIND).find(k => e.text.startsWith(k))] || 'other';
    let add = 0, del = 0;
    const kind = e.el.dataset.kind, pres = kind === 'write' ? e.body.querySelectorAll('pre') : e.body.querySelectorAll('pre[data-lang="diff"]');
    for (const pre of pres) {   // 새 파일은 전부 추가된 줄이라 초록
      pre.dataset.lang = 'diff'; const code = pre.querySelector('code'), lines = code.textContent.split('\n'); code.replaceChildren();
      lines.forEach(l => { const sp = el('span', kind === 'write' || l.startsWith('+ ') ? 'dadd' : l.startsWith('- ') ? 'ddel' : ''); sp.textContent = l || ' '; if (sp.className === 'dadd') add++; if (sp.className === 'ddel') del++; code.append(sp); });
    }
    if (head && (add || del)) { const b = el('span', 'tcount'); b.textContent = ` +${add} −${del}`; head.append(b); }
    const open0 = kind === 'edit' || kind === 'write';   // 코드 수정은 처음부터 펼쳐서 빨강·초록이 바로 보이게; c.expanded 는 기본값에서 뒤집은 블록
    const fold = () => e.el.classList.toggle('fold', open0 === !!(c && c.expanded.has('t:' + e.id)));
    if (e.body.querySelector('pre')) { e.el.classList.add('foldable'); e.el.onclick = ev => { if (ev.target.closest('a,button') || getSelection().toString()) return; const k = 't:' + e.id; if (!c) return; if (c.expanded.has(k)) c.expanded.delete(k); else c.expanded.add(k); fold(); }; fold(); }
  }
  function measure(e) {
    if (!e.el.isConnected) return; const c = cur(); if (!c) return;
    const lines = e.role === 'assistant' && c.sums[e.id];
    if (lines) { sumMode(e, c, lines); decorate(e); return; }                                       // 요약이 있으면 카드와 "전체 보기" 한 줄이 전부다
    if (e.sumEl) endSum(e);
    e.el.classList.remove('clamp'); e.body.style.maxHeight = '';
    const fs = parseFloat(getComputedStyle(e.body).fontSize) || 16, lim = Math.min(fs * 22.4, (log.clientHeight || innerHeight * 0.6) * 0.42), long = e.body.scrollHeight > lim + fs * 3.2, open = c.expanded.has(e.id); // 14줄과 대화창 높이의 42%(더 보기 단추 포함 약 57%) 중 작은 쪽을 넘고 두 줄 넘게 남을 때만 접는다(사용자 글도)
    if (long && !e.more) { e.more = el('button', 'more'); e.more.type = 'button';
      e.more.onclick = () => { const x = c.expanded.has(e.id); if (x) c.expanded.delete(e.id); else c.expanded.add(e.id); measure(e); }; e.body.after(e.more); }
    if (!long && e.more) { e.more.remove(); e.more = null; }
    if (e.more) { e.el.classList.toggle('clamp', !open); e.body.style.maxHeight = open ? '' : lim + 'px'; e.more.textContent = open ? '접기' : '더 보기'; e.more.setAttribute('aria-expanded', String(open)); }
    decorate(e);
  }
  // 긴 답의 요약 카드: "요약" 작은 글씨, 줄마다 둥근 점, 아래에 전체 보기. 요약 줄은 모델이 쓴 글이라 textContent 로만 넣는다
  function sumMode(e, c, lines) {
    const key = lines.join('\n');
    if (!e.sumEl) { e.sumEl = el('div', 'sumcard'); e.fullrow = el('button', 'fullrow'); e.fullrow2 = el('button', 'fullrow fr2'); e.fullrow.type = e.fullrow2.type = 'button';
      e.fullrow.onclick = () => toggleFull(e, false); e.fullrow2.onclick = () => toggleFull(e, true); e.body.before(e.sumEl, e.fullrow); e.body.after(e.fullrow2); e.sumKey = ''; }
    if (e.sumKey !== key) { e.sumKey = key; const ul = el('ul'); for (const t of lines) ul.append(el('li', '', t)); e.sumEl.replaceChildren(el('p', 'cap', '요약'), ul); }
    const open = c.expanded.has(e.id); e.el.classList.add('sumd'); e.el.classList.remove('clamp'); e.body.style.maxHeight = ''; if (e.more) { e.more.remove(); e.more = null; }
    e.body.hidden = !open; e.fullrow2.hidden = !open; e.fullrow.textContent = e.fullrow2.textContent = open ? '접기' : '전체 보기'; e.fullrow.setAttribute('aria-expanded', String(open));
  }
  function endSum(e) { e.sumEl.remove(); e.fullrow.remove(); e.fullrow2.remove(); e.sumEl = e.fullrow = e.fullrow2 = null; e.sumKey = ''; e.el.classList.remove('sumd'); e.body.hidden = false; }
  function toggleFull(e, fromBottom) {
    const c = cur(); if (!c) return; const open = c.expanded.has(e.id); if (open) c.expanded.delete(e.id); else c.expanded.add(e.id);
    pinned = false;                                                                              // 펼치는 것은 읽겠다는 뜻이다: 맨 아래로 끌고 가지 않는다
    measure(e); if (open && fromBottom) e.el.scrollIntoView({ block: 'nearest' }); requestAnimationFrame(() => { pinned = nearBottom(); updJump(); });
  }
  // 넓은 표: 오른쪽 끝 가림막과 "옆으로 밀기" 안내(표가 더 이어진다는 것을 알리려고)
  function decorate(e) {
    for (const w of e.body.querySelectorAll('.tblw')) { const t = w.firstChild; if (!t || !t.clientWidth) continue;
      const wide = t.scrollWidth > t.clientWidth + 2; if (wide && phone.matches) { w.classList.add('stack'); w.classList.remove('wide'); continue; }   // 폰에서 말풍선보다 넓은 표는 행 카드로 바꾼다
      w.classList.toggle('wide', wide);
      if (wide && !w.hint) { w.hint = el('div', 'thint', '옆으로 밀기 →'); w.append(w.hint); t.addEventListener('scroll', () => w.classList.toggle('end', t.scrollLeft + t.clientWidth >= t.scrollWidth - 2), { passive: true }); }
      w.classList.toggle('end', wide && t.scrollLeft + t.clientWidth >= t.scrollWidth - 2); }
  }
  // 요약이 나중에 도착했을 때: 읽던 자리를 밀지 않는다
  function remeasure(e) {
    const rb = log.getBoundingClientRect(), er = e.el.getBoundingClientRect(), h0 = er.height; measure(e); if (pinned) return;
    if (er.top < rb.top) log.scrollTop += e.el.getBoundingClientRect().height - h0;                                      // 시작이 읽는 자리 위에 있는 말: 아래쪽 끝을 그대로 둔다(보이는 글이 밀리지 않는다)
  }
  function makeMsg(m) { const e = { id: m.id, el: el('div'), body: el('div', 'body'), more: null, grid: null, role: '', text: null }; e.el.dataset.id = m.id; e.el.append(e.body); fillMsg(e, m); return e; }

  function patchLog(c) {
    const stick = !els.size || pinned, ids = new Set(); let prev = null;
    for (const m of c.messages) {
      ids.add(m.id); let e = els.get(m.id);
      if (!e) { e = makeMsg(m); if (els.size) e.el.classList.add('pop'); els.set(m.id, e); msgs.insertBefore(e.el, prev ? prev.el.nextSibling : msgs.firstChild); }
      else if (e.text !== m.text || e.role !== m.role) fillMsg(e, m); // 바뀐 메시지 하나만 다시 그린다
      prev = e;
    }
    for (const [id, e] of els) if (!ids.has(id)) { e.el.remove(); els.delete(id); }
    const lastId = c.messages.length ? c.messages[c.messages.length - 1].id : null;
    for (const [id, e] of els) e.el.classList.toggle('prog', isProg(e, lastId, c));              // 짧은 진행 말은 한 줄 메모로(마지막 말은 그대로)
    afterPaint(stick);
  }
  const isProg = (e, lastId, c) => e.role === 'assistant' && e.id !== lastId && !c.sums[e.id] && typeof e.text === 'string' && e.text.length < 120 && !/[?？]\s*$/.test(e.text) && !/^\s*([-*+>|#]|\d+[.)])/m.test(e.text) && !e.text.includes('```');
  function afterPaint(stick) { if (stick) toBottom(false); updJump(); }

  // 꼬리: 보내는 중인 말, 실패, 빈 대화 안내
  function paintTail(c) {
    const key = JSON.stringify([c.loaded, c.messages.length, c.status !== 'blocked' && c.messages.length === 0 ? c.screen : '', c.pends.map(x => x.text), c.note, c.failed, c.failed && cur().draft.includes(c.failed.text)]);
    if (key === c.tkey && tail.childNodes.length === c.tn) return; c.tkey = key;                        // 같은 내용이면 그대로 둔다(누르는 중인 버튼을 갈아치우지 않는다)
    const stick = pinned; tail.replaceChildren();
    if (c.loaded && !c.messages.length && !c.screen) tail.append(el('div', 'note', '아직 대화 기록이 없습니다.'));
    if (c.screen && !c.messages.length && c.status !== 'blocked') { tail.append(el('div', 'note', '터미널 화면')); const pr = el('pre', 'screen'); termFill(pr, c.screen.trimEnd()); tail.append(pr); }
    for (const x of c.pends) tail.append(el('div', 'm user pending', x.text));                      // 아직 기록에 안 나온 보낸 말은 모두 보인다
    if (c.note) { const n = el('div', 'note' + (c.note.bad ? ' bad' : ''), c.note.text); if (c.note.bad) { const b = el('button', 'redo', '확인'); b.type = 'button'; b.onclick = () => { c.note = null; paintTail(c); }; n.append(b); } tail.append(n); }
    if (c.failed) { const n = el('div', 'note bad', '보내지 못했습니다: ' + (c.failed.why || '알 수 없음'));
      if (c.failed.text && !cur().draft.includes(c.failed.text)) { const b = el('button', 'redo', '초안에 넣기'); b.type = 'button';
        b.onclick = () => { const cc = cur(); cc.draft = (cc.draft ? cc.draft + '\n' : '') + cc.failed.text; T.value = cc.draft; cc.failed = null; grow(); paintTail(cc); }; n.append(b); }
      tail.append(n); }
    c.tn = tail.childNodes.length; afterPaint(stick);
  }

  // ---------- 머리글의 링크 단추: 이 세션이 말한 URL과 아티팩트를 눌러서 연다 ----------
  function paintLinks(c) {
    const b = $('links'), box = $('linkbox'), n = c.links.length; b.hidden = !n; if (!n) c.lkOpen = false; box.hidden = !c.lkOpen; b.setAttribute('aria-expanded', String(c.lkOpen));
    const key = JSON.stringify(c.links); if (key === c.lkey && box.childNodes.length === n) return; c.lkey = key;
    b.textContent = '링크 ' + n; b.setAttribute('aria-label', '이 세션이 만든 링크와 아티팩트 ' + n + '개'); b.title = '이 세션이 만든 링크와 아티팩트';
    box.replaceChildren(...c.links.map(l => { const a = el('a'), u = new URL(l.url), art = u.hostname === 'claude.ai'; a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      const t = el('b', '', l.title || (art ? '아티팩트' : u.host)); if (art && l.title) t.prepend(el('i', '', '아티팩트')); a.append(t, el('small', '', l.url.replace(/^https?:\/\//, ''))); return a; }));
  }
  $('links').onclick = () => { const c = cur(); if (!c) return; c.lkOpen = !c.lkOpen; paintLinks(c); };
  const okLink = l => { if (!l || typeof l.url !== 'string' || !/^https?:\/\//.test(l.url)) return false; try { new URL(l.url); return true; } catch { return false; } };

  // ---------- 머리글의 모델과 effort: 지금 값은 터미널 상태줄에서 읽고, 바꾸면 그 세션에 /model, /effort 를 보낸다 ----------
  const MODELS = ['mythos', 'fable', 'opus', 'sonnet', 'haiku'], EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
  const modelName = id => { const m = /^(?:claude-)?([a-z]+)-(\d+)(?:-(\d{1,2}))?(?![\d])/.exec(id || ''); return m ? m[1][0].toUpperCase() + m[1].slice(1) + ' ' + m[2] + (m[3] ? '.' + m[3] : '') : id || ''; };   // opus-5-6 → Opus 5.6
  function fillSel(sel, list, cur, curLabel, name = v => v) {
    const want = list.includes(cur) ? cur : '', key = list.map(name).join() + '|' + (want ? '' : curLabel);
    if (sel.dataset.k !== key) { sel.dataset.k = key; sel.replaceChildren(); if (!want) { const o = el('option', '', curLabel || '알 수 없음'); o.value = ''; o.disabled = true; sel.append(o); } for (const v of list) { const o = el('option', '', name(v)); o.value = v; sel.append(o); } }
    if (document.activeElement !== sel) sel.value = want;                                          // 고르는 중인 목록은 건드리지 않는다
  }
  function paintSet(c) {
    const b = $('setbtn'), bar = $('setbar'), st = c.setting; b.hidden = false; bar.hidden = !c.setOpen; b.setAttribute('aria-expanded', String(c.setOpen));
    for (const l of bar.querySelectorAll('label')) l.hidden = !st; if (!st) { b.textContent = '설정'; b.title = '세션 설정'; $('set-note').hidden = true; return; }   // Claude 가 아닌 세션: 닫기 단추만
    const ids = st.ids || {}, now = modelName(st.model), fam = MODELS.find(m => st.model.startsWith(m)) || '';
    b.textContent = st.model ? now + (st.effort ? '\n' + st.effort : '') : '모델 · effort'; b.title = st.model ? '모델 ' + now + (st.effort ? ', effort ' + st.effort : '') : '지금 값을 화면에서 읽지 못했습니다'; b.setAttribute('aria-label', b.title);
    const off = c.setBusy || c.status === 'blocked', note = $('set-note');
    fillSel($('set-model'), MODELS, !fam || !ids[fam] || modelName(ids[fam]) === now ? fam : '', now, v => modelName(ids[v]) || v);   // 옛 버전이면 지금 값을 따로 보여 주고 새 버전을 고를 수 있게 둔다
    fillSel($('set-effort'), EFFORTS, st.effort, st.effort);
    $('set-model').disabled = $('set-effort').disabled = off; note.hidden = c.setBusy; note.textContent = off ? '질문에 답한 뒤에 바꿀 수 있습니다' : c.status === 'working' ? '하던 작업은 그대로 이어지고 다음 응답부터 적용됩니다. 새 세션의 기본값도 같이 바뀝니다' : '여기서 바꾸면 새로 만드는 세션의 기본값도 같이 바뀝니다';
  }
  async function setSetting(kind, value) {
    const p = pane, c = cur(); if (!p || !c || !value || c.setBusy) return; c.setBusy = true; paintSet(c);
    let r; try { r = await api('/api/setting', { pane: p, kind, value }); } catch (e) { r = { ok: false, detail: e.message || String(e) }; }
    c.setBusy = false; toast(r && r.ok && /still open/.test(r.detail || '') ? '모델 전환 확인 창이 아직 떠 있습니다. 대화에서 답해 주세요' : r && r.ok ? (kind === 'model' ? '모델을 ' : 'effort 를 ') + (kind === 'model' && c.setting && c.setting.ids && modelName(c.setting.ids[value]) || value) + ' 로 바꾸라고 보냈습니다' : r && r.detail === 'busy' ? '질문 창이 떠 있어 바꿀 수 없습니다' : '바꾸지 못했습니다');
    if (p === pane) { paintSet(c); clearTimeout(timer); timer = setTimeout(poll, 1500); }
  }
  $('setbtn').onclick = () => { const c = cur(); if (!c) return; c.setOpen = !c.setOpen; paintSet(c); };
  $('set-model').onchange = e => setSetting('model', e.target.value); $('set-effort').onchange = e => setSetting('effort', e.target.value);

  // ---------- 독: 작업 중 줄, 막힌 화면, 빠른 답 ----------
  function lines(a) { return (Array.isArray(a) ? a : String(a || '').split('\n')).map(x => String(x).trim()).filter(Boolean); }
  function paintDock(c) {
    const working = c.status === 'working', blocked = c.status === 'blocked' || (!!c.screen && c.messages.length > 0 && c.status !== 'working' && sess && sess.state === 'question');
    const live = $('live'); live.hidden = !working;
    if (working) { const l = lines(c.activity).slice(-2), k = l.join('\n');
      if ($('live-tx').dataset.k !== k) { $('live-tx').dataset.k = k; $('live-tx').replaceChildren(...(l.length ? l : ['작업 중']).map(x => el('div', '', x))); } }
    const mode = paintAnswer(c, working);
    paintAsk(c);                                                       // 큰 답 카드: 번호 선택지(dialog) 또는 추천 답
    $('bhint').hidden = !(blocked && c.screen && !c.dialog);                                      // 화살표 메뉴처럼 번호를 못 읽는 막힘: 터미널 박스를 열어 두고 안내
    const bk = $('blocked'); bk.hidden = !(blocked && c.screen && (!c.dialog || c.term)); if (!bk.hidden && termFill(bk, c.screen.trimEnd())) bk.scrollTop = bk.scrollHeight;
    $('stop').hidden = !working; if (!working) resetStop();
    paintQuick(c, working, !!mode);
  }
  function paintQuick(c, working, big) {
    const q = $('quick'), st = sess && sess.state, can = (st === 'done' || st === 'question' || st === 'idle') && !working;
    let list = c.suggest.filter(x => typeof x === 'string' && x.trim()).slice(0, 4); const rec = list[0]; if (!list.length) list = can ? NEUTRAL : [];   // 추천 답이 없으면 중립 칩 둘. 자리표시 반짝이는 없다
    const none = working || !!big || !list.length; q.hidden = none; $('qcap').hidden = none; $('dock').hidden = none && $('live').hidden; $('dock').classList.toggle('work', working);   // 보일 것이 없으면 높이도 없다
    const key = JSON.stringify([list, c.armed, c.sending, phone.matches, none]);
    if (key === c.qkey) return; c.qkey = key; q.replaceChildren();
    for (const t of list) { const b = el('button', 'q' + (t === rec ? ' rec1' : ''), phone.matches && t.length > 28 ? t.slice(0, 27) + '…' : t); b.type = 'button'; b.title = t; b.setAttribute('aria-label', t);
      b.setAttribute('aria-pressed', String(c.armed === t)); b.disabled = c.sending; b.onclick = () => chipTap(t); q.append(b); }
  }
  function chipTap(t) {
    const c = cur(); if (!c || c.sending) return; const v = T.value.trim(), now = Date.now();
    if (!v || v === t) { T.value = t; c.draft = t; c.armed = t; c.armedAt = now; grow(); paintDock(c); const s = $('send'); s.classList.remove('pulse1'); void s.offsetWidth; s.classList.add('pulse1'); }   // 첫 탭: 입력창에 넣기만 한다
    else { T.classList.add('flash'); clearTimeout(flashT); flashT = setTimeout(() => T.classList.remove('flash'), 700); } // 쓰던 글이 있으면 건드리지 않고 입력창만 깜빡
  }

  // ---------- 큰 답 카드 ----------
  const FREE = /^\s*(Type|Chat about)/i;
  async function choose(p, fp, n, step) {                                                              // 어느 세션의 어느 질문(fp)에서 그려진 버튼인지 버튼이 들고 있다. 지금 열린 세션이 아니면 아무것도 보내지 않는다
    if (p !== pane) return; const c = cache(p); if (c.choosing) return; c.choosing = n || -1; c.ansErr = ''; paintDock(c);
    let r; try { r = await api('/api/choose', step ? { pane: p, step, fp } : { pane: p, n, fp }); } catch (e) { r = { ok: false, detail: e.message || String(e) }; }
    c.choosing = 0; if (!r || !r.ok) { const dt = r && r.detail; c.ansErr = dt && /[가-힣]/.test(dt) ? dt : '선택지가 바뀌었습니다'; setTimeout(() => { c.ansErr = ''; if (p === pane) paintDock(c); }, 4000); }
    if (p === pane) { clearTimeout(timer); poll(); paintDock(c); } setTimeout(refreshState, 600);
  }
  // 채팅 속 ❓ 질문 블록에도 선택지 버튼(사용자 2026-12-10 "누를수있는 버튼으로해서 답할수있게"): 질문 창이 화면에 떠 있을 때만, 마지막 질문 블록에
  function paintAsk(c) {
    const asks = msgs.querySelectorAll('.m.tool[data-kind="ask"]'), last = asks[asks.length - 1], d = c.dialog;
    const key = JSON.stringify([d && d.fp, d && d.options, c.choosing, asks.length]);
    if (last && last._ak === key && last.querySelector('.askb')) return;
    msgs.querySelectorAll('.askb').forEach(x => x.remove());
    if (!last || !d || d.tabs || d.submit) return;                         // 여러 질문·체크박스 창은 아래 답 카드에서만 다룬다
    last._ak = key; const dp = pane, dfp = d.fp, row = el('div', 'askb');
    for (const o of d.options) {
      if (FREE.test(String(o.label || ''))) continue;
      const b = el('button', 'aopt'); b.type = 'button'; b.append(el('b', 'n', String(o.n)), el('span', 'al', String(o.label || '')));
      b.disabled = !!c.choosing; if (c.choosing === o.n) b.append(el('i', 'spin')); b.onclick = ev => { ev.stopPropagation(); choose(dp, dfp, o.n); }; row.append(b);
    }
    last.append(row);
  }
  function paintAnswer(c, working) {
    const box = $('answer'), d = c.dialog, ask = !!sess && sess.state === 'question' && !working;
    const sug = !d && ask ? c.suggest.filter(x => typeof x === 'string' && x.trim()).slice(0, 4) : [], mode = d ? 'dialog' : sug.length ? 'suggest' : '';
    T.placeholder = d ? '번호를 보내면 그 선택지를 고릅니다' : '이 세션에 시킬 말';
    box.hidden = !mode; $('skip').hidden = !(sess && sess.state === 'question') || !!mode;
    const key = JSON.stringify([mode, d, sug, c.choosing, c.armed, c.sending, c.term, c.qOpen, c.ansErr]); if (key === c.akey) return mode; c.akey = key; box.replaceChildren(); if (!mode) return mode;
    if (mode === 'dialog') {
      const dp = pane, dfp = d.fp;                                                                  // 이 카드를 그릴 때의 세션과 질문 지문
      const q = el('p', 'aq' + (c.qOpen ? ' open' : ''), d.question || ''); q.id = 'aq'; box.append(q);
      const more = el('button', 'amore', c.qOpen ? '접기' : '더 보기'); more.type = 'button'; more.hidden = true; more.onclick = () => { c.qOpen = !c.qOpen; c.akey = ''; paintDock(c); }; box.append(more);
      requestAnimationFrame(() => { if (c.qOpen || q.scrollHeight > q.clientHeight + 1) more.hidden = false; });
      const list = el('div', 'aopts');
      for (const o of d.options) {
        const raw = String(o.label || ''), ck = /^\[(.)\]\s*(.*)$/.exec(raw), label = ck ? ck[2] : raw, on = !!ck && ck[1] !== ' ';   // 체크박스 줄: "[✔] 글" 을 상태와 글로 나눈다
        const free = FREE.test(label), b = el('button', free ? 'afree' : 'aopt' + (ck ? ' chk' : '')); b.type = 'button'; b.dataset.n = o.n;
        if (free && ck) { b.textContent = o.n + '. 직접 입력 (체크박스 창에서는 터미널에서만 됩니다)'; b.disabled = true; }
        else if (free) { b.textContent = o.n + '. ' + label; b.onclick = () => { T.focus(); }; }
        else { const sp = el('span', 'at'); sp.append(el('span', 'al', label)); if (o.desc) sp.append(el('span', 'ad', o.desc)); b.append(el('b', 'n', on ? '✓' : String(o.n)), sp); if (ck) b.setAttribute('aria-pressed', String(on)); if (c.choosing === o.n) b.append(el('i', 'spin')); b.disabled = !!c.choosing; b.setAttribute('aria-busy', String(c.choosing === o.n)); b.onclick = () => choose(dp, dfp, o.n); }
        list.append(b);
      }
      box.append(list);
      if (c.ansErr) box.append(el('p', 'aerr', c.ansErr));
      const foot = el('div', 'afoot');
      // 질문이 여러 개인 창: 체크는 번호로 켜고 끄고, 다음 질문과 제출 화면으로는 이 버튼으로 넘어간다
      if (d.tabs) for (const [step, text] of [['prev', '◀ 이전'], ['next', '다음 ▶']]) { const nb = el('button', step === 'next' ? 'anext' : 'atext', text); nb.type = 'button'; nb.disabled = !!c.choosing; nb.onclick = () => choose(dp, dfp, 0, step); foot.append(nb); }
      // 질문 하나짜리 체크박스 창: 번호는 체크만 켜고 끈다. 고른 것을 보내는 건 이 버튼이다
      else if (d.submit === 'Submit') { const sb = el('button', 'anext', '제출 ▶'); sb.type = 'button'; sb.disabled = !!c.choosing; sb.onclick = () => choose(dp, dfp, 0, 'submit'); foot.append(sb); }
      const t = el('button', 'atext', c.term ? '터미널 닫기' : '터미널 보기'); t.type = 'button'; t.onclick = () => { c.term = !c.term; c.akey = ''; paintDock(c); }; foot.append(t);
      box.append(foot);
    } else {
      box.append(el('p', 'acap', '누르면 입력창에 들어갑니다. 보내기 버튼으로 전송합니다'));
      const list = el('div', 'aopts');
      for (const t of sug) { const b = el('button', 'aopt sugg' + (t === sug[0] ? ' rec1' : '')); b.type = 'button'; b.append(el('span', 'at', t)); b.setAttribute('aria-pressed', String(c.armed === t)); b.disabled = c.sending; b.onclick = () => chipTap(t); list.append(b); }
      box.append(list); const foot = el('div', 'afoot'), sk = el('button', 'atext', '넘기기'); sk.type = 'button'; sk.onclick = () => $('skip').click(); foot.append(sk); box.append(foot);
    }
    return mode;
  }

  // ---------- 폴링 ----------
  function schedule(ms) { clearTimeout(timer); if (pane && !document.hidden) timer = setTimeout(poll, ms); }
  async function poll() {
    if (!pane || inflight === gen || document.hidden) return; const p = pane, g = gen, c = cache(p); inflight = g; let d = null, err = '';
    try { d = await api('/api/chat?pane=' + encodeURIComponent(p) + (c.stamp ? '&since=' + encodeURIComponent(c.stamp) : '')); if (d && d.error) { err = d.error; d = null; } }
    catch (e) { err = e.message || String(e); }
    if (inflight === g) inflight = 0; if (g !== gen || p !== pane) return;                                       // 그 사이 다른 세션을 열었으면 이 답은 버린다
    if (err) { c.error = '대화를 불러오지 못했습니다: ' + err; showErr(c); schedule(2000); return; }
    let next = 800;
    try { c.error = ''; showErr(c); apply(c, d); }
    catch (e) { c.error = '대화를 그리지 못했습니다: ' + (e && e.message || e); showErr(c); next = 2000; }   // 그리다 터져도 다음 폴링은 반드시 이어 간다
    finally { schedule(next); }
  }
  function showErr(c) { const e = $('chat-err'); e.hidden = !c.error; e.textContent = c.error || ''; }
  function apply(c, d) {
    c.seq = d.seq; c.status = d.status || ''; c.screen = d.screen || ''; c.dialog = d.dialog && Array.isArray(d.dialog.options) && d.dialog.options.length ? d.dialog : null; c.activity = d.activity || ''; c.suggest = Array.isArray(d.suggest) ? d.suggest : [];
    c.links = Array.isArray(d.links) ? d.links.filter(okLink).map(l => ({ url: l.url, title: typeof l.title === 'string' ? l.title : '' })) : []; paintLinks(c);
    c.setting = d.setting && typeof d.setting.model === 'string' ? { model: d.setting.model, effort: typeof d.setting.effort === 'string' ? d.setting.effort : '', ids: d.setting.ids || {} } : null; paintSet(c);
    const changed = [];
    if (d.summaries && typeof d.summaries === 'object') for (const [id, l] of Object.entries(d.summaries)) {
      const clean = Array.isArray(l) ? l.filter(x => typeof x === 'string' && x.trim()).map(x => x.trim()).slice(0, 4) : []; if (clean.length && JSON.stringify(c.sums[id]) !== JSON.stringify(clean)) { c.sums[id] = clean; changed.push(id); } }
    if (Array.isArray(d.messages)) { c.messages = d.messages; c.stamp = d.stamp || ''; patchLog(c); } else if (d.stamp) c.stamp = d.stamp;
    for (const id of changed) { const e = els.get(id); if (e) remeasure(e); }
    c.loaded = true; c.fresh = true; reconcile(c); paintTail(c); paintDock(c); maybeAck(c);
  }
  function reconcile(c) {
    if (!c.pends.length) return; const claimed = new Set();                                            // 한 기록 줄은 보낸 말 하나만 지운다(같은 글을 두 번 보내도 각각 따로 확인)
    c.pends = c.pends.filter(p => {
      if (p.posting) return true;
      const hit = c.messages.find(m => { if (m.role !== 'user' || p.base.has(m.id) || claimed.has(m.id)) return false; const t = norm(m.text); return t === p.n || (p.n.length >= 8 && t.includes(p.n)); });
      if (hit) { claimed.add(hit.id); return false; }
      // 일하는 중에는 보낸 말이 대기열에 있다가 지금 하던 동작이 끝나야 기록에 나온다: 그동안은 실패로 치지 않는다
      if (Date.now() - p.at > 120000 && c.status !== 'working') { c.failed = { text: p.text, why: '기록에 나타나지 않았습니다. 전달됐는지 터미널을 확인해 주세요' };
        if (!c.draft.trim()) { c.draft = p.text; if (c === cur()) { T.value = p.text; grow(); } } return false; }   // 다시 보낼 수 있게 글을 입력칸에 되돌린다
      return true;
    });
  }
  // 끝난 턴은 대화가 그려진 뒤에만 읽은 것으로 친다. 질문은 답하거나 넘길 때까지 남는다
  function maybeAck(c) {
    if (!sess || sess.state !== 'done' || !c.loaded || !c.fresh || (c.seq ?? null) !== (sess.seq ?? null) || c.ackedSeq === sess.seq) return;   // 화면에 그린 답이 바로 그 끝난 턴일 때만 읽음 처리
    c.ackedSeq = sess.seq; const p = pane;
    api('/api/ack', { pane: p, seq: sess.seq }).then(() => refreshState()).catch(() => { c.ackedSeq = null; });
  }

  // ---------- 보내기 ----------
  async function send(text) {
    const p = pane; if (!p) return; const c = cache(p); text = String(text).trim(); if (!text || c.sending) return;
    c.sending = true; c.failed = null; c.note = null; setSendUi(c);
    if (norm(T.value) === norm(text)) { T.value = ''; c.draft = ''; c.armed = ''; grow(); }
    const pd = { text, n: norm(text), at: Date.now(), base: new Set(c.messages.filter(m => m.role === 'user').map(m => m.id)), posting: true }; c.pends.push(pd);
    pinned = true; paintTail(c); toBottom(false);
    let ok = false, why = '', detail = '', lost = false;
    try { const fp = c.dfp || (c.dialog ? c.dialog.fp : undefined); c.dfp = ''; const r = await api('/api/prompt', { pane: p, text, fp }); ok = !!r.ok; why = r.detail || r.error || ''; detail = ok ? String(r.detail || '') : ''; } catch (e) { lost = true; }   // 답만 끊긴 것(폰 화면 꺼짐, 망 전환): 서버는 보통 이미 보냈다. 실패로 치지 말고 기록에 나오는지 기다린다(못 나오면 reconcile 이 2분 뒤 되돌린다)
    c.sending = false; keepDraft(c);
    if (ok || lost) {
      if (/^(chose option|typed into dialog)/.test(detail)) {                                          // 선택 창에 답한 것: 기록에 사용자 말로 나오지 않으니 보낸 말 풍선 대신 안내를 남긴다
        c.pends = c.pends.filter(x => x !== pd);
        c.note = /Enter was not pressed/.test(detail) ? { bad: true, text: '선택 창에 글은 입력했지만 Enter 는 눌리지 않았습니다. 터미널에서 직접 Enter 를 눌러 주세요' } : { text: detail.startsWith('chose') ? '선택지를 골랐습니다' : '선택 창에 입력해 답했습니다' };
        if (c.note.bad && p !== pane) toast(c.note.text);
      } else pd.posting = false;
      if (p === pane) { clearTimeout(timer); poll(); } setTimeout(refreshState, 900);
    } else { c.pends = c.pends.filter(x => x !== pd); c.failed = { text, why };
      if (!c.draft.trim()) { c.draft = text; if (p === pane) { T.value = text; grow(); } } // 더 새로 쓴 초안이 있으면 덮어쓰지 않는다
      if (p !== pane) toast('보내지 못했습니다: ' + why); }
    if (p === pane) { setSendUi(c); paintTail(c); paintQuick(c, c.status === 'working'); }
  }
  function keepDraft(c) { if (!c.dk) return; try { c.draft.trim() ? localStorage.setItem(c.dk, c.draft) : localStorage.removeItem(c.dk); } catch (e) { /* 저장 공간이 없으면 지금처럼 메모리에만 */ } }
  function setSendUi(c) { $('send').disabled = c.sending; c.qkey = ''; }
  function grow() { T.style.height = 'auto'; T.style.height = Math.min(T.scrollHeight + 2, 150) + 'px'; }

  $('f').onsubmit = e => { e.preventDefault(); if (!e.isComposing) submit(); };
  // 첨부: 파일을 이 기계의 uploads 폴더에 올리고, 그 경로를 쓰던 글 끝에 한 줄로 붙인다(세션은 경로로 파일을 읽는다)
  // 이름 바꾸기: 머리글의 이름을 누르면 그 자리에서 고친다. 비워서 저장하면 터미널 제목으로 돌아간다
  const RN = $('s-rename'), endRename = () => { RN.hidden = true; $('s-name').hidden = false; RN.closest('.sh').classList.remove('rn'); };
  $('s-name').onclick = () => { if (!pane || !sess) return; RN.value = sess.renamed ? sess.name : ''; RN.placeholder = sess.title || sess.name; $('s-name').hidden = true; RN.hidden = false; RN.closest('.sh').classList.add('rn'); RN.focus(); RN.select(); };
  $('s-name').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('s-name').click(); } };
  async function saveName() {
    if (RN.hidden) return; const p = pane, name = RN.value.trim(), was = sess && sess.renamed ? sess.name : ''; endRename(); if (!p || name === was) return;
    let r; try { r = await api('/api/rename', { pane: p, name }); } catch (e) { r = { ok: false }; }
    if (r && r.ok) { if (p === pane) $('s-name').textContent = r.name; toast(name ? '이름을 바꿨습니다' : '원래 이름으로 돌렸습니다'); refreshState(); } else toast('이름을 바꾸지 못했습니다');
  }
  RN.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); saveName(); } else if (e.key === 'Escape') { e.stopPropagation(); endRename(); } };
  RN.onblur = () => saveName();
  // 넣은 파일은 입력창 위에 작은 그림으로 보인다. 보낼 때 그 경로가 글 앞에 붙는다
  function paintAtts(c) {
    const box = $('atts'), a = (c && c.atts) || []; box.hidden = !a.length;
    box.replaceChildren(...a.map((x, i) => { const d = el('div', 'att'), rm = el('button', '', '✕'); rm.type = 'button'; rm.setAttribute('aria-label', '넣은 파일 빼기');
      if (x.type.startsWith('image/')) { const im = el('img'); im.alt = ''; im.src = '/api/file?path=' + encodeURIComponent(x.path); d.append(im); } else d.append(el('span', '', x.type.startsWith('video/') ? '영상' : x.type.startsWith('audio/') ? '소리' : (x.path.split('.').pop() || '파일').toUpperCase()));
      if (x.name) { d.append(el('small', 'attn', x.name)); d.title = x.name; }   // 올린 파일의 원래 이름 (user 2026-12-21 "파일 이름도 보이게")
      rm.onclick = () => { c.atts.splice(i, 1); paintAtts(c); }; d.append(rm); return d; }));
  }
  function submit() {
    if ($('attach').disabled) { toast('파일을 올리는 중입니다. 끝나면 보내 주세요'); return; }   // 올리는 중에 보내면 글만 가고 파일이 빠진다
    const c = cur(), a = (c && c.atts) || []; if (!a.length) return send(T.value);
    const full = a.map(x => x.path).join(' ') + ' ' + T.value.trim(); c.atts = []; paintAtts(c); T.value = full; c.draft = full; return send(full);
  }
  async function attach(files) {
    const p = pane, c = cur(), b = $('attach'); if (!p || !c || !files.length || b.disabled) return; b.disabled = true; let done = 0, bad = '';
    for (const f of files) {
      toast('올리는 중… ' + (done + 1) + '/' + files.length);
      let r; try { r = await (await fetch('/api/upload', { method: 'POST', headers: { 'X-Office': '1', 'Content-Type': f.type || 'application/octet-stream', 'X-Name': encodeURIComponent(f.name || '') }, body: f })).json(); } catch (e) { r = { ok: false, detail: e.message || String(e) }; }
      if (!r || !r.ok) { bad = (r && (r.detail || r.error)) || '알 수 없음'; continue; }
      done++; (c.atts || (c.atts = [])).push({ path: r.path, type: f.type || '', name: f.name || '' }); if (p === pane) paintAtts(c);
    }
    b.disabled = false; toast((done ? done + '개를 넣었습니다' : '') + (bad ? (done ? '. ' : '') + (files.length - done) + '개는 넣지 못했습니다: ' + bad : ''));
  }
  // 채팅 창 위로 파일을 끌어다 놓아도 붙는다 (user 2026-12-21 "드래그 앤 드랍도 가능하게"). 파일 관리자가 데이터 대신 경로만 주면 경로로 올린다
  const sheet = $('sheet'), hasFiles = e => [...((e.dataTransfer && e.dataTransfer.types) || [])].some(t => t === 'Files' || t === 'text/uri-list');
  sheet.addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; sheet.classList.add('dropping'); });
  sheet.addEventListener('dragleave', e => { if (!sheet.contains(e.relatedTarget)) sheet.classList.remove('dropping'); });
  sheet.addEventListener('drop', e => {
    sheet.classList.remove('dropping'); if (!hasFiles(e)) return; e.preventDefault();
    const fs = [...(e.dataTransfer.files || [])]; if (fs.length) return attach(fs);
    const refs = (e.dataTransfer.getData('text/uri-list') || '').split(/\r?\n/).map(s => s.trim()).filter(s => s.startsWith('file:///'));
    if (refs.length) attachLocal(refs);
  });
  async function attachLocal(paths) {
    const p = pane, c = cur(), b = $('attach'); if (!p || !c || b.disabled) return; b.disabled = true; toast('올리는 중…');
    let r; try { r = await (await fetch('/api/upload-local', { method: 'POST', headers: { 'X-Office': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ paths }) })).json(); } catch (e) { r = { ok: false, detail: e.message || String(e) }; }
    const got = (r && r.files) || [];
    for (const f of got) (c.atts || (c.atts = [])).push({ path: f.path, type: f.type || '', name: f.name || '' });
    if (got.length && p === pane) paintAtts(c);
    b.disabled = false; toast((got.length ? got.length + '개를 넣었습니다' : '') + (r && r.detail ? (got.length ? '. 일부는 넣지 못했습니다: ' : '넣지 못했습니다: ') + r.detail : ''));
  }
  // 클립을 누르면 종류를 먼저 고른다: 폰의 파일 고르기 창이 그 종류만 보여 줘서 찾기 쉽다
  const menu = $('attmenu'), showMenu = on => { menu.hidden = !on; $('attach').setAttribute('aria-expanded', String(on)); };
  $('attach').onclick = () => { showMenu(menu.hidden); if (!menu.hidden) menu.querySelector('button').focus({ preventScroll: true }); };
  menu.onclick = e => { const b = e.target.closest('button'); if (!b) return; showMenu(false); const inp = $('attach-in'); inp.accept = b.dataset.accept; inp.click(); };
  menu.onkeydown = e => { if (e.key === 'Escape') { e.stopPropagation(); showMenu(false); $('attach').focus(); } };
  document.addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && !$('attach').contains(e.target)) showMenu(false); });
  $('attach-in').onchange = e => { const fs = [...e.target.files]; e.target.value = ''; attach(fs); };
  T.addEventListener('paste', e => {
    const cd = e.clipboardData, fs = [...((cd && cd.files) || [])];
    if (fs.length) { e.preventDefault(); attach(fs); return; }
    // 파일 관리자에서 복사한 파일은 데이터가 아니라 file:// 경로로 붙는다. 서버(같은 컴퓨터)가 그 파일을 대신 올린다
    const refs = ((cd && (cd.getData('text/uri-list') || cd.getData('text/plain'))) || '').split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
    if (refs.length && refs.every(s => s.startsWith('file:///'))) { e.preventDefault(); attachLocal(refs); }
  });
  T.addEventListener('input', () => { const c = cur(); if (c) { c.draft = T.value; keepDraft(c); if (!T.value.trim()) c.dfp = ''; else if (c.dialog && !c.dfp) c.dfp = c.dialog.fp;   // 질문 창에 쓰기 시작한 답은 그 질문에만 간다
    if (c.armed && T.value !== c.armed) { c.armed = ''; c.qkey = ''; paintQuick(c, c.status === 'working'); } } grow(); });
  T.addEventListener('keydown', e => {                       // 폰: Enter 는 줄바꿈. 데스크톱: Enter 보내기, Shift+Enter 줄바꿈. 한글 조합 중에는 절대 보내지 않는다
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    if (coarse.matches || e.shiftKey) return; e.preventDefault(); submit();
  });
  // 명령어 고르기(사용자 2026-12-07 "/btw 같은 명령어 하면 항목들 나오게"): 입력이 / 로 시작하면 내장 명령과 스킬 목록을 띄운다
  const CMDS = [['btw', '하던 일은 그대로 두고 옆에서 잠깐 묻기'], ['compact', '대화를 요약해 문맥 줄이기'], ['context', '문맥이 얼마나 찼는지 보기'],
    ['usage', '사용량 보기'], ['cost', '이번 세션 비용 보기'], ['model', '모델 바꾸기'], ['effort', '생각하는 양 바꾸기'], ['review', '코드 리뷰'],
    ['status', '상태 보기'], ['memory', '메모리 파일 편집'], ['init', 'CLAUDE.md 만들기'], ['agents', '서브에이전트 관리'], ['mcp', 'MCP 서버 보기'],
    ['resume', '지난 대화 이어 하기'], ['rewind', '앞 지점으로 되돌리기'], ['export', '대화 내보내기'], ['config', '설정'], ['doctor', '설치 점검'],
    ['help', '도움말'], ['clear', '대화 지우고 새로 시작']].map(([name, desc]) => ({ name, desc }));
  const SL = $('slash'); let skills = null, slItems = [], slSel = 0;
  const slHide = () => { SL.hidden = true; slItems = []; T.removeAttribute('aria-activedescendant'); };
  function slPaint() {
    SL.replaceChildren(...slItems.map((c, i) => { const b = document.createElement('button'); b.type = 'button'; b.id = 'sl' + i; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', String(i === slSel));
      const n = document.createElement('b'); n.textContent = '/' + c.name; const d = document.createElement('span'); d.textContent = c.desc; b.append(n, d);
      b.onpointerdown = e => e.preventDefault(); b.onclick = () => slPick(i); return b; }));
    SL.hidden = !slItems.length; if (slItems.length) { T.setAttribute('aria-activedescendant', 'sl' + slSel); const el = SL.children[slSel]; if (el) el.scrollIntoView({ block: 'nearest' }); }
  }
  function slUpdate() {
    const m = /^\/([^\s]*)$/.exec(T.value); if (!m) return slHide();
    if (!skills) { skills = []; fetch('/api/commands').then(r => r.json()).then(j => { skills = j.skills || []; slUpdate(); }).catch(() => {}); }
    const q = m[1].toLowerCase(), seen = new Set(), all = [...CMDS, ...skills].filter(c => !seen.has(c.name) && seen.add(c.name));
    slItems = all.filter(c => c.name.toLowerCase().startsWith(q)).concat(q ? all.filter(c => !c.name.toLowerCase().startsWith(q) && c.name.toLowerCase().includes(q)) : []).slice(0, 40);
    slSel = 0; slPaint();
  }
  function slPick(i) { const c = slItems[i]; if (!c) return; T.value = '/' + c.name + ' '; slHide(); T.dispatchEvent(new Event('input')); T.focus(); }
  T.addEventListener('input', slUpdate);
  T.addEventListener('keydown', e => { if (SL.hidden || e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); slSel = (slSel + (e.key === 'ArrowDown' ? 1 : -1) + slItems.length) % slItems.length; slPaint(); }
    else if (e.key === 'Tab' || (e.key === 'Enter' && !coarse.matches && !e.shiftKey)) { e.preventDefault(); e.stopImmediatePropagation(); slPick(slSel); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); slHide(); } }, true);
  T.addEventListener('blur', () => setTimeout(slHide, 150));
  T.addEventListener('focus', () => setTimeout(() => { if (nearBottom()) toBottom(false); }, 250));
  $('jump').onclick = () => { pinned = true; toBottom(true); };
  const sname = () => { const n = String((sess && sess.name) || ''); return n.length > 10 ? n.slice(0, 9) + '…' : n; };
  const stopKey = () => pane + '|' + (sess ? sess.seq : '');
  function resetStop() { stopArm = 0; stopFor = ''; const b = $('stop'); b.textContent = '중단'; b.classList.remove('arm'); b.removeAttribute('aria-label'); }
  $('stop').onclick = async () => {
    const b = $('stop'); if (!pane) return; const c = cache(pane), p = pane, nm = String((sess && sess.name) || '');
    if (!stopArm || stopFor !== stopKey()) { stopArm = Date.now(); stopFor = stopKey(); b.textContent = '정말 중단? ' + sname(); b.setAttribute('aria-label', '정말 ' + nm + ' 세션을 중단할까요'); b.classList.add('arm'); const k = stopFor; setTimeout(() => { if (stopFor === k && Date.now() - stopArm >= 2400) resetStop(); }, 2500); return; }
    resetStop(); c.interrupting = true;
    // 일하고 있지 않을 때의 409 는 오류가 아니라 조용한 안내
    try { const r = await api('/api/interrupt', { pane: p }); toast(r.ok ? '“' + nm + '” 중단 신호를 보냈습니다' : r.detail === 'not working' ? '“' + nm + '” 는 이미 멈춰 있습니다' : '중단하지 못했습니다'); } catch (e) { toast('중단하지 못했습니다: ' + e.message); }
    c.interrupting = false; if (p === pane) { clearTimeout(timer); poll(); }
  };

  // ---------- 키보드: 입력창은 키보드 위, 줄어드는 건 로그뿐 ----------
  function fitViewport() {
    const vv = window.visualViewport, sh = $('sheet'); if (!vv || !pane) { sh.style.bottom = sh.style.height = ''; document.body.classList.remove('kb'); return; }
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    if (kb > 80) { sh.style.bottom = kb + 'px'; sh.style.height = Math.min(vv.height - 6, window.innerHeight * 0.88) + 'px'; document.body.classList.add('kb'); if (nearBottom()) toBottom(false); }
    else { sh.style.bottom = sh.style.height = ''; document.body.classList.remove('kb'); }
  }
  if (window.visualViewport) { visualViewport.addEventListener('resize', fitViewport); visualViewport.addEventListener('scroll', fitViewport); }
  document.addEventListener('visibilitychange', () => { if (document.hidden) clearTimeout(timer); else if (pane) { clearTimeout(timer); poll(); } });

  // 세션을 바꾸거나 닫을 때 가장 먼저: 이전 세션의 답 카드, 추천 칩, 중단 확인을 화면에서 지운다(첫 폴링을 기다리지 않는다)
  function leave() {
    if (pane) { const o = cache(pane); o.draft = T.value; o.armed = ''; o.armedAt = 0; o.akey = ''; o.qkey = ''; }
    const a = $('answer'); a.replaceChildren(); a.hidden = true; const q = $('quick'); q.replaceChildren(); q.hidden = true; $('qcap').hidden = true; $('skip').hidden = true; resetStop(); $('stop').hidden = true; $('links').hidden = true; $('linkbox').hidden = true; $('setbtn').hidden = true; $('setbar').hidden = true; $('atts').hidden = true; $('attmenu').hidden = true; endRename();
  }
  const busy = () => [...caches.values()].some(c => c.pends.length || c.sending || c.choosing || c.interrupting || c.setBusy || c.draft.trim() || (c.atts && c.atts.length));   // 요청이 오가는 중이거나 쓰던 글이 있으면 스스로 새로고침하지 않는다

  return {
    rename() { $('s-name').click(); },
    get pane() { return pane; },
    open(p, s) {
      leave(); pane = p; gen++; sess = s; els.clear(); msgs.replaceChildren(); tail.replaceChildren(); clearTimeout(timer);
      const c = cache(p); c.fresh = false; c.dk = s && s.sid ? 'office.draft.' + s.sid : ''; if (!c.draft && c.dk) c.draft = localStorage.getItem(c.dk) || '';   // 앱이 꺼졌다 켜져도 쓰던 글이 남는다
      T.value = c.draft; grow(); showErr(c); this.update(s);
      c.tkey = ''; if (c.messages.length) { for (const m of c.messages) { const e = makeMsg(m); els.set(m.id, e); msgs.append(e.el); } paintTail(c); paintDock(c); toBottom(false); } // 캐시가 있으면 바로 그린다
      paintLinks(c); paintSet(c); paintAtts(c); setSendUi(c); fitViewport(); pinned = true; touched = 0; toBottom(false); requestAnimationFrame(() => requestAnimationFrame(() => { if (pinned && pane === p) toBottom(false); })); poll();
    },
    close() { leave(); pane = null; gen++; clearTimeout(timer); sess = null; fitViewport(); },
    update(s) {
      sess = s; if (!s || !pane) return; if (stopArm && stopFor !== stopKey()) resetStop(); const c = cache(pane); const av = $('s-av'); if (av.dataset.pane !== pane) { av.dataset.pane = pane; av.dataset.u = ''; av.classList.remove('img'); av.style.backgroundImage = ''; } if (paintAvatars) paintAvatars();
      if ($('s-rename').hidden) $('s-name').textContent = s.name; $('s-field').textContent = s.fieldLabel || '';
      $('s-run').textContent = [s.pets ? '· 서브에이전트 ' + s.pets : '', s.shells ? '· 쉘 ' + s.shells : ''].filter(Boolean).join(' ');   // 책상 옆 강아지와 고양이가 무엇인지 여기서 읽힌다 $('s-dot').style.background = s.color || ''; $('s-state').textContent = s.label || '';
      $('s-cwd').textContent = '· ' + s.kind + ' · ' + String(s.cwd || '').replace('/home/you', '~');
      if (c.loaded) { paintDock(c); maybeAck(c); }
    },
    nearBottom, grow, busy, _cache: caches,
  };
}
