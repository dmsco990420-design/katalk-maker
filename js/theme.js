// KakaoTalkTheme.css 읽기·고치기. 원본 글자 배치는 그대로 두고 값만 바꾼다.

export function parseCss(text) {
  // 주석은 같은 길이의 공백으로 지워서 위치가 어긋나지 않게 한다
  const clean = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  const decls = [];
  const blockRe = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = blockRe.exec(clean))) {
    // 선택자 앞에 붙은 군더더기(BOM, 실수로 들어간 글자)는 버린다
    const selector = m[1].replace(/﻿/g, '').trim().split(/\s+/).pop();
    const bodyStart = m.index + m[0].indexOf('{') + 1;
    const declRe = /([-\w]+)(\s*:\s*)([^;}]*)/g;
    let d;
    while ((d = declRe.exec(m[2]))) {
      const raw = d[3].replace(/\s+$/, '');
      const start = bodyStart + d.index + d[1].length + d[2].length;
      let id = `${selector}|${d[1]}`;
      while (decls.some((x) => x.id === id)) id += '+';
      const c = classify(raw);
      // 값이 비었거나 잘못 적힌 색 항목도 고칠 수 있게 색으로 다룬다
      if (c.kind === 'other' && /color$/.test(d[1])) { c.kind = 'color'; c.blank = true; }
      if (c.kind === 'other' && /alpha$/.test(d[1]) && /^\s*[\d.]*\s*$/.test(raw)) c.kind = 'alpha';
      decls.push({ id, selector, prop: d[1], value: raw, start, end: start + raw.length, ...c });
    }
  }
  return decls;
}

export function classify(v) {
  const img = v.match(/^'([^']+)'\s*(.*)$/) || v.match(/^"([^"]+)"\s*(.*)$/);
  if (img) return { kind: /\.(png|jpe?g|gif|webp)$/i.test(img[1]) ? 'image' : 'string', file: img[1], extra: img[2] };
  if (parseColor(v)) return { kind: 'color' };
  return { kind: 'other' };
}

// ---------- 색 ----------
// '#fff', '#FFFFFF', '#FFFFFF80', '626262'(# 빠짐), '##000000'(# 두 번), 'rgba(0, 0, 0, 0)'를 모두 읽는다
export function parseColor(v) {
  v = (v || '').trim();
  let m = v.match(/^#*([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
  if (m && (v.startsWith('#') || m[1].length === 6)) {
    let h = m[1];
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1, fmt: h.length === 8 ? 'hex8' : 'hex', upper: /[A-F]/.test(m[1]) };
  }
  m = v.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (m) return { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4], fmt: 'rgba' };
  return null;
}
const h2 = (n) => Math.round(n).toString(16).padStart(2, '0');
export function formatColor(c) {
  if (c.fmt === 'rgba') return `rgba(${c.r}, ${c.g}, ${c.b}, ${+c.a.toFixed(2)})`;
  let s = `#${h2(c.r)}${h2(c.g)}${h2(c.b)}${c.fmt === 'hex8' ? h2(c.a * 255) : ''}`;
  return c.upper ? s.toUpperCase() : s;
}
export const toCss = (c) => (c ? `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a})` : 'transparent');
export const toPicker = (c) => `#${h2(c.r)}${h2(c.g)}${h2(c.b)}`;

/** edits: Map(id → 새 값 문자열) */
export function writeCss(text, decls, edits) {
  const list = decls.filter((d) => edits.has(d.id)).sort((a, b) => b.start - a.start);
  let out = text;
  for (const d of list) out = out.slice(0, d.start) + edits.get(d.id) + out.slice(d.end);
  return out;
}

export function imageValue(d, file, extra) {
  const q = d.value.trim().startsWith('"') ? '"' : "'";
  return `${q}${file}${q}${extra ? ' ' + extra : ''}`;
}

