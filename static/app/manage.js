// 세션 관리 창: 새 세션(일꾼) 만들기와 닫은 세션 다시 열기
const $ = id => document.getElementById(id);
export const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
import { SPECIES } from './look.js';
const short = p => String(p || '').replace(/^\/home\/[^/]+/, '~');
export function ago(sec) { const m = Math.max(1, Math.round((Date.now() / 1000 - sec) / 60)); return m < 60 ? m + '분 전' : m < 60 * 24 ? Math.round(m / 60) + '시간 전' : Math.round(m / 1440) + '일 전'; }

export function createManage({ api, toast, pushLayer, popLayer, refresh }) {
  const box = $('mk'), btn = $('new-btn'); let busy = false;
  const setBusy = b => { busy = b; $('mk-go').disabled = b; for (const x of box.querySelectorAll('#mk-hist button')) x.disabled = b; };
  // 만들기와 재개는 서버가 탭을 열고 에이전트를 띄우는 데 몇 초 걸린다: 창을 닫고, 나타날 때까지 몇 번 새로 읽는다
  async function send(body, okText) {
    if (busy) return; setBusy(true); let r;
    try { r = await api('/api/session', body); } catch (e) { r = { ok: false, detail: e.message || String(e) }; }
    setBusy(false);
    if (r && r.ok) { toast(okText); close(); for (const ms of [2500, 6000, 12000, 20000]) setTimeout(refresh, ms); }
    else toast('만들지 못했습니다: ' + ((r && r.detail) || '알 수 없음'));
  }
  function fill(d) {
    const cwd = $('mk-cwd'), kind = $('mk-kind'), list = $('mk-hist'), keep = cwd.value;
    cwd.replaceChildren(...(d.folders || []).map(f => { const o = el('option', '', short(f)); o.value = f; return o; })); const other = el('option', '', '직접 입력…'); other.value = '__other'; cwd.append(other);
    if ([...cwd.options].some(o => o.value === keep)) cwd.value = keep; $('mk-cwd2').hidden = cwd.value !== '__other';
    const ch = $('mk-char'); if (!ch.options.length) { const o = el('option', '', '랜덤'); o.value = ''; ch.append(o, ...Object.entries(SPECIES).map(([k, v]) => { const x = el('option', '', v.label); x.value = k; return x; })); }   // 고르지 않으면 지금처럼 세션마다 정해진다(사용자 2026-12-21 "내껀 랜덤")
    kind.replaceChildren(...(d.kinds || ['claude']).map(k => { const o = el('option', '', k); o.value = k; return o; }));
    const hist = Array.isArray(d.history) ? d.history : []; $('mk-empty').hidden = hist.length > 0;
    list.replaceChildren(...hist.map(h => { const li = el('li'), b = el('button'); b.type = 'button'; b.disabled = busy;
      b.append(el('b', '', h.title), el('small', '', short(h.cwd) + ' · ' + ago(h.mtime)));
      b.onclick = () => send({ action: 'resume', sid: h.sid }, '“' + h.title + '” 을 다시 여는 중입니다'); li.append(b); return li; }));
  }
  async function load() { try { fill(await api('/api/history')); } catch (e) { toast('목록을 불러오지 못했습니다'); } }
  function open() { if (!box.hidden) return; box.hidden = false; btn.setAttribute('aria-expanded', 'true'); pushLayer('mk', () => close(true)); load(); $('mk-name').focus({ preventScroll: true }); }
  function close(fromPop) { if (box.hidden) return; box.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (!fromPop) popLayer('mk'); }
  btn.onclick = () => (box.hidden ? open() : close());
  $('mk-x').onclick = () => close();
  $('mk-cwd').onchange = e => { $('mk-cwd2').hidden = e.target.value !== '__other'; if (!$('mk-cwd2').hidden) $('mk-cwd2').focus(); };
  $('mk-form').onsubmit = e => { e.preventDefault(); const sel = $('mk-cwd').value, cwd = sel === '__other' ? $('mk-cwd2').value.trim() : sel, name = $('mk-name').value.trim();
    if (!cwd) { toast('폴더를 골라 주세요'); return; }
    send({ action: 'new', kind: $('mk-kind').value, species: $('mk-char').value, cwd, name: name || cwd.split('/').filter(Boolean).pop() || '세션' }, '새 세션을 만드는 중입니다. 곧 사무실에 나타납니다').then(() => { if (box.hidden) $('mk-name').value = ''; }); };
  document.addEventListener('pointerdown', e => { if (!box.hidden && !box.contains(e.target) && !btn.contains(e.target)) close(); });
  return { open, close, get busy() { return busy; } };
}
