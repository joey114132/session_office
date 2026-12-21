// 화면 설정: + 시트 아래 언어 탭(Lucian UX/UI #416)과 테마 스위치(Lucian #447). 값은 이 브라우저의 localStorage 에 둔다
// Lucian UX/UI Prompt #416, #447 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/
import { LANG } from './i18n.js';
let theme = localStorage.getItem('office.theme') || 'dark';
const apply = t => { document.documentElement.dataset.theme = t; document.querySelector('meta[name=theme-color]')?.setAttribute('content', t === 'light' ? '#f5f1ea' : '#14121a'); };
apply(theme);

const sw = document.getElementById('theme-sw');
if (sw) { sw.setAttribute('aria-checked', String(theme === 'dark'));
  sw.addEventListener('click', () => { theme = theme === 'dark' ? 'light' : 'dark'; sw.setAttribute('aria-checked', String(theme === 'dark')); localStorage.setItem('office.theme', theme); apply(theme); }); }

const tl = document.getElementById('lang-tabs');
if (tl) {
  const th = tl.querySelector('.u416-th'), tabs = [...tl.querySelectorAll('.u416-tab')];
  let cur = Math.max(0, tabs.findIndex(t => t.dataset.v === LANG));
  const thumb = (i, dir) => { const t = tabs[i], W = tl.clientWidth;
    th.style.setProperty('--tl', dir > 0 ? '.62s' : '.38s'); th.style.setProperty('--tr', dir > 0 ? '.38s' : '.62s');
    th.style.setProperty('--l', t.offsetLeft + 'px'); th.style.setProperty('--r', (W - t.offsetLeft - t.offsetWidth) + 'px'); };
  const mark = i => tabs.forEach((t, k) => { t.setAttribute('aria-selected', String(k === i)); t.tabIndex = k === i ? 0 : -1; });
  const select = (i, focus) => { if (i === cur) return; thumb(i, i > cur ? 1 : -1); cur = i; mark(i); if (focus) tabs[i].focus({ preventScroll: true });
    localStorage.setItem('office.lang', tabs[i].dataset.v); setTimeout(() => location.reload(), 450); };   // 바뀐 문구를 되돌릴 사전이 없어 thumb 가 닿은 뒤 새로 연다
  mark(cur); tabs.forEach((t, i) => t.addEventListener('click', () => select(i)));
  tl.addEventListener('keydown', e => { const n = tabs.length, to = e.key === 'ArrowRight' ? cur + 1 : e.key === 'ArrowLeft' ? cur - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : null;
    if (to === null) return; e.preventDefault(); select((to + n) % n, true); });
  // 시트가 열려 보일 때 thumb 자리를 잡는다(닫혀 있으면 폭이 0)
  new ResizeObserver(() => { if (tl.clientWidth) { th.style.transition = 'none'; thumb(cur, 1); void th.offsetWidth; th.style.transition = ''; } }).observe(tl);
}

// 설정 창(사용자 2026-12-21 "테마나 이런건 setting ui 만들어서"): 헤더 톱니바퀴로 열고 X, 바깥 누르기, 뒤로가기로 닫는다
export function initSettings({ pushLayer, popLayer }) {
  const box = document.getElementById('set'), btn = document.getElementById('set-btn'); if (!box || !btn) return;
  const close = fromPop => { if (box.hidden) return; box.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (!fromPop) popLayer('set'); };
  const open = () => { if (!box.hidden) return; box.hidden = false; btn.setAttribute('aria-expanded', 'true'); pushLayer('set', () => close(true)); (box.querySelector('[aria-selected=true]') || box.querySelector('button')).focus({ preventScroll: true }); };
  // 좁은 폰(480px 이하)은 헤더 한 줄에 자리가 없어(390px 에서 63px 넘침) 오른쪽 아래 확대 버튼 묶음 맨 위로 옮긴다
  const mq = matchMedia('(max-width:480px)'), ctl = document.getElementById('ctl'), nb = document.getElementById('new-btn');
  const place = () => { if (mq.matches && ctl) ctl.prepend(btn); else if (nb) nb.after(btn); };
  place(); mq.addEventListener('change', place);
  btn.addEventListener('click', () => (box.hidden ? open() : close()));
  document.getElementById('set-x').addEventListener('click', () => close());
  document.addEventListener('pointerdown', e => { if (!box.hidden && !box.contains(e.target) && !btn.contains(e.target)) close(); });
  box.addEventListener('keydown', e => { if (e.key === 'Escape') close(); });
}
