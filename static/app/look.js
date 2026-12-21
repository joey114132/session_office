// 세션마다 고정된 외모와 성격: pane id 의 해시만으로 정해지는 순수 함수(같은 id 는 언제나 같은 사람)
export const HAIRS = ['Hair_A', 'Hair_B', 'Hair_C', 'Hair_D', 'Hair_E', 'Hair_F', 'Hair_G', 'Hair_H']; // Hair_H 는 대머리(빈 노드)
export const EXTRAS = ['Glasses_Round', 'Glasses_Square', 'Beard', 'Mustache', 'Freckles', 'Blush', 'Hoodie_Hood', 'Tie', 'Apron', 'Scarf', 'Backpack', 'Hat_Bucket', 'Cap_Back', 'Bandana', 'Bow', 'Cat_Ears'];
const HATS = ['Hat_Bucket', 'Cap_Back'];                     // 모자 넷(Hat_Codex, Hat_Agy 포함) 중 하나만. 머리는 A, C, 대머리만 어울린다
const HEAD_ITEMS = [...HATS, 'Bandana', 'Bow', 'Cat_Ears'];
const HAT_HAIR = ['Hair_A', 'Hair_C', 'Hair_H'];
// 새싹이(사용자 2026-12-07): 피부색 대신 몸 전체의 파스텔 색. 머리카락은 없고 머리 위 새싹, 볼터치는 늘 켠다
const SKIN = ['#8fe6c1', '#ffe680', '#ffbe9f', '#d2bcff', '#9fd4ff', '#ffb3cc', '#bdf08c', '#ffc2ec'];   // 툰 명암이 한 단계 어둡게 깎으니 원색에 가깝게 고른다(Codex 12-07: 회색빛)
// 종족(사용자 2026-12-07 "다른 캐릭터들도 창조해야지"): 몸은 같고 머리 장식, 얼굴, 꼬리 노드만 다르다. top 은 모자를 쓰면 끄는 머리 위 장식
// 사용자 2026-12-07 "this the chars I want to swap": 올린 피규어(uploads/charfolder)를 통째 메시 Char_<id> 로 쓴다(blender/build_chars.py).
// r: 몸 반지름(모델 단위, 위에서 본 머리 반폭). office.js 충돌이 쓴다. neck: 목 높이(모델 단위). office.js charRig 가 이 값으로 피규어 체형의 관절을 잡는다
// 얼굴은 텍스처에 구워져 있어 표정 메시, 머리카락, 장식, 분야 도구는 모두 끈다. 옛 다섯 종족은 blender/backup/look-before-chars-20261207.js
export const SPECIES = {
  pocketbot: { label: '포켓봇', show: ['Char_pocketbot'], top: [], r: 0.58, neck: 0.224, stick: '#56b3a5' },
  kinoko: { label: '버섯돌이', show: ['Char_kinoko'], top: [], r: 0.62, neck: 0.224, stick: '#b79be0' },
  mongle: { label: '몽글양', show: ['Char_mongle'], top: [], r: 0.56, neck: 0.224, stick: '#c9a27e' },
  komi: { label: '꼬미용', show: ['Char_komi'], top: [], r: 0.5, neck: 0.224, stick: '#f08f72' },
};
export const OLD_PARTS = ['Body', 'Ink_Body', 'Beak', 'Nose', 'Horns_Curl', 'Wool', 'Snout', 'Ridge', 'Tail_Dragon', 'Horns', 'Tail_Fox', 'Ears_Fox', 'Mushroom', 'Sprout', 'Toy_Sword', 'Toy_Mallet', 'Toy_Club', 'Toy_Staff'];   // 옛 몸과 종족 장식: 파일에는 남아 있고 늘 끈다
export const WEAPONS = ['Toy_Sword'];   // 올린 무기(char4.3mf) 하나. 옛 나무 무기 넷은 파일에 남아 있고 안 쓴다   // 오른손 장난감 무기(사용자 2026-12-07)
export const FACE_STYLES = ['', '_B', '_C', '_D'];                              // 얼굴 생김새(눈 간격, 크기, 입 크기). build_worker.py 의 FACE_STYLES 와 같은 접미사
const EYE_COLORS = ['#1b1f33', '#3a2418', '#16402a', '#3b1f4a', '#123a52', '#4a1f24'];
export const SPECIES_PARTS = [...new Set(Object.values(SPECIES).flatMap(x => [...x.show, ...x.top]))];
const PICKABLE = EXTRAS.filter(e => !['Beard', 'Mustache', 'Freckles', 'Blush', 'Hat_Bucket', 'Cap_Back', 'Bandana', 'Bow', 'Cat_Ears'].includes(e));   // 머리 위는 새싹 자리
const HAIR_COLORS = ['#4a5ea8', '#6b4a34', '#7a4a2b', '#d7b55a', '#8a3f26', '#a7a7ad', '#e58fb4', '#5fc3b8']; // 앞 여섯은 흔하고 분홍과 청록은 드물다
const PANTS = ['#3f4a6b', '#4a5a48', '#5e4b45', '#454552', '#6b5d4a'];
const ACCENT = ['#e4572e', '#f3a712', '#29335c', '#669bbc', '#2a9d8f', '#e76f9a', '#8d99ae', '#6a994e'];
const SPOTS = ['coffee', 'sofa', 'shelf', 'cooler', 'bean', 'board'];
const HABITS = ['napper', 'coffee', 'chatty', 'stargazer'];

