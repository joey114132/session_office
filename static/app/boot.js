// 감시: 본 프로그램(main.js)이 뜨지 못했거나 멈췄을 때, 서버에 새 빌드가 올라와 있으면 탭을 스스로 새로고침한다.
// 일부러 다른 파일을 하나도 불러오지 않는다: 다른 파일이 깨져도 이 파일은 돈다.
const meta = document.querySelector('meta[name="office-build"]'), mine = meta ? meta.content : '';
setInterval(async () => {
  if (document.hidden || Date.now() - (window.__alive || 0) < 20000) return;   // main.js 가 상태를 받을 때마다 __alive 를 찍는다
  try { const d = await (await fetch('/api/state', { cache: 'no-store' })).json(); if (d.build && d.build !== mine) location.reload(); } catch (e) { /* 서버가 안 닿으면 다음에 다시 */ }
}, 15000);