// ---------- 이름표 ----------
const BLOCK_KO = [
  [/^ManifestStyle/, '테마 정보'],
  [/^MainViewStyle-Primary/, '친구 목록'],
  [/^MainViewStyle/, '보조 화면'],
  [/^HeaderStyle/, '상단 바'],
  [/^TabBarStyle/, '하단 탭'],
  [/^SectionTitleStyle/, '목록 제목'],
  [/^FeatureStyle/, '버튼 글자'],
  [/^ButtonStyle-AddFriend/, '친구 추가 버튼'],
  [/^DefaultProfileStyle/, '기본 프사'],
  [/^BackgroundStyle-ChatRoom/, '채팅방'],
  [/^BackgroundStyle-Passcode/, '잠금화면'],
  [/MessageNotificationBar/, '새 메시지 알림 바'],
  [/DirectShareBar/, '바로 공유 바'],
  [/^BottomBannerStyle/, '하단 배너'],
  [/^BackgroundStyle/, '배경'],
  [/^ChatRoomStyle/, '채팅방'],
  [/^MessageCellStyle-Send/, '내 말풍선'],
  [/^MessageCellStyle-Receive/, '상대 말풍선'],
  [/^MessageCellStyle/, '말풍선'],
  [/^InputBarStyle/, '입력창'],
  [/^LabelStyle-PasscodeTitle/, '잠금화면 제목'],
  [/^PasscodeStyle/, '잠금화면'],
];
const WORD_KO = {
  text: '글자', background: '배경', color: '색', description: '상태메시지', paragraph: '마지막 메시지', unread: '안 읽은 수',
  selected: '눌렀을 때', highlighted: '눌렀을 때', normal: '기본', title: '제목', keypad: '키패드', number: '숫자',
  send: '전송 버튼', button: '그 밖의 버튼', icon: '아이콘', border: '테두리', tab: '탭',
  foreground: '아이콘', name: '이름', message: '메시지',
};
const COLOR_LABEL = {
  'MainViewStyle-Primary|background-color': '친구탭 배경색',
  'MainViewStyle-Primary|-ios-text-color': '이름 글자 색',
  'MainViewStyle-Primary|-ios-highlighted-text-color': '이름 글자 색 (눌렀을 때)',
  'MainViewStyle-Primary|-ios-description-text-color': '상태 메시지 색',
  'MainViewStyle-Primary|-ios-description-highlighted-text-color': '상태 메시지 색 (눌렀을 때)',
  'MainViewStyle-Primary|-ios-paragraph-text-color': '채팅 목록 마지막 메시지 색',
  'MainViewStyle-Primary|-ios-paragraph-highlighted-text-color': '마지막 메시지 색 (눌렀을 때)',
  'MainViewStyle-Primary|-ios-normal-background-color': '목록 칸 배경색',
  'MainViewStyle-Primary|-ios-selected-background-color': '목록 칸 눌렀을 때 색',
  'MainViewStyle-Secondary|background-color': '설정·보조 화면 배경색',
  'HeaderStyle-Main|-ios-text-color': '상단 제목·아이콘 색',
  'HeaderStyle-Main|-ios-tab-text-color': '상단 탭 글자 색 (친구·소식)',
  'HeaderStyle-Main|-ios-tab-highlighted-text-color': '상단 탭 글자 색 (선택)',
  'SectionTitleStyle-Main|-ios-text-color': '목록 제목 색 (친구 n명 등)',
  'SectionTitleStyle-Main|border-color': '목록 구분선 색',
  'FeatureStyle-Primary|-ios-text-color': '버튼 글자 색',
  'TabBarStyle-Main|background-color': '하단탭 바 색',
  'BackgroundStyle-ChatRoom|background-color': '채팅방 배경색',
  'InputBarStyle-Chat|background-color': '입력창 배경색',
  'InputBarStyle-Chat|-ios-send-normal-background-color': '전송 버튼 색',
  'InputBarStyle-Chat|-ios-send-normal-foreground-color': '전송 버튼 아이콘 색',
  'InputBarStyle-Chat|-ios-send-highlighted-background-color': '전송 버튼 색 (눌렀을 때)',
  'InputBarStyle-Chat|-ios-send-highlighted-foreground-color': '전송 버튼 아이콘 색 (눌렀을 때)',
  'InputBarStyle-Chat|-ios-button-normal-foreground-color': '입력창 주변 아이콘 색',
  'InputBarStyle-Chat|-ios-button-highlighted-foreground-color': '입력창 주변 아이콘 색 (눌렀을 때)',
  'MessageCellStyle-Send|-ios-text-color': '내 채팅 글자 색',
  'MessageCellStyle-Send|-ios-selected-text-color': '내 채팅 글자 색 (눌렀을 때)',
  'MessageCellStyle-Send|-ios-unread-text-color': '안 읽은 사람 수 색 (내 말풍선)',
  'MessageCellStyle-Receive|-ios-text-color': '상대 채팅 글자 색',
  'MessageCellStyle-Receive|-ios-selected-text-color': '상대 채팅 글자 색 (눌렀을 때)',
  'MessageCellStyle-Receive|-ios-unread-text-color': '안 읽은 사람 수 색 (상대 말풍선)',
  'BackgroundStyle-Passcode|background-color': '잠금화면 배경색',
  'LabelStyle-PasscodeTitle|-ios-text-color': '잠금화면 제목 색',
  'PasscodeStyle|-ios-keypad-background-color': '키패드 배경색',
  'PasscodeStyle|-ios-keypad-text-normal-color': '키패드 숫자 색',
};
const TAB = { friends: '친구탭', chats: '채팅탭', openchats: '오픈채팅탭', now: '지금탭', find: '친구찾기탭', browse: '채널탭', view: '뷰탭', local: '로컬탭', piccoma: '만화탭', shopping: '쇼핑탭', call: '통화탭', more: '더보기탭' };
const ORD = { first: '첫째', second: '둘째', third: '셋째', fourth: '넷째' };