// 분야: 서버가 세션마다 field 를 준다. kit = worker.glb 의 Kit_<kit>_*, top = office.glb 의 Top_<top>, color = Kit 재질 색, coat = Coat 재질 색(없으면 모델 그대로)
export const FIELDS = {
  robotics: { label: '로봇', kit: 'Robotics', top: 'Robotics', color: '#f08a3c', coat: '#aebfd0' },
  sign: { label: '수어', kit: 'Sign', top: 'Sign', color: '#f6e05a' },
  game: { label: '게임', kit: 'Game', top: 'Game', color: '#8f6bd8' },
  web: { label: '웹', kit: 'Web', top: 'Web', color: '#4a90e2', add: ['Hat_Agy'] },
  data: { label: '데이터', kit: 'Data', top: 'Data', color: '#2bb3a3', coat: '#f4f4f6' },
  trading: { label: '트레이딩', kit: 'Trading', top: 'Trading', color: '#2b3f7a', coat: '#3a3a42', add: ['Tie'] },
  writing: { label: '문서', kit: 'Writing', top: 'Writing', color: '#8a5a3a' },
  video: { label: '영상', kit: 'Video', top: 'Video', color: '#e04a4a' },
  audio: { label: '소리', kit: 'Audio', top: 'Audio', color: '#e879a8' },
  hardware: { label: '하드웨어', kit: 'Hardware', top: 'Hardware', color: '#ffb300' },
  art3d: { label: '3D·디자인', kit: 'Art', top: 'Art', color: '#e0607e', add: ['Apron'] },
  ops: { label: '시스템', kit: 'Ops', top: 'Ops', color: '#7d9a8c' },
};
// 모자 모양 머리 도구(머리가 B 나 E 면 A, C, D, F 중에서 다시 고른다)
export const HAT_KITS = ['Kit_Video_Cap', 'Kit_Hardware_Hardhat', 'Kit_Art_Beret', 'Kit_Ops_Cap', 'Kit_Robotics_Goggles'];
// 앉아 있을 때 책상을 뚫는 손 도구: Sit_Type 에서는 웹 노트북만, Sit_Sleep 에서는 이 목록 전부를 끈다. 장갑은 항상 둔다
export const SEAT_HIDE = { type: ['Kit_Web_Laptop'], sleep: ['Kit_Web_Laptop', 'Kit_Data_Tablet', 'Kit_Trading_Phone', 'Kit_Video_Clapper', 'Kit_Writing_Book', 'Kit_Hardware_Caliper', 'Kit_Art_Stylus', 'Kit_Ops_Drive'] };
export const fieldLabel = f => (FIELDS[f] ? FIELDS[f].label : '');

const fnv = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const mulberry = seed => () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

// 짝짓기 규칙(모델러 최종): e 를 chosen 에 더해도 되는가
export function allowed(e, chosen, hair, forced) {
  const has = x => chosen.includes(x), anyHat = chosen.some(x => HATS.includes(x));
  if (HATS.includes(e) && (forced || anyHat || has('Bandana') || has('Cat_Ears') || has('Bow') || !HAT_HAIR.includes(hair))) return false; // 모자는 머리 A, C, 대머리만
  if (e === 'Bandana' && (forced || anyHat || has('Bandana') || has('Cat_Ears') || has('Bow') || hair === 'Hair_E' || hair === 'Hair_D')) return false;
  if ((e === 'Cat_Ears' || e === 'Bow') && (forced || anyHat || has('Bandana'))) return false;
  if (e === 'Cat_Ears' && hair === 'Hair_E') return false;
  if (e.startsWith('Glasses') && chosen.some(x => x.startsWith('Glasses'))) return false;
  if ((e === 'Beard' && has('Scarf')) || (e === 'Scarf' && has('Beard'))) return false;
  if ((e === 'Tie' && has('Scarf')) || (e === 'Scarf' && has('Tie'))) return false;
  if ((e === 'Backpack' && has('Scarf')) || (e === 'Scarf' && has('Backpack'))) return false;
  return true;
}

