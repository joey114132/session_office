// 영어 화면(사용자 2026-12-21 "영어도 가능하게끔 해주자 외국애들을 위해서"): 화면에 그려지는 한국어 문구를 사전과 패턴으로 바꾼다.
// 사용자가 쓴 글(메시지 본문, 터미널 화면, 세션 이름, 추천 답장)은 건드리지 않는다. 언어는 브라우저 언어가 기본이고 + 시트 아래 버튼으로 바꾼다
export const LANG = localStorage.getItem('office.lang') || (/^ko\b/i.test(navigator.language || '') ? 'ko' : 'en');

const EN = new Map(Object.entries({
  '세션 사무실': 'Session Office', '질문': 'Question', '끝남': 'Done', '작업 중': 'Working', '질문 있음': 'Has a question', '쉬는 중': 'Idle', '한도': 'Limit',
  '새 세션 만들기, 닫은 세션 다시 열기': 'New session, reopen a closed one', '남음': 'left', 'Claude 계정': 'Claude account',
  '나를 기다리는 세션': 'Sessions waiting for you', '고르면 멈춘 세션이 이어서 진행합니다': 'Pick one and the stopped sessions carry on', '안내 닫기': 'Dismiss',
  '사무실을 여는 중': 'Opening the office', '돌고 있는 세션이 없습니다.': 'No sessions are running.', '세션 목록': 'Sessions',
  '확대': 'Zoom in', '축소': 'Zoom out', '전체 보기': 'Show all', '전체': 'All', '세션 메뉴': 'Session menu', '이름 바꾸기': 'Rename', '세션 닫기': 'Close session',
  '세션 만들기와 다시 열기': 'New and closed sessions', '닫기': 'Close', '새 세션': 'New session', '이름': 'Name', '비우면 폴더 이름': 'Leave blank to use the folder name',
  '폴더': 'Folder', '폴더 경로 직접 입력': 'Folder path', '종류': 'Type', '만들기': 'Create', '닫은 세션 다시 열기': 'Reopen a closed session',
  '닫은 세션이 없습니다': 'No closed sessions', '이 PC의 모든 세션이 이 계정을 씁니다.': 'Every session on this computer will use this account.',
  '돌고 있는 세션은 다음 요청부터 새 계정을 쓰고, 한도에 걸려 멈춘 세션은 이어서 진행합니다.': 'Running sessions switch from their next request, and sessions stopped at the limit carry on.',
  '취소': 'Cancel', '바꾸기': 'Switch', '눌러서 이름 바꾸기': 'Tap to rename', '세션 이름': 'Session name', '모델과 effort': 'Model and effort',
  '중단': 'Stop', '넘기기': 'Skip', '모델': 'Model', '이 세션이 만든 링크': 'Links from this session', '최신으로': 'Latest',
  '화면에 있는 번호를 보내거나 터미널에서 답해 주세요': 'Send the number shown on screen, or answer in the terminal',
  '누르면 입력창에 들어갑니다. 보내기 버튼으로 전송합니다': 'Tap a suggestion, then press Send', '넣을 파일 종류': 'File type',
  '사진': 'Photo', '영상': 'Video', '파일': 'File', '소리': 'Sound', '사진, 영상, PDF, 파일 넣기': 'Attach a photo, video, PDF or file', '명령어': 'Commands',
  '이 세션에 시킬 말': 'Message this session', '프롬프트': 'Prompt', '보내기': 'Send', '미디어 크게 보기': 'Media viewer', '보기 도구': 'Viewer tools',
  '이전': 'Previous', '다음': 'Next', '확대 비율': 'Zoom level', '맞춤': 'Fit', '돋보기': 'Loupe',
  '접기': 'Collapse', '더 보기': 'Show more', '요약': 'Summary', '옆으로 밀기 →': 'Swipe sideways →', '아직 대화 기록이 없습니다.': 'No conversation yet.',
  '터미널 화면': 'Terminal screen', '확인': 'OK', '알 수 없음': 'unknown', '초안에 넣기': 'Put in draft', '이 세션이 만든 링크와 아티팩트': 'Links and artifacts from this session',
  '아티팩트': 'Artifact', '설정': 'Settings', '세션 설정': 'Session settings', '모델 · effort': 'Model · effort', '지금 값을 화면에서 읽지 못했습니다': 'Could not read the current value from the screen',
  '질문에 답한 뒤에 바꿀 수 있습니다': 'You can change this after answering the question',
  '하던 작업은 그대로 이어지고 다음 응답부터 적용됩니다. 새 세션의 기본값도 같이 바뀝니다': 'Current work carries on; applies from the next reply. Also becomes the default for new sessions',
  '여기서 바꾸면 새로 만드는 세션의 기본값도 같이 바뀝니다': 'Changing it here also changes the default for new sessions',
  '모델 전환 확인 창이 아직 떠 있습니다. 대화에서 답해 주세요': 'The model switch question is still open. Answer it in the chat',
  '질문 창이 떠 있어 바꿀 수 없습니다': 'A question is open, so this cannot change now', '바꾸지 못했습니다': 'Could not change it',
  '선택지가 바뀌었습니다': 'The choices changed', '번호를 보내면 그 선택지를 고릅니다': 'Send a number to choose',
  '◀ 이전': '◀ Previous', '다음 ▶': 'Next ▶', '제출 ▶': 'Submit ▶', '터미널 닫기': 'Hide terminal', '터미널 보기': 'Show terminal', '직접 입력': 'Type your own',
  '기록에 나타나지 않았습니다. 전달됐는지 터미널을 확인해 주세요': 'It did not show up in the log. Check the terminal to see if it arrived',
  '선택 창에 글은 입력했지만 Enter 는 눌리지 않았습니다. 터미널에서 직접 Enter 를 눌러 주세요': 'The text went into the dialog but Enter was not pressed. Press Enter in the terminal',
  '선택지를 골랐습니다': 'Choice sent', '선택 창에 입력해 답했습니다': 'Answered in the dialog',
  '이름을 바꿨습니다': 'Renamed', '원래 이름으로 돌렸습니다': 'Name reset', '이름을 바꾸지 못했습니다': 'Could not rename', '넣은 파일 빼기': 'Remove file',
  '파일을 올리는 중입니다. 끝나면 보내 주세요': 'Uploading files. Send when they finish', '올리는 중…': 'Uploading…',
  '하던 일은 그대로 두고 옆에서 잠깐 묻기': 'Ask a side question without stopping the work', '대화를 요약해 문맥 줄이기': 'Summarise the conversation to free context',
  '문맥이 얼마나 찼는지 보기': 'Show how full the context is', '사용량 보기': 'Show usage', '이번 세션 비용 보기': 'Show this session’s cost', '모델 바꾸기': 'Change model',
  '생각하는 양 바꾸기': 'Change thinking effort', '코드 리뷰': 'Code review', '상태 보기': 'Show status', '메모리 파일 편집': 'Edit memory files',
  'CLAUDE.md 만들기': 'Create CLAUDE.md', '서브에이전트 관리': 'Manage subagents', 'MCP 서버 보기': 'Show MCP servers', '지난 대화 이어 하기': 'Resume a past conversation',
  '앞 지점으로 되돌리기': 'Rewind to an earlier point', '대화 내보내기': 'Export the conversation', '설치 점검': 'Check the install', '도움말': 'Help',
  '대화 지우고 새로 시작': 'Clear and start over', '중단하지 못했습니다': 'Could not stop',
  '포켓봇': 'Pocketbot', '버섯돌이': 'Kinoko', '몽글양': 'Mongle', '꼬미용': 'Komi',
  '로봇': 'Robot', '수어': 'Sign language', '게임': 'Game', '웹': 'Web', '데이터': 'Data', '트레이딩': 'Trading', '문서': 'Docs', '하드웨어': 'Hardware',
  '3D·디자인': '3D·Design', '시스템': 'System',
  '그 사이 일을 시작했습니다. 닫으려면 다시 해 주세요': 'It started working in the meantime. Try again to close it', '닫지 못했습니다': 'Could not close',
  '질문 중인 세션이 없습니다': 'No session is asking', '끝난 세션이 없습니다': 'No session has finished',
  '사용 한도에 걸렸지만 넘어갈 계정이 없습니다. 다른 계정도 한도에 걸린 상태입니다': 'Hit the usage limit, but every other account is at its limit too',
  '계정 고르기': 'Pick an account', '다시 로그인 필요': 'Log in again', '계정 없음': 'No account', '없음': 'none', '바꾸는 중…': 'Switching…', '계정을 바꿨습니다': 'Account switched',
  '직접 입력…': 'Enter a path…', '목록을 불러오지 못했습니다': 'Could not load the list', '폴더를 골라 주세요': 'Pick a folder', '세션': 'Session',
  '새 세션을 만드는 중입니다. 곧 사무실에 나타납니다': 'Creating the session. It will appear in the office shortly',
  '랜덤': 'Random', '캐릭터': 'Character', '화면': 'Display', '언어': 'Language', '테마': 'Theme', '다크': 'Dark', '라이트': 'Light', '다크 모드': 'Dark mode',
  '복사': 'Copy', '코드 복사': 'Copy code', '복사됨': 'Copied', '실패': 'Failed',
  '처음 크기로 돌아가기': 'Back to the original size', '한 단계 확대': 'Zoom in one step', '최대 확대입니다. 누르면 처음 크기로 돌아갑니다': 'Maximum zoom. Tap to reset',
  '빈 파일입니다': 'The file is empty', '디스크 여유가 모자랍니다 (20 GB는 남겨 둡니다)': 'Not enough free disk space (20 GB is kept free)', '올리다가 끊겼습니다': 'The upload was cut off',
  '다운로드, 사진, 바탕화면 폴더의 파일만 붙여 넣을 수 있습니다': 'Only files from Downloads, Pictures or Desktop can be pasted',
  '그 세션의 폴더가 없어졌습니다': 'That session’s folder no longer exists', '보낼 글이 없습니다': 'Nothing to send',
  '질문이 바뀌었습니다. 새 질문을 확인하고 다시 보내 주세요.': 'The question changed. Check the new question and send again.',
  '선택 창이 떠 있습니다. 선택지를 누르거나, 화면에 있는 번호를 보내 주세요.': 'A dialog is open. Tap a choice or send the number shown on screen.',
  '질문 창이 닫혔습니다. 쓰던 답은 보내지 않았습니다. 지시로 보내려면 다시 보내 주세요.': 'The question closed, so your answer was not sent. Send again to send it as a prompt.',
  '터미널에 선택 창이 떠 있어 보내지 않았습니다. 터미널에서 먼저 골라 주세요.': 'A dialog is open in the terminal, so nothing was sent. Pick there first.',
  ' 실행': ' on the server computer',
  '대화 검색': 'Search chats', '세션에서 나눈 말 찾기': 'Search past chats', '찾을 말': 'Words to find', '찾기': 'Search', '열린 세션과 닫은 세션에서 나눈 말을 모두 찾습니다': 'Searches everything said in open and closed sessions',
  '두 글자 이상 적어 주세요': 'Type at least two characters', '찾는 중입니다…': 'Searching…', '그 말이 나온 세션이 없습니다': 'No session has those words', '열려 있음': 'Open', '닫힘': 'Closed', '제목에 있음': 'In the title',
  '검색하려면 서버 컴퓨터에 ripgrep(rg)을 설치해 주세요': 'Install ripgrep (rg) on the server computer to search',
  '찾지 못했습니다. 더 긴 낱말로 다시 찾아 주세요': 'The search did not finish. Try a longer word', '그 세션이 방금 닫혔습니다. 다시 찾아 주세요': 'That session just closed. Search again',
  '닫은 세션을 다시 여는 중입니다': 'Reopening the closed session', '세션이 아직 나타나지 않았습니다. 잠시 뒤 사무실에서 확인해 주세요': 'The session has not appeared yet. Check the office in a moment',
  '리셋권 화면 열기 ↗': 'Open the reset page ↗',
}));

