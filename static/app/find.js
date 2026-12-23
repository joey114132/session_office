// 대화 검색 창: 키워드로 열린 세션과 닫은 세션의 대화를 찾고, 고르면 그 세션을 연다
import { ago, el } from '/static/app/manage.js';
const $ = id => document.getElementById(id);
const when = ts => { const d = new Date(ts * 1000), p = n => String(n).padStart(2, '0'); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
const who = h => (h.role === 'user' ? '나' : 'Claude');

// 찾은 낱말만 <mark> 로 감싼다. 글은 항상 텍스트 노드로 넣는다
export function marked(text, words) {
  const box = el('span'); box.dataset.noi18n = ''; const low = text.toLowerCase(); let at = 0;
  while (at < text.length) {
    let i = -1, w = ''; for (const x of words) { const k = low.indexOf(x, at); if (k >= 0 && (i < 0 || k < i)) { i = k; w = x; } }
    if (i < 0) break;
    box.append(text.slice(at, i), el('mark', '', text.slice(i, i + w.length))); at = i + w.length;
  }
  box.append(text.slice(at)); return box;
}

export function createFind({ api, toast, pushLayer, popLayer, nameOf, openPane, openWhenReady }) {
  const box = $('find'), btn = $('find-btn'), input = $('find-q'), list = $('find-list'), note = $('find-note'), bar = $('hitbar'); let busy = false, run = 0, barPane = null;
  const say = t => { note.textContent = t; note.hidden = !t; };
  const setBusy = b => { busy = b; for (const x of list.querySelectorAll('button')) x.disabled = b; };

  // 대화창 위의 띠: 찾은 말이 지금 화면에 불러온 최근 대화보다 오래됐어도 무슨 말이었는지 보인다
  function showHit(pane, h, words) {
    barPane = pane; bar.hidden = !h; if (!h) return;
    $('hit-meta').textContent = when(h.ts) + ' · ' + who(h); $('hit-text').replaceChildren(marked(h.text, words));
    let n = 0; const seek = () => { const m = h.id && barPane === pane && [...document.querySelectorAll('#msgs > [data-id]')].find(e => e.dataset.id === h.id);
      if (m) { m.scrollIntoView({ block: 'center' }); m.classList.add('hit'); setTimeout(() => m.classList.remove('hit'), 4000); } else if (++n < 12 && barPane === pane) setTimeout(seek, 500); };
    setTimeout(seek, 500);
  }
  async function pick(s, h, words) {
    if (busy) return;
    if (s.pane) { close(); if (openPane(s.pane)) showHit(s.pane, h, words); else toast('그 세션이 방금 닫혔습니다. 다시 찾아 주세요'); return; }
    setBusy(true); let r;
    try { r = await api('/api/session', { action: 'resume', sid: s.sid }); } catch (e) { r = { ok: false, detail: e.message || String(e) }; }
    setBusy(false); if (!r || !r.ok) { toast('열지 못했습니다: ' + ((r && r.detail) || '알 수 없음')); return; }
    toast('닫은 세션을 다시 여는 중입니다'); close();
    if (await openWhenReady(r.pane)) showHit(r.pane, h, words); else toast('세션이 아직 나타나지 않았습니다. 잠시 뒤 사무실에서 확인해 주세요');
  }
  function row(s, words) {
    const li = el('li'), title = el('b', '', (s.pane && nameOf(s.pane)) || s.title), meta = el('small'); title.dataset.noi18n = '';
    meta.append(el('i', s.pane ? 'on' : '', s.pane ? '열려 있음' : '닫힘'), el('span', '', ago(s.mtime)), el('span', '', s.count ? s.count + '번 나옴' : '제목에 있음'));
    const head = el('button', 'fh'); head.type = 'button'; head.append(title, meta); head.onclick = () => pick(s, s.hits[0], words); li.append(head);
    for (const h of s.hits) { const b = el('button', 'fs'); b.type = 'button'; b.append(el('small', '', when(h.ts) + ' · ' + who(h)), marked(h.text, words)); b.onclick = () => pick(s, h, words); li.append(b); }
    return li;
  }
  async function go() {
    const q = input.value.trim(), words = q.normalize('NFC').toLowerCase().split(/\s+/).filter(Boolean), me = ++run;
    if (q.length < 2) { say('두 글자 이상 적어 주세요'); return; }
    list.replaceChildren(); say('찾는 중입니다…'); let d;
    try { d = await api('/api/search?q=' + encodeURIComponent(q)); } catch (e) { if (me === run) say(/'rg'/.test(e.message) ? '검색하려면 서버 컴퓨터에 ripgrep(rg)을 설치해 주세요' : '찾지 못했습니다. 더 긴 낱말로 다시 찾아 주세요'); return; }
    if (me !== run) return;   // 그 사이 다른 낱말로 다시 찾았다
    const found = d.sessions || []; list.replaceChildren(...found.map(s => row(s, words))); say(found.length ? '' : '그 말이 나온 세션이 없습니다');
  }
  function open() { if (!box.hidden) return; box.hidden = false; btn.setAttribute('aria-expanded', 'true'); pushLayer('find', () => close(true)); input.focus({ preventScroll: true }); input.select(); }
  function close(fromPop) { if (box.hidden) return; box.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (!fromPop) popLayer('find'); }
  btn.onclick = () => (box.hidden ? open() : close());
  $('find-x').onclick = () => close(); $('hit-x').onclick = () => { bar.hidden = true; barPane = null; };
  $('find-form').onsubmit = e => { e.preventDefault(); input.blur(); go(); };
  document.addEventListener('pointerdown', e => { if (!box.hidden && !box.contains(e.target) && !btn.contains(e.target)) close(); });
  return { opened(pane) { if (pane !== barPane) { bar.hidden = true; barPane = null; } } };
}