export function lookFor(id, kind = '', chosen = '') {
  const r = mulberry(fnv(id)), pick = a => a[Math.floor(r() * a.length)];
  const forced = kind === 'codex' ? 'Hat_Codex' : kind === 'agy' ? 'Hat_Agy' : null;
  const hair = 'Hair_H';
  const u = r(), want = u < 0.25 ? 0 : u < 0.7 ? 1 : 2, extras = ['Blush'];
  for (let tries = 0; tries < 14 && extras.length < want + 1; tries++) {
    const e = pick(PICKABLE); if (extras.includes(e) || !allowed(e, extras, hair, forced)) continue;
    if (e === 'Hat_Bucket' && r() < 0.5) continue;               // 든 팔이 챙을 뚫으니 덜 준다
    if (forced && HEAD_ITEMS.includes(e)) continue;              // 모자 세션은 다른 머리 장식 없음
    extras.push(e);
  }
  const hc = r(), hairColor = hc < 0.04 ? HAIR_COLORS[6] : hc < 0.08 ? HAIR_COLORS[7] : HAIR_COLORS[Math.floor((hc - 0.08) / 0.92 * 6)];
  const shirtHue = Math.round(r() * 360), skin = pick(SKIN), pants = pick(PANTS);
  const colors = {}; for (const k of ['Tie', 'Scarf', 'Bow', 'Bandana', 'Cap_Back', 'Hat_Bucket', 'Backpack', 'Apron']) colors[k] = pick(ACCENT);
  const sh = fnv('species:' + id), g = (sh >>> 4) % 8, species = SPECIES[chosen] ? chosen : Object.keys(SPECIES)[sh % 4];   // 따로 해시한다. 2026-12-17 새 종은 일부만 가져가서 나머지 세션의 캐릭터는 그대로다
  const h2 = fnv('face:' + id), faceStyle = FACE_STYLES[h2 % 4], eyeColor = EYE_COLORS[(h2 >>> 3) % EYE_COLORS.length], weapon = WEAPONS[(h2 >>> 7) % WEAPONS.length];
  const headItem = extras.some(e => HEAD_ITEMS.includes(e));
  return {
    hair, hairColor, skin, pants, shirtHue, extras, colors, forcedHat: forced, species, faceStyle, eyeColor, weapon,
    phones: kind === 'claude' && !headItem && hair !== 'Hair_E' && hair !== 'Hair_C', // 일하는 Claude 가 쓰는 헤드폰
    height: +(0.9 + r() * 0.2).toFixed(3), headScale: +(0.9 + r() * 0.25).toFixed(3),
    speed: +(0.8 + r() * 0.45).toFixed(3), wander: +(0.5 + r() * 1.5).toFixed(3), tempo: +(0.9 + r() * 0.2).toFixed(3), phase: +r().toFixed(3),
    favorite: pick(SPOTS), habit: pick(HABITS),
  };
}

// 분야 도구가 정한 최종 겉모습: 머리, 보일 일반 장식, 켤 Kit_ 접두사와 끌 노드. 순수 함수라 시험할 수 있다.
// codex 와 agy 의 모자는 정체성이라 분야 도구가 대신하지 못한다: 모자 모양 머리 도구는 빼고, 머리 어디에나 되는 도구만 쓴다.
const HEAD_KIT = { Art: 'Kit_Art_Beret', Audio: 'Kit_Audio_Phones', Data: 'Kit_Data_Pen', Game: 'Kit_Game_Headset', Hardware: 'Kit_Hardware_Hardhat', Ops: 'Kit_Ops_Cap', Robotics: 'Kit_Robotics_Goggles', Video: 'Kit_Video_Cap', Writing: 'Kit_Writing_Pencil' };
export function dressFor(look, field) {
  const F = FIELDS[field]; let hair = look.hair, extras = [...look.extras], phones = look.phones, forced = look.forcedHat; const skip = [];
  if (!F) return { hair, extras, phones, forced, kit: '', skip };
  const pickA = pool => pool[Math.floor(look.phase * 997) % pool.length], identity = !!look.forcedHat;
  const headKit = HEAD_KIT[F.kit], hatKit = HAT_KITS.includes(headKit);
  if (headKit && hatKit) skip.push(headKit);                                // 모자 모양 도구는 끈다: 새싹이의 머리 위는 새싹 자리(codex, agy 모자는 정체성이라 둔다)
  else if (headKit) { extras = extras.filter(e => !HEAD_ITEMS.includes(e)); phones = false;
    if (hatKit && (hair === 'Hair_B' || hair === 'Hair_E')) hair = pickA(['Hair_A', 'Hair_C', 'Hair_D', 'Hair_F']); }
  if (F.kit !== 'Audio') extras = extras.filter(e => !['Hoodie_Hood', 'Apron', 'Scarf', 'Tie'].includes(e)); // 몸통 도구가 있는 분야: 임의 몸통 장식은 뺀다. Tie, Apron 은 아래 add 로 다시 넣는다
  for (const a of F.add || []) {
    if (a === 'Hat_Agy') { if (identity) continue; extras = extras.filter(e => !HEAD_ITEMS.includes(e)); phones = false; forced = 'Hat_Agy';
      if (!['Hair_A', 'Hair_C', 'Hair_D', 'Hair_H'].includes(hair)) hair = pickA(['Hair_A', 'Hair_C', 'Hair_D']); }
    else if (!extras.includes(a)) extras.push(a);
  }
  return { hair, extras, phones, forced, kit: `Kit_${F.kit}_`, skip };
}