const PAT = [
  [/^보내지 못했습니다: /, 'Could not send: '], [/^링크 (\d+)$/, 'Links $1'], [/^이 세션이 만든 링크와 아티팩트 (\d+)개$/, 'Links and artifacts from this session: $1'],
  [/^모델 (.+?), effort (.+)$/, 'Model $1, effort $2'], [/^모델 (.+)$/, 'Model $1'],
  [/^모델을 (.+) 로 바꾸라고 보냈습니다$/, 'Asked to switch the model to $1'], [/^effort 를 (.+) 로 바꾸라고 보냈습니다$/, 'Asked to switch effort to $1'],
  [/^(\d+)\. 직접 입력 \(체크박스 창에서는 터미널에서만 됩니다\)$/, '$1. Type your own (checkbox dialogs: terminal only)'],
  [/^올리는 중… (\d+)\/(\d+)$/, 'Uploading… $1/$2'], [/(\d+)개를 넣었습니다/g, 'Added $1'], [/(\d+)개는 넣지 못했습니다: /g, '$1 could not be added: '],
  [/일부는 넣지 못했습니다: /g, 'some could not be added: '], [/^넣지 못했습니다: /, 'Could not add: '],
  [/^정말 중단\? /, 'Really stop? '], [/^정말 (.+) 세션을 중단할까요$/, 'Really stop $1?'], [/^“(.+)” 중단 신호를 보냈습니다$/, 'Sent stop to “$1”'],
  [/^“(.+)” 는 이미 멈춰 있습니다$/, '“$1” has already stopped'], [/^중단하지 못했습니다: /, 'Could not stop: '],
  [/· 서브에이전트 (\d+)/g, '· subagents $1'], [/· 쉘 (\d+)/g, '· shells $1'],
  [/^여기 놓아 닫기 \(아직 일하는 중\)$/, 'drop here to close (still working)'], [/^여기 놓아 닫기$/, 'drop here to close'],
  [/^“(.+)” 세션을 닫았습니다$/, 'Closed “$1”'], [/^정말 닫기 \(일하는 중\)$/, 'Really close (working)'], [/^정말 닫기$/, 'Really close'],
  [/^사용 한도에 걸려 (.+) 계정으로 자동 전환했습니다/, 'Hit the usage limit; switched to $1'], [/\. (\d+)개 세션에 이어서 하라고 보냈습니다/, '. Told $1 sessions to carry on'],
  [/^계정 자동 전환에 실패했습니다: /, 'Automatic account switch failed: '], [/^\S+ ?에 닿지 않습니다: /, 'Cannot reach the server: '],
  [/^(\d+)개 세션이 사용 한도에 걸려 멈췄습니다$/, '$1 sessions stopped at the usage limit'], [/^(.+)\(으\)로 바꾸고 이어가기$/, 'Switch to $1 and continue'],
  [/^(\d+)번 나옴$/, '$1 matches'], [/^(\d+\/\d+ \d+:\d+) · 나$/, '$1 · Me'], [/^열지 못했습니다: /, 'Could not open: '],
  [/^12\/25 16:59까지\. 열기만 하고 쓰지는 않습니다\./, 'Until 12/25 16:59 KST. This only opens the page.'], [/ 브라우저가 (\S+) 로그인인지 확인하세요\.$/, ' Check that the browser is logged in as $1.'],
  [/^로그인 (\d+)월 (\d+)일까지$/, 'Login valid until $1/$2'], [/주간 한도 (\d+)% 남음/g, 'Weekly limit $1% left'], [/5시간 한도 (\d+)% 남음/g, '5-hour limit $1% left'],
  [/ \(([^()]+) 초기화\)/g, ' (resets $1)'], [/^Claude 계정: /, 'Claude account: '], [/^(.+) 계정으로 바꿉니다$/, 'Switch to $1'],
  [/^계정을 바꿨습니다\. (\d+)개 세션이 이어서 진행합니다$/, 'Account switched. $1 sessions will carry on'], [/^바꾸지 못했습니다: /, 'Could not switch: '],
  [/(\d+)분 전$/, '$1 min ago'], [/(\d+)시간 전$/, '$1 h ago'], [/(\d+)일 전$/, '$1 d ago'], [/^만들지 못했습니다: /, 'Could not create: '],
  [/^“(.+)” 을 다시 여는 중입니다$/, 'Reopening “$1”'], [/^영상 재생: /, 'Play video: '], [/^크게 보기: /, 'View: '], [/^외 (\d+)개$/, '+$1 more'],
  [/^(\d+) \/ (\d+) 단계$/, 'step $1 / $2'], [/ \(불러오지 못했습니다\)$/, ' (could not load)'], [/ \(재생하지 못했습니다\)$/, ' (could not play)'],
  [/^계정을 추가하려면 .+에서$/, 'To add an account, run'], [/^대화를 불러오지 못했습니다: /, 'Could not load the chat: '], [/^대화를 그리지 못했습니다: /, 'Could not draw the chat: '],
  [/글이 너무 깁니다 \(([\d,]+)자, 최대 ([\d,]+)자\)/, 'Text too long ($1 characters, max $2)'], [/글이 너무 깁니다 \(최대 ([\d,]+)자\)/, 'Text too long (max $1 characters)'],
];
// 카드 설명 끝의 "<분야> <상태>"(예: "로봇 작업 중")
const FIELD = ['로봇', '수어', '게임', '웹', '데이터', '트레이딩', '문서', '영상', '소리', '하드웨어', '3D·디자인', '시스템'], STATE = ['작업 중', '쉬는 중', '끝남', '질문 있음', '한도'];
PAT.push([new RegExp(`(${FIELD.join('|')})? ?(${STATE.join('|')})$`), (_, f, st) => (f ? EN.get(f) + ' ' : '') + EN.get(st).toLowerCase()]);
const HANGUL = /[\uac00-\ud7a3]/;
const LONG = [...EN.keys()].filter(k => k.length >= 8).sort((a, b) => b.length - a.length);   // 서버 문장이 앞말("보내지 못했습니다: ") 뒤에 붙어 와도 바꾼다