/** 그림 칸 이름. decls: 이 파일을 쓰는 선언들 */
export function imageLabel(file, decls = []) {
  const props = decls.map((d) => d.prop);
  // 암호 칸: 선언 이름으로 판단(파일 하나를 네 칸이 같이 쓰기도 한다)
  const bullets = props.filter((p) => /bullet/.test(p));
  if (bullets.length) {
    const sel = bullets.some((p) => /selected/.test(p)) ? ' (입력됨)' : '';
    if (bullets.length > 1) return `암호 칸 네 개 모두${sel}`;
    const o = bullets[0].match(/first|second|third|fourth/);
    return `암호 ${o ? ORD[o[0]] : ''} 칸${sel}`;
  }
  const s = file.replace(/(@\dx)?\.\w+$/, '');
  const sel = /Selected$/.test(s) ? ' (선택 시)' : '';
  const b = s.replace(/Selected$/, '');
  let m;
  if (b === 'mainBgImage') return '친구탭 배경';
  if (b === 'maintabBgImage') return '하단탭 바 배경';
  if (b === 'chatroomBgImage') return '채팅방 배경';
  if (b === 'passcodeBgImage') return '잠금화면 배경';
  if (/^profileImg/.test(b)) return '기본 프로필 (프사를 안 정한 친구에게 보이는 그림)';
  if (b === 'commonIcoTheme') return '테마 아이콘';
  if (b === 'findBtnAddFriend') return '친구 추가 버튼';
  if (b === 'passcodeKeypadPressed') return '키패드 눌렀을 때';
  if ((m = b.match(/^maintabIco(\w+)$/))) return `${TAB[m[1].toLowerCase()] || m[1]} 아이콘${sel}`;
  if ((m = b.match(/^chatroomBubble(Send|Receive)0(\d)$/)))
    return `${m[1] === 'Send' ? '내' : '상대'} 말풍선 (${m[2] === '1' ? '기본' : '연달아 보냄'})${sel ? ' · 눌렀을 때' : ''}`;
  return s;
}

export function blockLabel(selector) {
  for (const [re, ko] of BLOCK_KO) if (re.test(selector)) return ko;
  return selector;
}

export function colorLabel(d) {
  if (COLOR_LABEL[d.id]) return COLOR_LABEL[d.id];
  const words = d.prop.replace(/^-ios-/, '').split('-').map((w) => WORD_KO[w] ?? w).filter(Boolean);
  return `${blockLabel(d.selector)} · ${words.join(' ')}`;
}

export function groupOf(selector, file = '') {
  if (/^Manifest/.test(selector)) return 'info';
  if (/NotificationBar|DirectShare|BottomBanner/.test(selector)) return 'etc';
  if (/Passcode/i.test(selector) || /^passcode/.test(file)) return 'lock';
  if (/ChatRoom|MessageCell|InputBar/i.test(selector) || /^chatroom/.test(file)) return 'chat';
  if (/MainView|Header|TabBar|SectionTitle|Feature|AddFriend|DefaultProfile/.test(selector)) return 'friends';
  return 'etc';
}

/** 말풍선의 늘어나는 지점(px 두 개) */
export function stretchOf(extra) {
  const m = (extra || '').match(/(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px/);
  return m ? { x: +m[1], y: +m[2] } : null;
}

/** '9.5px 10px 9.5px 14px' → [위, 왼쪽, 아래, 오른쪽] */
export function insetsOf(v) {
  const n = (v || '').match(/-?\d+(?:\.\d+)?/g);
  return n && n.length === 4 ? n.map(Number) : null;
}

export function manifestValue(decls, prop) {
  const d = decls.find((x) => /^ManifestStyle/.test(x.selector) && x.prop === prop);
  return d ? d.value.replace(/^['"]|['"]$/g, '') : '';
}

/** 색 항목과 짝인 투명도 항목(예: -ios-normal-background-color ↔ -ios-normal-background-alpha) */
export function alphaPartner(decls, d) {
  const prop = d.prop.replace(/color$/, 'alpha');
  return decls.find((x) => x.selector === d.selector && x.prop === prop && x.kind === 'alpha') || null;
}