// 화면에서 겉보기로 구별되는 값만 모은 서명(자체 시험에서 서로 다른 사람인지 센다)
export const lookSig = l => JSON.stringify([l.species, l.faceStyle, l.eyeColor, l.skin, l.pants, Math.round(l.shirtHue / 20), l.extras, l.height]);

// 규칙을 allowed() 와 따로 다시 적은 검사기
function valid(l) {
  const ex = l.extras, hats = ex.filter(e => ['Hat_Bucket', 'Cap_Back'].includes(e)).length + (l.forcedHat ? 1 : 0) + (ex.includes('Bandana') ? 1 : 0);
  if (hats > 1 || ex.filter(e => e !== 'Blush').length > 3) return false;   // 볼터치는 새싹이에게 늘 켜져 있어 개수에서 뺀다
  if ((ex.some(e => ['Hat_Bucket', 'Cap_Back'].includes(e)) || l.forcedHat) && !(l.forcedHat ? ['Hair_A', 'Hair_C', 'Hair_D', 'Hair_H'] : HAT_HAIR).includes(l.hair)) return false;
  if (ex.includes('Bandana') && ['Hair_E', 'Hair_D'].includes(l.hair)) return false;
  if ((ex.includes('Cat_Ears') || ex.includes('Bow')) && hats > 0) return false;
  if (l.phones && (['Hair_C', 'Hair_E'].includes(l.hair) || hats > 0 || ex.includes('Cat_Ears') || ex.includes('Bow'))) return false;
  if (ex.includes('Scarf') && (ex.includes('Tie') || ex.includes('Beard') || ex.includes('Backpack'))) return false;
  if (ex.filter(e => e.startsWith('Glasses')).length > 1) return false;
  return true;
}

export function selfTest() {
  const ids = Array.from({ length: 24 }, (_, i) => 'w' + (i + 1) + '-1');
  const looks = ids.map(i => lookFor(i, 'claude'));
  const distinctFull = new Set(looks.map(l => JSON.stringify(l))).size, distinctVisible = new Set(looks.map(lookSig)).size;
  const same = JSON.stringify(lookFor('w7-1', 'claude')) === JSON.stringify(lookFor('w7-1', 'claude'));
  let violations = 0, kitViolations = 0, n = 0;
  for (let i = 0; i < 3000; i++) for (const kind of ['claude', 'codex', 'agy', 'x']) {
    const l = lookFor('pane' + i, kind); n++; if (!valid(l)) violations++;
    for (const f of Object.keys(FIELDS)) { const d = dressFor(l, f), x = { ...l, hair: d.hair, extras: d.extras, phones: d.phones, forcedHat: d.forced };
      if (!valid(x) || (f === 'web' && !l.forcedHat && d.forced !== 'Hat_Agy')) kitViolations++;
      if (['video', 'hardware', 'art3d', 'ops', 'robotics'].includes(f) && !l.forcedHat && ['Hair_B', 'Hair_E'].includes(d.hair)) kitViolations++;
      if (l.forcedHat && d.forced !== l.forcedHat) kitViolations++; }
  }
  return { distinctFull, distinctVisible, same, checked: n, violations, kitViolations, pass: distinctVisible >= 20 && same && violations === 0 && kitViolations === 0 };
}
