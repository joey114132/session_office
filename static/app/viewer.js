// 전체 화면 미디어 뷰어: ~/.claude/references/artifact-image-viewer.html 의 CSS, 마크업, JS 를 옮긴 것에
// 영상, 이전/다음(버튼, 방향키, 좌우 쓸기), 뒤로가기 층을 더했다. 마크업과 CSS 는 index.html 에 있다.
export function createViewer({ push, pop, onMissing }) {
  const $ = id => document.getElementById(id);
  const lb = $('lb'), st = $('lbs'), im = Object.assign(document.createElement('img'), { id: 'lbimg', alt: '', draggable: false }), cap = $('lbcap'), bx = $('lbx'), lens = $('lens'), zv = $('lbz-v'), bl = $('lbz-loupe'), bi = $('lbz-in');
  const vw = $('lbvw'), vd = $('lbv'), nav = $('lbnav'), zoomBar = $('lbzoom'), cnt = $('lbc'), bp = $('lbp'), bn = $('lbn');
  let items = [], idx = 0, opener = null, open = false, closing = false;
  let z = 1, tx = 0, ty = 0, fit = 1, nw = 0, nh = 0, loupe = false, ptrs = {}, np = 0, pinch = null, drag = null, dn = null, sw = null;
  const MAX = 8, LZ = 3, STEPS = [1, 1.5, 2, 3, 4, 6, 8];
  const size = () => ({ w: st.clientWidth, h: st.clientHeight });
  const isVideo = () => !!items[idx] && items[idx].kind !== 'image';

  function clamp() {
    const s = size(), sc = fit * z, dw = nw * sc, dh = nh * sc;
    tx = dw <= s.w ? (s.w - dw) / 2 : Math.min(0, Math.max(s.w - dw, tx));
    ty = dh <= s.h ? (s.h - dh) / 2 : Math.min(0, Math.max(s.h - dh, ty));
  }
  function apply() {
    clamp(); im.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + (fit * z) + ')';
    let si = -1; for (let k = 0; k < STEPS.length; k++) if (Math.abs(STEPS[k] - z) < 0.001) si = k;
    zv.textContent = Math.round(z * 100) + '%'; zv.title = si >= 0 ? (si + 1) + ' / ' + STEPS.length + ' 단계' : '';
    const atMax = z >= MAX - 0.001;
    bi.textContent = atMax ? '↺' : '+'; bi.setAttribute('aria-label', atMax ? '처음 크기로 돌아가기' : '한 단계 확대'); bi.title = atMax ? '최대 확대입니다. 누르면 처음 크기로 돌아갑니다' : '한 단계 확대';
    st.classList.toggle('max', atMax); st.classList.toggle('pan', z > 1 && !loupe);
  }
  function refit() { const s = size(); if (nw) fit = Math.min(s.w / nw, s.h / nh); }
  function setZoom(n, cx, cy) {
    n = Math.max(1, Math.min(MAX, n)); const s = size(); if (cx == null) { cx = s.w / 2; cy = s.h / 2; }
    const r = n / z; tx = cx - (cx - tx) * r; ty = cy - (cy - ty) * r; z = n; apply();
  }
  const stepIn = (cx, cy) => { for (let k = 0; k < STEPS.length; k++) if (STEPS[k] > z * 1.001) { setZoom(STEPS[k], cx, cy); return; } setZoom(1); };
  const stepOut = (cx, cy) => { for (let k = STEPS.length - 1; k >= 0; k--) if (STEPS[k] < z / 1.001) { setZoom(STEPS[k], cx, cy); return; } setZoom(1); };
  function setLoupe(on) { loupe = on; bl.setAttribute('aria-pressed', on ? 'true' : 'false'); st.classList.toggle('loupe', on); if (!on) lens.hidden = true; apply(); }
  function moveLens(e) {
    if (!loupe) return;
    const r = st.getBoundingClientRect(), px = e.clientX - r.left, py = e.clientY - r.top, sc = fit * z, u = (px - tx) / sc, v = (py - ty) / sc;
    if (u < 0 || v < 0 || u > nw || v > nh) { lens.hidden = true; return; }
    const half = 90, up = e.pointerType === 'touch' ? 120 : 0; lens.hidden = false;
    lens.style.left = (e.clientX - half) + 'px'; lens.style.top = (e.clientY - half - up) + 'px';
    lens.style.backgroundImage = "url('" + im.src + "')"; lens.style.backgroundSize = (nw * sc * LZ) + 'px ' + (nh * sc * LZ) + 'px';
    lens.style.backgroundPosition = (half - u * sc * LZ) + 'px ' + (half - v * sc * LZ) + 'px';
  }
  function ready() { nw = im.naturalWidth; nh = im.naturalHeight; im.style.width = nw + 'px'; im.style.height = nh + 'px'; refit(); z = 1; apply(); }

  function stopVideo() { try { vd.pause(); } catch (e) {} vd.removeAttribute('src'); vd.load(); }
  function show(i) {
    idx = i; const it = items[i]; z = 1; ptrs = {}; np = 0; pinch = null; drag = null; dn = null; sw = null; setLoupe(false);
    cap.textContent = it.name; cnt.textContent = (i + 1) + ' / ' + items.length; nav.hidden = items.length < 2; bp.disabled = i === 0; bn.disabled = i === items.length - 1;
    if (it.kind === 'image') {
      stopVideo(); vw.hidden = true; st.hidden = false; zoomBar.hidden = false; nw = 0; im.alt = it.name; if (!im.isConnected) st.append(im);
      im.onload = ready; im.onerror = () => { cap.textContent = it.name + ' (불러오지 못했습니다)'; if (onMissing) onMissing(it.path); };
      im.src = it.url; if (im.complete && im.naturalWidth) ready();
    } else {
      im.remove(); im.removeAttribute('src'); im.onload = im.onerror = null; lens.hidden = true; st.hidden = true; zoomBar.hidden = true; vw.hidden = false;
      vd.onerror = () => { cap.textContent = it.name + ' (재생하지 못했습니다)'; if (onMissing) onMissing(it.path); };
      vd.src = it.url; const p = vd.play(); if (p && p.catch) p.catch(() => {});
    }
  }
  function openAt(list, index, from) {
    if (!list.length) return; items = list; opener = from || document.activeElement; open = true;
    lb.hidden = false; document.documentElement.style.overflow = 'hidden'; if (push) push('viewer', () => close(true)); show(Math.max(0, Math.min(index, list.length - 1))); bx.focus();
  }
  function close(fromPop) {
    if (!open || closing) return; closing = true; open = false;
    stopVideo(); lb.hidden = true; lens.hidden = true; im.remove(); im.removeAttribute('src'); im.onload = im.onerror = null; document.documentElement.style.overflow = '';
    if (!fromPop && pop) pop('viewer'); if (opener && opener.focus && opener.isConnected) opener.focus(); closing = false;
  }
  const go = d => { const n = idx + d; if (n >= 0 && n < items.length) show(n); };

  bx.addEventListener('click', () => close());
  bp.addEventListener('click', () => go(-1)); bn.addEventListener('click', () => go(1));
  bi.addEventListener('click', () => stepIn()); $('lbz-out').addEventListener('click', () => stepOut()); $('lbz-fit').addEventListener('click', () => setZoom(1)); bl.addEventListener('click', () => setLoupe(!loupe));
  st.addEventListener('wheel', e => { e.preventDefault(); const r = st.getBoundingClientRect(); setZoom(z * Math.exp(-e.deltaY * 0.002), e.clientX - r.left, e.clientY - r.top); moveLens(e); }, { passive: false });
  st.addEventListener('pointerdown', e => {
    try { st.setPointerCapture(e.pointerId); } catch (x) {}
    if (!ptrs[e.pointerId]) np++; ptrs[e.pointerId] = e;
    if (np === 2) { const k = Object.keys(ptrs), a = ptrs[k[0]], b = ptrs[k[1]]; pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1, z }; drag = null; dn = null; sw = null; return; }
    if (loupe) { moveLens(e); return; }
    dn = { x: e.clientX, y: e.clientY, id: e.pointerId }; sw = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (z > 1) { drag = { x: e.clientX, y: e.clientY, tx, ty }; st.classList.add('grabbing'); }
  });
  st.addEventListener('pointermove', e => {
    if (ptrs[e.pointerId]) ptrs[e.pointerId] = e;
    if (dn && Math.hypot(e.clientX - dn.x, e.clientY - dn.y) >= 5) dn = null;
    if (pinch && np === 2) { const k = Object.keys(ptrs), a = ptrs[k[0]], b = ptrs[k[1]], r = st.getBoundingClientRect(); setZoom(pinch.z * (Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.d), (a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top); return; }
    if (loupe) { moveLens(e); return; }
    if (drag) { tx = drag.tx + e.clientX - drag.x; ty = drag.ty + e.clientY - drag.y; apply(); }
  });
  function up(e) {
    if (sw && e.type === 'pointerup' && z <= 1.001 && !loupe && np < 2) {                         // 확대하지 않았을 때 좌우로 쓸면 이전/다음
      const dx = e.clientX - sw.x, dy = e.clientY - sw.y; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.5) { dn = null; go(dx < 0 ? 1 : -1); }
    }
    if (dn && dn.id === e.pointerId && e.type === 'pointerup' && !loupe) { const r = st.getBoundingClientRect(); stepIn(e.clientX - r.left, e.clientY - r.top); }
    dn = null; sw = null; if (ptrs[e.pointerId]) { delete ptrs[e.pointerId]; np = Math.max(0, np - 1); } if (np < 2) pinch = null; drag = null; st.classList.remove('grabbing'); if (e.pointerType === 'touch') lens.hidden = true;
  }
  st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
  st.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') lens.hidden = true; });
  addEventListener('resize', () => { if (open && !isVideo()) { refit(); apply(); } });
  document.addEventListener('keydown', e => {
    if (!open) return; const t = document.activeElement;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); close(); return; }
    if (e.key === 'ArrowLeft' && t !== vd) { go(-1); e.preventDefault(); } else if (e.key === 'ArrowRight' && t !== vd) { go(1); e.preventDefault(); }
    else if (!isVideo() && (e.key === '+' || e.key === '=')) { stepIn(); e.preventDefault(); }
    else if (!isVideo() && (e.key === '-' || e.key === '_')) { stepOut(); e.preventDefault(); }
    else if (!isVideo() && e.key === '0') setZoom(1);
    else if (!isVideo() && (e.key === 'l' || e.key === 'L')) setLoupe(!loupe);
    else if (e.key === 'Tab') {
      const f = [...lb.querySelectorAll('button, video')].filter(b => !b.disabled && b.offsetParent !== null); if (!f.length) return;
      let i = f.indexOf(t); if (e.shiftKey) i = i <= 0 ? f.length - 1 : i - 1; else i = i === f.length - 1 ? 0 : i + 1; f[i].focus(); e.preventDefault();
    }
  }, true);
  return { open: openAt, close, isOpen: () => open };
}
