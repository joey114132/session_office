// 대화 속 로컬 미디어: 메시지 아래 썸네일 타일(이미지, 영상 첫 장면, 소리 플레이어)과 경로 글자 누르기. 파일은 /api/file 로 받는다.
const MAX_TILES = 12;
const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
const KIND = { png: 'image', jpg: 'image', jpeg: 'image', webp: 'image', gif: 'image', mp4: 'video', webm: 'video', mov: 'video', m4v: 'video', mp3: 'audio', wav: 'audio', m4a: 'audio', ogg: 'audio' };
export const kindOf = p => KIND[(p.split('.').pop() || '').toLowerCase()] || 'image';
export const urlOf = p => '/api/file?path=' + encodeURIComponent(p);
const nameOf = p => p.split('/').pop() || p;
const fmt = s => { if (!isFinite(s)) return ''; s = Math.round(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

export function createMedia({ viewer, scroller }) {
  const missing = new Set(); let io = null;
  const itemOf = p => ({ path: p, kind: kindOf(p), url: urlOf(p), name: nameOf(p) });
  function gone(path) { missing.add(path); document.querySelectorAll('.mpath').forEach(x => { if (x.dataset.path === path) x.classList.add('gone'); }); }

  function collapse(tile) {
    const grid = tile.parentNode; gone(tile.dataset.path); tile.remove();
    if (grid && !grid.querySelector('.mtile, .maudio')) { const more = grid.nextSibling; if (more && more.classList && more.classList.contains('mmore')) more.remove(); grid.remove(); }
  }
  function fill(tile) {
    if (tile.dataset.filled) return; tile.dataset.filled = '1'; const p = tile.dataset.path, k = tile.dataset.kind;
    if (k === 'image') {
      const im = new Image(); im.className = 'zoomable'; im.alt = nameOf(p); im.decoding = 'async'; im.draggable = false;
      im.onload = () => tile.classList.add('ok'); im.onerror = () => collapse(tile); im.src = urlOf(p); tile.prepend(im);
    } else if (k === 'video') {
      const v = document.createElement('video'); v.muted = true; v.preload = 'metadata'; v.setAttribute('playsinline', ''); v.tabIndex = -1; v.disablePictureInPicture = true;
      v.onloadedmetadata = () => { const d = fmt(v.duration); if (d) { tile.dataset.dur = d; const b = tile.querySelector('.mdur'); if (b) b.textContent = d; } tile.classList.add('ok'); };
      v.onerror = () => collapse(tile); v.src = urlOf(p) + '#t=0.1'; tile.prepend(v);
    } else {
      const a = tile.querySelector('audio'); fetch(urlOf(p), { headers: { Range: 'bytes=0-0' } }).then(r => { if (r.status === 404) collapse(tile); else if (r.body) r.body.cancel(); }).catch(() => {}); if (a) a.preload = 'none';
    }
  }
  function unfill(tile) {   // 화면 밖 영상은 <video> 요소를 두지 않는다(첫 장면이 필요하면 다시 들어올 때 다시 받는다)
    if (tile.dataset.kind !== 'video') return; const v = tile.querySelector('video'); if (v) { v.removeAttribute('src'); v.load(); v.remove(); } delete tile.dataset.filled;
  }
  function observer() {
    if (io) return io;
    io = new IntersectionObserver(es => { for (const e of es) { if (!e.target.isConnected) continue; if (e.isIntersecting) fill(e.target); else unfill(e.target); } }, { root: scroller, rootMargin: '300px 0px' });
    return io;
  }
  function listOf(grid) { return [...grid.querySelectorAll('.mtile')].filter(t => !missing.has(t.dataset.path)).map(t => itemOf(t.dataset.path)); }
  function openList(list, path, from) { const i = list.findIndex(x => x.path === path); if (i < 0) list = [...list, itemOf(path)]; viewer.open(list, i < 0 ? list.length - 1 : i, from); }

  // 한 메시지의 경로 목록으로 타일 묶음을 만든다(없으면 null)
  function build(paths) {
    const uniq = [...new Set(paths)].filter(p => !missing.has(p)); if (!uniq.length) return null;
    const shown = uniq.slice(0, MAX_TILES), wrap = el('div', 'mwrap'), grid = el('div', 'mgrid'); wrap.append(grid);
    for (const p of shown) {
      const k = kindOf(p);
      if (k === 'audio') {
        const box = el('div', 'maudio'), a = el('audio'); box.dataset.path = p; box.dataset.kind = 'audio'; a.controls = true; a.preload = 'none'; a.src = urlOf(p); a.setAttribute('aria-label', nameOf(p));
        box.append(el('span', 'mname', nameOf(p)), a); grid.append(box); observer().observe(box); continue;
      }
      const t = el('button', 'mtile'); t.type = 'button'; t.dataset.path = p; t.dataset.kind = k; t.setAttribute('aria-label', (k === 'video' ? '영상 재생: ' : '크게 보기: ') + nameOf(p));
      if (k === 'video') { t.append(el('span', 'mplay', '▶'), el('span', 'mdur')); }
      t.append(el('span', 'mname', nameOf(p)));
      t.addEventListener('click', () => openList(listOf(grid), p, t));
      grid.append(t); observer().observe(t);
    }
    if (uniq.length > shown.length) wrap.append(el('div', 'mmore', '외 ' + (uniq.length - shown.length) + '개'));
    return wrap;
  }
  // 글 속 경로를 누르면 타일을 누른 것과 같다. 소리는 그 메시지의 플레이어를 재생한다
  function pathTap(span) {
    const p = span.dataset.path; if (!p || missing.has(p)) return; const msg = span.closest('.m'), grid = msg && msg.querySelector('.mgrid'), k = kindOf(p);
    if (k === 'audio') { const box = msg && [...msg.querySelectorAll('.maudio')].find(x => x.dataset.path === p); const a = box && box.querySelector('audio'); if (a) { a.scrollIntoView({ block: 'nearest' }); a.play().catch(() => {}); } else viewer.open([itemOf(p)], 0, span); return; }
    openList(grid ? listOf(grid) : [], p, span);
  }
  function bind(container) {
    container.addEventListener('click', e => { const s = e.target.closest && e.target.closest('.mpath'); if (s) { e.preventDefault(); pathTap(s); } });
    container.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('mpath')) { e.preventDefault(); pathTap(e.target); } });
  }
  return { build, bind, missing };
}