export function t(s) {
  if (LANG === 'ko' || !s || !HANGUL.test(s)) return s;
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s); let x = m[2];
  if (EN.has(x)) return m[1] + EN.get(x) + m[3];
  if (EN.has(s)) return EN.get(s);
  for (const [re, rep] of PAT) x = x.replace(re, rep);
  if (HANGUL.test(x)) for (const k of LONG) if (x.includes(k)) x = x.split(k).join(EN.get(k));
  return m[1] + x + m[3];
}

const SKIP = '.body, pre, code, textarea, #s-name, #live-tx, #quick, #linkbox, .sumd, [data-noi18n]';
const ATTRS = ['title', 'placeholder', 'aria-label'];
function fixEl(e) { const p = e.parentElement; if (p && p.closest(SKIP)) return;
  for (const a of ATTRS) { const v = e.getAttribute(a); if (v && HANGUL.test(v)) { const n = t(v); if (n !== v) e.setAttribute(a, n); } } }
function fixText(n) { const p = n.parentElement; if (!p || !HANGUL.test(n.data) || p.closest(SKIP)) return; const v = t(n.data); if (v !== n.data) n.data = v; }
function walk(r) {
  if (r.nodeType === 3) return fixText(r); if (r.nodeType !== 1) return; fixEl(r); if (r.closest(SKIP)) return;   // 건너뛰는 요소도 자기 title, placeholder 는 바꾼다
  const w = document.createTreeWalker(r, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, { acceptNode: n => { if (n.nodeType === 1 && n.matches(SKIP)) { fixEl(n); return NodeFilter.FILTER_REJECT; } return NodeFilter.FILTER_ACCEPT; } });
  for (let n = w.nextNode(); n; n = w.nextNode()) n.nodeType === 3 ? fixText(n) : fixEl(n);
}

if (LANG === 'en') {
  document.documentElement.lang = 'en'; walk(document.documentElement);
  new MutationObserver(ms => { for (const m of ms) { if (m.type === 'characterData') fixText(m.target); else if (m.type === 'attributes') fixEl(m.target); else m.addedNodes.forEach(walk); } })
    .observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}
