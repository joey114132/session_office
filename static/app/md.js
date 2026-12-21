// 안전한 Markdown 렌더러: DOM 은 createElement/textContent 로만 만든다(대화 글을 innerHTML 에 넣지 않는다)
const el = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
const text = s => document.createTextNode(s);
import { t } from './i18n.js';
const SAFE_URL = /^https?:\/\/[^\s<>"']+$/i;

// 링크와 로컬 미디어 경로 찾기. 맨 URL 은 한글 앞에서 끊는다(URL 바로 뒤에 붙은 조사 "을 를 에 입니다" 는 주소가 아니다)
const EXT = 'png|jpe?g|webp|gif|mp4|webm|mov|m4v|mp3|wav|m4a|ogg';
const AUTO_SRC = String.raw`(?<![A-Za-z0-9_])(https?:\/\/[^\s<>"'\u3131-\u318E\uAC00-\uD7A3]+)|(?<![\w:/.~-])((?:file:\/\/)?\/[^\s\x60'"<>()\[\]|]*?\.(?:${EXT})(?![A-Za-z0-9_]))`;
const AUTO = new RegExp(AUTO_SRC, 'iy'), AUTO_G = new RegExp(AUTO_SRC, 'ig');
const PATH_FULL = new RegExp(String.raw`^(?:file:\/\/)?\/[^\n]*\.(?:${EXT})$`, 'i');   // 띄어쓰기가 든 경로는 백틱이나 마크다운 링크 안에서만 쓴다
let sink = null;                                                                         // 렌더 중 찾은 로컬 미디어 경로를 모으는 배열(타일용)
const normPath = raw => { if (!/^file:\/\//i.test(raw)) return raw; let p = raw.replace(/^file:\/\//i, ''); try { p = decodeURIComponent(p); } catch (e) {} return p; };
export function trimUrl(u) {                                                             // 끝의 문장부호와 짝 없는 닫는 괄호는 주소가 아니다
  let t = u.replace(/[.,;:!?*"'`]+$/, '');
  for (;;) { const last = t.slice(-1), open = { ')': '(', ']': '[', '}': '{' }[last]; if (!open) break;
    const n = c => t.split(c).length - 1; if (n(last) > n(open)) t = t.slice(0, -1).replace(/[.,;:!?*"'`]+$/, ''); else break; }
  return t;
}
export function shortUrl(u) {                                                            // 긴 주소는 host + 경로 앞부분만 보이게
  if (u.length <= 44) return u;
  try { const x = new URL(u); const s = x.host + (x.pathname === '/' ? '' : x.pathname) + x.search; return s.length > 40 ? s.slice(0, 38) + '…' : s; } catch (e) { return u.slice(0, 40) + '…'; }
}
function link(url) { const a = el('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.title = url; return a; }
// 링크 글자가 다른 주소나 도메인처럼 보이면 실제 목적지 host 를 글자 뒤에 보인다("example.com (→ other.net)")
const HOSTY = /^(?:https?:\/\/)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?::\d+)?(?:[\/?#]\S*)?$/i;
function spoof(label, url, a) {
  const m = HOSTY.exec(label.trim()); if (!m) return; let host = ''; try { host = new URL(url).hostname; } catch (e) { return; }
  const norm = h => h.toLowerCase().replace(/^www\./, ''); if (norm(m[1]) === norm(host)) return;
  const t = el('small', 'lhost'); t.textContent = ' (→ ' + host + ')'; a.append(t);
}
function mpath(raw, tile = true) {                                                       // 눌러서 미디어를 여는 경로 글자(뷰어는 chat.js 가 붙인다)
  const b = el('span', 'mpath'), path = normPath(raw.trim()); b.dataset.path = path; b.setAttribute('role', 'button'); b.tabIndex = 0; b.title = path;
  if (tile && sink) sink.push(path); return b;
}

// 인라인: `코드`, **굵게**, *기울임*, [글](http 링크), 맨 URL. 나머지(<img onerror> 같은 HTML 포함)는 글자 그대로다
const MAXD = 6;                                                                          // 인용과 목록과 강조가 이만큼 깊어지면 더 풀지 않고 글자 그대로 둔다(한 글자마다 한 겹씩 파고드는 입력 방어)
export function inline(src, parent, depth = 0) {
  if (depth > MAXD) { parent.append(text(src)); return; }
  let buf = '', i = 0;
  const flush = () => { if (buf) { parent.append(text(buf)); buf = ''; } };
  while (i < src.length) {
    const c = src[i];
    if (c === '\\' && i + 1 < src.length && /[\\`*_{}\[\]()#+\-.!|>~]/.test(src[i + 1])) { buf += src[i + 1]; i += 2; continue; }
    if (c === '`') {
      let n = 1; while (src[i + n] === '`') n++;
      const fence = '`'.repeat(n); let end = src.indexOf(fence, i + n);
      while (end > 0 && src[end + n] === '`') end = src.indexOf(fence, end + n + 1); // 더 긴 백틱 줄 안의 같은 길이는 닫는 표시가 아니다
      if (end > 0) { flush(); const body = src.slice(i + n, end).replace(/^ (.*[^ ].*) $/, '$1'), k = PATH_FULL.test(body.trim()) ? mpath(body) : el('code'); if (!k.dataset.path) k.textContent = body; else { k.textContent = body; k.classList.add('mono'); } parent.append(k); i = end + n; continue; }
    }
    if (c === '*' || c === '_') {
      const dbl = src[i + 1] === c, m = dbl ? c + c : c, open = i + m.length;
      const before = i ? src[i - 1] : ' ', okOpen = src[open] && !/\s/.test(src[open]) && (c === '*' || !/[\p{L}\p{N}]/u.test(before));
      if (okOpen) {
        let j = open; let found = -1;
        while ((j = src.indexOf(m, j)) > 0) { const after = src[j + m.length] || ' '; if (!/\s/.test(src[j - 1]) && (c === '*' || !/[\p{L}\p{N}]/u.test(after))) { found = j; break; } j += m.length; }
        if (found > open) { flush(); const e = el(dbl ? 'strong' : 'em'); inline(src.slice(open, found), e, depth + 1); parent.append(e); i = found + m.length; continue; }
      }
    }
    if (c === '[' || (c === '!' && src[i + 1] === '[')) {                                 // [글](주소) 와 ![글](주소). 원격 그림은 링크만(CSP 가 막는다)
      const st = c === '!' ? i + 1 : i, close = src.indexOf('](', st);
      if (close > 0) { const end = src.indexOf(')', close + 2); const raw = end > 0 ? src.slice(close + 2, end).trim().replace(/^<(.*)>$/, '$1') : '', label = src.slice(st + 1, close);
        if (end > 0 && PATH_FULL.test(raw)) { flush(); const b = mpath(raw); if (label.trim()) inline(label, b, depth + 1); else b.textContent = raw; parent.append(b); i = end + 1; continue; }
        const url = raw.split(/\s+/)[0];
        if (end > 0 && SAFE_URL.test(url)) { flush(); const a = link(url); if (label.trim()) { inline(label, a, depth + 1); spoof(label, url, a); } else a.textContent = shortUrl(url); parent.append(a); i = end + 1; continue; } }
    }
    if (c === 'h' || c === '/' || c === 'f') {                                               // 맨 URL 과 맨 경로
      AUTO.lastIndex = i; const m = AUTO.exec(src);
      if (m && m[1]) { const url = trimUrl(m[1]); if (SAFE_URL.test(url)) { flush(); const a = link(url); a.textContent = shortUrl(url); parent.append(a); i += url.length; continue; } }
      else if (m && m[2]) { flush(); const b = mpath(m[2]); b.textContent = m[2]; b.classList.add('mono'); parent.append(b); i += m[2].length; continue; }
    }
    buf += c; i++;
  }
  flush();
}

const indentOf = l => { const m = /^[ \t]*/.exec(l)[0].replace(/\t/g, '    '); return m.length; };
const LI = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(.*)$/;
const FENCE = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*([\w+#.-]*)[ \t]*$/;
const HR = /^[ \t]{0,3}([-*_])([ \t]*\1){2,}[ \t]*$/;
const TSEP = /^[ \t]*\|?[ \t]*:?-{1,}:?[ \t]*(\|[ \t]*:?-{1,}:?[ \t]*)*\|?[ \t]*$/;
const cells = l => { let s = l.trim(); if (s.startsWith('|')) s = s.slice(1); if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1); return s.split(/(?<!\\)\|/).map(x => x.trim().replace(/\\\|/g, '|')); };

// 코드 펜스 안의 미디어 경로는 눌러서 열 수 있게 하되 타일은 만들지 않는다. 나머지는 글자 그대로
// 코드 블록 복사(사용자 2026-12-21 "복사 ui"): 페이지가 http 라 navigator.clipboard 가 없을 수 있어 textarea + execCommand 로 대신한다
export function copyText(t) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t);
  const a = el('textarea'); a.value = t; a.readOnly = true; a.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.append(a); a.select(); a.setSelectionRange(0, t.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
  a.remove(); return ok ? Promise.resolve() : Promise.reject(new Error('copy failed'));
}
function codeBox(pre, src) {
  const w = el('div', 'codew'), b = el('button', 'cpy'); w.dataset.copy = src;
  b.type = 'button'; b.textContent = t('복사'); b.setAttribute('aria-label', t('코드 복사'));
  b.addEventListener('click', (e) => { e.stopPropagation(); copyText(w.dataset.copy).then(() => { b.textContent = t('복사됨'); }, () => { b.textContent = t('실패'); }).finally(() => setTimeout(() => { b.textContent = t('복사'); }, 1400)); });
  w.append(pre, b); return w;
}
function codeWithPaths(src, code) {
  AUTO_G.lastIndex = 0; let last = 0, m;
  while ((m = AUTO_G.exec(src))) { if (!m[2]) continue; if (m.index > last) code.append(text(src.slice(last, m.index))); const b = mpath(m[2], false); b.textContent = m[2]; b.classList.add('mono'); code.append(b); last = AUTO_G.lastIndex; }
  if (last < src.length) code.append(text(src.slice(last)));
}

function blocks(lines, parent, depth = 0) {
  if (depth > MAXD) { const p = el('p'); lines.forEach((t, k) => { if (k) p.append(el('br')); p.append(text(t)); }); parent.append(p); return; }
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    let m;
    if ((m = FENCE.exec(line))) { // 코드 펜스: 여는 줄과 같은 글자, 같거나 더 긴 줄만 닫는다(안에 ``` 가 있어도 된다)
      const ch = m[1][0], len = m[1].length, body = []; i++;
      while (i < lines.length) { const c = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*$/.exec(lines[i]); if (c && c[1][0] === ch && c[1].length >= len) break; body.push(lines[i]); i++; }
      i++; const pre = el('pre'), code = el('code'); codeWithPaths(body.join('\n'), code); if (m[2]) pre.dataset.lang = m[2]; pre.append(code); parent.append(codeBox(pre, body.join('\n'))); continue;
    }
    if ((m = /^[ \t]{0,3}(#{1,6})[ \t]+(.*?)[ \t#]*$/.exec(line))) { const h = el('h' + m[1].length); inline(m[2], h, depth + 1); parent.append(h); i++; continue; }
    if (HR.test(line)) { parent.append(el('hr')); i++; continue; }
    if (/^[ \t]{0,3}>/.test(line)) { const q = []; while (i < lines.length && /^[ \t]{0,3}>/.test(lines[i])) { q.push(lines[i].replace(/^[ \t]{0,3}>[ \t]?/, '')); i++; } const b = el('blockquote'); blocks(q, b, depth + 1); parent.append(b); continue; }
    if (line.includes('|') && i + 1 < lines.length && TSEP.test(lines[i + 1]) && lines[i + 1].includes('-') && (lines[i + 1].includes('|') || cells(line).length > 1)) {
      const head = cells(line), al = cells(lines[i + 1]).map(x => (x.startsWith(':') && x.endsWith(':')) ? 'center' : x.endsWith(':') ? 'right' : ''); i += 2;
      const wrap = el('div', 'tbl'), t = el('table'), th = el('thead'), tb = el('tbody'), hr = el('tr'), cards = el('div', 'rcs');   // cards: 폰에서 표 대신 보이는 행 카드
      head.forEach((h, k) => { const c = el('th'); if (al[k]) c.style.textAlign = al[k]; inline(h, c); hr.append(c); }); th.append(hr);
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) { const r = el('tr'); const row = cells(lines[i]), rc = el('div', 'rc'); head.forEach((h, k) => { const c = el('td'); if (al[k]) c.style.textAlign = al[k]; inline(row[k] || '', c); r.append(c);
        const ln = el('div', 'rl'), kk = el('span', 'k'), vv = el('span', 'v'); inline(h, kk); inline(row[k] || '', vv); ln.append(kk, vv); rc.append(ln); }); tb.append(r); cards.append(rc); i++; }
      t.append(th, tb); wrap.append(t); const outer = el('div', 'tblw' + (head.length > 3 ? ' many' : '')); outer.append(wrap, cards); parent.append(outer); continue;   // 바깥 상자: 오른쪽 끝 가림막과 "옆으로 밀기" 안내가 붙는다
    }
    if ((m = LI.exec(line)) && !HR.test(line)) { i = list(lines, i, parent, depth); continue; }
    const para = []; // 문단: 다음 블록이 시작되기 전까지. 줄바꿈은 글쓴이가 쓴 대로 살린다
    while (i < lines.length && lines[i].trim() && !FENCE.test(lines[i]) && !/^[ \t]{0,3}#{1,6}[ \t]/.test(lines[i]) && !HR.test(lines[i]) && !/^[ \t]{0,3}>/.test(lines[i]) && !(para.length && LI.test(lines[i]))
      && !(lines[i].includes('|') && i + 1 < lines.length && TSEP.test(lines[i + 1]) && lines[i + 1].includes('-'))) { para.push(lines[i].trim()); i++; }
    if (!para.length) { para.push(lines[i].trim()); i++; }
    const p = el('p'); para.forEach((t, k) => { if (k) p.append(el('br')); inline(t, p); }); parent.append(p);
  }
}

function list(lines, i, parent, depth = 0) {
  const first = LI.exec(lines[i]), base = indentOf(lines[i]), ordered = /\d/.test(first[2]), ul = el(ordered ? 'ol' : 'ul');
  if (ordered) { const n = parseInt(first[2], 10); if (n !== 1) ul.start = n; ul.style.counterReset = 'n ' + (n - 1); }   // 번호는 CSS 카운터로 그린다(고정 칸에 오른쪽 맞춤)
  while (i < lines.length) {
    const m = LI.exec(lines[i]); if (!m || indentOf(lines[i]) !== base || (/\d/.test(m[2]) !== ordered)) break;
    const li = el('li'); inline(m[3], li); i++;
    const sub = []; // 이 항목에 딸린 줄: 더 들여 쓴 줄과 그 사이의 빈 줄
    while (i < lines.length) {
      if (!lines[i].trim()) { let j = i; while (j < lines.length && !lines[j].trim()) j++; if (j < lines.length && indentOf(lines[j]) > base) { sub.push(''); i++; continue; } break; }
      if (indentOf(lines[i]) > base) { sub.push(lines[i]); i++; continue; }
      break;
    }
    if (sub.length) { const cut = Math.min(...sub.filter(x => x.trim()).map(indentOf)); blocks(sub.map(x => x.trim() ? x.replace(/\t/g, '    ').slice(cut) : ''), li, depth + 1); }
    ul.append(li);
    if (i < lines.length && !lines[i].trim()) { let j = i; while (j < lines.length && !lines[j].trim()) j++; if (j < lines.length && LI.test(lines[j]) && indentOf(lines[j]) === base) i = j; }
  }
  parent.append(ul); return i;
}

// media: 렌더 중 찾은 로컬 미디어 경로가 쌓일 배열(코드 펜스 안의 경로는 제외)
export function render(src, media) { sink = media || null; const f = document.createDocumentFragment(); try { blocks(String(src).replace(/\r\n?/g, '\n').split('\n'), f); } finally { sink = null; } return f; }
// 사용자 글: 마크다운은 해석하지 않고 URL 과 미디어 경로만 링크로 바꾼다
export function linkify(src, parent, media) {
  sink = media || null; AUTO_G.lastIndex = 0; let last = 0, m;
  try {
    while ((m = AUTO_G.exec(src))) {
      if (m.index > last) parent.append(text(src.slice(last, m.index)));
      if (m[1]) { const url = trimUrl(m[1]); if (SAFE_URL.test(url)) { const a = link(url); a.textContent = shortUrl(url); parent.append(a); AUTO_G.lastIndex = m.index + url.length; } else parent.append(text(m[1])); }
      else { const b = mpath(m[2]); b.textContent = m[2]; b.classList.add('mono'); parent.append(b); }
      last = AUTO_G.lastIndex;
    }
    if (last < src.length) parent.append(text(src.slice(last)));
  } finally { sink = null; }
}

// 브라우저에서 도는 자체 시험: 표, 중첩 목록, 백틱이 든 코드 펜스, <img onerror>, javascript: 링크
export function selfTest() {
  const sample = [
    '# 제목', '', '문단에 **굵게** 와 *기울임* 과 `인라인` 이 있다. [안전](https://example.com/a) 과 [위험](javascript:alert(1)) 링크.', '',
    '| 이름 | 값 |', '|---|--:|', '| a | 1 |', '| b | 2 |', '',
    '- 하나', '  - 중첩 가', '  - 중첩 나', '    1. 더 깊이', '- 둘', '',
    '````js', 'const s = `백틱 ${x}`;', '```', '안쪽 펜스 줄', '````', '',
    '<img src=x onerror="alert(1)"> 그리고 <script>alert(2)</script>', '', '![그림](https://example.com/x.png)',
  ].join('\n');
  const box = el('div'); box.append(render(sample)); const q = s => box.querySelectorAll(s);
  const links = [...q('a')].map(a => a.getAttribute('href'));
  const checks = {
    table: q('table').length === 1 && q('tbody tr').length === 2 && q('th').length === 2,
    nestedList: !!box.querySelector('ul > li > ul > li > ol'),
    codeFenceWithBackticks: q('pre code').length === 1 && q('pre code')[0].textContent.includes('```') && q('pre code')[0].textContent.includes('`백틱'),
    noImgNoScript: q('img').length === 0 && q('script').length === 0 && box.textContent.includes('<img src=x onerror="alert(1)">'),
    noJavascriptLink: !links.some(h => /^javascript:/i.test(h)) && box.textContent.includes('[위험](javascript:alert(1))'),
    httpLinkKept: links.includes('https://example.com/a') && [...q('a')].every(a => a.rel === 'noopener noreferrer' && a.target === '_blank'),
    noEventAttrs: ![...box.querySelectorAll('*')].some(e => [...e.attributes].some(a => /^on/i.test(a.name))),
    copyButton: q('pre').length === q('.codew > button.cpy').length && q('.codew > pre').length === q('pre').length && q('.codew')[0]?.dataset.copy === q('pre code')[0]?.textContent,
  };
  const media = [], b2 = el('div'); b2.append(render('보세요 https://example.com/a/b?c=1입니다. 또 (https://example.com/x). 끝 https://en.wikipedia.org/wiki/A_(b), 사진 /home/you/a b.png `/home/you/my pic.png` ![x](/home/you/c.jpg) file:///home/you/d%20e.mp4\n\n```\n/home/you/in fence.png 와 /home/you/f.png\n```', media));
  const h2 = [...b2.querySelectorAll('a')].map(a => a.getAttribute('href'));
  checks.urlTrim = h2.join('|') === 'https://example.com/a/b?c=1|https://example.com/x|https://en.wikipedia.org/wiki/A_(b)';
  checks.mediaPaths = media.join('|') === '/home/you/my pic.png|/home/you/c.jpg|/home/you/d e.mp4';
  checks.fencePathLinkedNoTile = [...b2.querySelectorAll('pre .mpath')].map(x => x.dataset.path).join('|') === '/home/you/f.png';
  const u = el('div'); linkify('주소 https://example.com/very/long/path/that/goes/on/and/on/forever?x=1 를 보고 /home/you/g.png 도', u, media);
  checks.userLinkify = u.querySelector('a').textContent.endsWith('…') && u.querySelector('a').title.endsWith('x=1') && u.querySelector('.mpath').dataset.path === '/home/you/g.png';
  return { pass: Object.values(checks).every(Boolean), checks };
}
