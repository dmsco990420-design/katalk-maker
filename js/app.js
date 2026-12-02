import { readZip, entryData, makeEntry, writeZip } from './zip.js?v=202612021900';
import {
  parseCss, writeCss, imageValue, imageLabel, colorLabel, groupOf, stretchOf, insetsOf, manifestValue,
  parseColor, formatColor, toCss, toPicker, alphaPartner,
} from './theme.js?v=202612021900';
import { renderSource, canvasToPng, pngSize, isPng } from './imaging.js?v=202612021900';
import { bakeApk } from './apk.js?v=202612021900';

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const stemOf = (f) => f.split('/').pop().replace(/(@\dx)?\.\w+$/, '');

let S = null; // 편집 중인 테마
let backArmed = 0;
let tab = 'friends';

function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.h);
  toast.h = setTimeout(() => t.classList.remove('show'), ms);
}

// ---------------- 1단계: 모양 ----------------
const TV = (new URL(import.meta.url)).searchParams.get('v') || '1';
let templates = [];
let fams = [];
let pickedFam = -1;
async function loadTemplates() {
  const grid = $('#templateGrid');
  try {
    const res = await fetch('templates/index.json', { cache: 'no-cache' });
    templates = (await res.json()).templates || [];
  } catch {
    grid.innerHTML = '<p class="muted">모양 목록을 불러오지 못했어요.</p>';
    return;
  }
  if (!templates.length) { grid.innerHTML = '<p class="muted">아직 올라온 모양이 없어요.</p>'; return; }
  // 색만 다른 템플릿(아이메세지 핑크/블루/그린 등)은 하나로 묶는다. 색은 3단계에서 고른다
  fams = [];
  templates.forEach((t, i) => {
    const key = t.family || t.id;
    let f = fams.find((x) => x.key === key);
    if (!f) fams.push((f = { key, name: t.family || t.name, items: [] }));
    f.items.push(i);
  });
  grid.innerHTML = fams.map((f, fi) => {
    const t = templates[f.items[0]];
    return `<button class="tpl" data-f="${fi}">
      <div class="thumb" style="background-image:url('${esc(t.thumb || '')}?v=${TV}')"></div>
      <div class="name">${esc(f.name)}</div>
      <div class="os">${f.items.length > 1 ? `${f.items.length}가지 색 · ` : ''}${t.android ? '아이폰·갤럭시' : '아이폰'}</div>
    </button>`;
  }).join('');
  grid.onclick = (e) => {
    const b = e.target.closest('.tpl');
    if (!b) return;
    pickedFam = +b.dataset.f;
    grid.querySelectorAll('.tpl').forEach((x) => x.classList.toggle('on', x === b));
    $('#wzNext1').disabled = false;
  };
  grid.ondblclick = (e) => { if (e.target.closest('.tpl')) $('#wzNext1').click(); };
}

async function fetchTemplate(t) {
  if (!t.files) return new Uint8Array(await (await fetch(t.ios)).arrayBuffer());
  // 템플릿이 풀린 채로 올라가 있는 경우: 파일을 하나씩 받아 모은다
  const m = new Map();
  await Promise.all(t.files.map(async (n) => { m.set(n, new Uint8Array(await (await fetch(t.dir + n + `?v=${TV}`)).arrayBuffer())); }));
  return m;
}
async function openTemplate(i) {
  const t = templates[i];
  toast('모양을 여는 중…');
  await openTheme(await fetchTemplate(t), { name: t.family || t.name, id: t.id, androidUrl: t.android || null, scale: t.scale || 3, guides: t.guides || {} }, 'wizard');
}

$('#wzNext1').onclick = async () => {
  if (pickedFam < 0) return;
  const i = fams[pickedFam].items[0];
  try {
    await loadLib();
    if (!S || S.tpl.id !== templates[i].id) { await openTemplate(i); resetWizard(); }
    goWiz(2);
  } catch (err) { console.error(err); toast('모양을 열지 못했어요: ' + err.message, 4000); }
};

let ownApk = null;
$('#ownApk').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  ownApk = new Uint8Array(await f.arrayBuffer());
  $('#ownApkName').textContent = `갤럭시 파일: ${f.name}`;
};
$('#ownIos').onchange = async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  try {
    await openTheme(new Uint8Array(await f.arrayBuffer()), { name: f.name.replace(/(\.\w+)+$/, ''), id: 'own', androidBytes: ownApk, scale: 3 });
  } catch (err) { console.error(err); toast('파일을 열지 못했어요: ' + err.message, 4000); }
  e.target.value = '';
};

// ---------------- 테마 열기 ----------------
async function openTheme(bytes, tpl, mode = 'editor') {
  let files = new Map();
  if (bytes instanceof Map) files = bytes;
  else for (const e of readZip(bytes)) if (!e.name.endsWith('/') && !/(^|\/)(__MACOSX|\.DS_Store)/.test(e.name)) files.set(e.name, await entryData(e));
  const cssPath = [...files.keys()].find((n) => /(^|\/)KakaoTalkTheme\.css$/i.test(n)) || [...files.keys()].find((n) => n.endsWith('.css'));
  if (!cssPath) throw new Error('KakaoTalkTheme.css가 없어요.');
  const css = new TextDecoder().decode(files.get(cssPath));
  const urls = new Map();
  for (const [n, d] of files) if (/\.(png|jpe?g|gif)$/i.test(n)) urls.set(n, URL.createObjectURL(new Blob([d], { type: isPng(d) ? 'image/png' : 'image/jpeg' })));
  S = { tpl, files, cssPath, css, decls: parseCss(css), edits: new Map(), replaced: new Map(), urls, sources: new Map(), guides: tpl.guides || {}, compose: new Map() };
  S.slots = buildSlots();
  $('#toast').classList.remove('show');
  if (mode === 'wizard') return;
  showEditor();
}
$('#wzAreas').onclick = (e) => {
  const b = e.target.closest('button'); if (!b) return;
  document.querySelectorAll('#wzAreas button').forEach((x) => x.classList.toggle('on', x === b));
  tab = b.dataset.g; renderPanel();
  // 잠금화면·하단바를 고치면 오른쪽 미리보기도 그 화면으로
  wzView = tab === 'lock' ? 'lock' : tab === 'friends' ? 'home' : 'chat'; renderPreview();
};
function showEditor() {
  document.querySelector('#editor .panel').appendChild($('#panelBody'));
  $('#wiz').hidden = true;
  $('#wzSteps').hidden = true;
  $('#editor').hidden = false;
  $('#backBtn').hidden = false;
  $('#finishBtn').hidden = false;
  tab = 'friends';
  document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.g === tab));
  renderPanel();
  renderPreview();
  window.scrollTo(0, 0);
}

$('#backBtn').onclick = () => {
  // 4단계에서 '자세히 고치기'로 들어온 경우: 바꾼 내용 그대로 4단계로 돌아간다
  if (S && S.fromWizard) {
    $('#editor').hidden = true; $('#backBtn').hidden = true; $('#finishBtn').hidden = true;
    $('#wiz').hidden = false; $('#wzSteps').hidden = false;
    goWiz(4);
    return;
  }
  // 바꾼 내용이 있으면 한 번 더 눌러야 나간다 (confirm 창은 쓸 수 없는 곳이 있어서)
  if (S && (S.edits.size || S.replaced.size) && !(backArmed > Date.now())) {
    backArmed = Date.now() + 3000;
    toast('바꾼 내용이 사라져요. 처음 화면으로 가려면 한 번 더 눌러 주세요.', 3000);
    return;
  }
  backArmed = 0;
  S = null;
  $('#wiz').hidden = false; $('#wzSteps').hidden = false;
  goWiz(1);
  $('#editor').hidden = true;
  $('#backBtn').hidden = true;
  $('#finishBtn').hidden = true;
};
window.addEventListener('beforeunload', (e) => { if (S && (S.edits.size || S.replaced.size)) { e.preventDefault(); e.returnValue = ''; } });

// 그림 파일 찾기: 'a.png' → Images/a.png, Images/a@3x.png 등
function findPath(file) {
  const base = file.split('/').pop();
  const stem = base.replace(/(@\dx)?\.\w+$/, '');
  const ext = base.slice(base.lastIndexOf('.'));
  const cands = [base, `${stem}@3x${ext}`, `${stem}${ext}`, `${stem}@2x${ext}`];
  for (const c of cands) for (const p of S.files.keys()) if (p.split('/').pop() === c) return p;
  return null;
}
const pathUrl = (p) => (p ? S.replaced.get(p)?.url || S.urls.get(p) : null);
const imgUrl = (file) => pathUrl(file && findPath(file));
const val = (d) => (S.edits.has(d.id) ? S.edits.get(d.id) : d.value);
const getDecl = (sel, prop) => S.decls.find((d) => d.selector === sel && d.prop === prop);
/** 여러 후보 [선택자, 속성] 중 처음 있는 색 */
function color(cands, fb) {
  for (const [sel, prop] of cands) {
    const d = getDecl(sel, prop);
    const c = d && parseColor(val(d));
    if (c) return toCss(c);
  }
  return fb;
}
const declImg = (sel, prop) => { const d = getDecl(sel, prop); return d && d.kind === 'image' ? imgUrl(d.file) : null; };

// 그림 칸 목록: 파일 하나 = 칸 하나. CSS에 없지만 들어 있는 그림(테마 아이콘)도 칸으로
function buildSlots() {
  const byPath = new Map();
  for (const d of S.decls.filter((x) => x.kind === 'image')) {
    const p = findPath(d.file);
    if (!p) continue; // 파일이 없는 자리는 보여주지 않는다
    if (!byPath.has(p)) byPath.set(p, { path: p, file: d.file, decls: [] });
    byPath.get(p).decls.push(d);
  }
  for (const p of S.files.keys()) {
    if (byPath.has(p) || !/\.png$/i.test(p) || p === S.cssPath) continue;
    if (stemOf(p) === 'commonIcoTheme') byPath.set(p, { path: p, file: p.split('/').pop(), decls: [], virtual: true });
  }
  const slots = [...byPath.values()];
  for (const s of slots) {
    s.group = s.virtual ? 'etc' : groupOf(s.decls[0].selector, stemOf(s.file));
    s.label = imageLabel(s.file, s.decls);
    s.stem = stemOf(s.file);
    s.bubble = BUBBLE_RE.test(s.stem.replace(/Selected$/, ''));
  }
  // 말풍선 '눌렀을 때' 그림은 기본 그림과 같이 만들어지므로 따로 보여주지 않는다
  return slots.filter((s) => !(s.bubble && /Selected$/.test(s.stem)));
}

// ---------------- 오른쪽 패널 ----------------
document.querySelector('#tabs').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  tab = b.dataset.g;
  document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
  renderPanel();
};

// 말풍선 칸에 딸린 '글자 여백' 선언
function insetDeclFor(slot) {
  const d = slot.decls.find((x) => /^MessageCellStyle/.test(x.selector));
  if (!d) return null;
  const group = /group/.test(d.prop);
  return getDecl(d.selector, group ? '-ios-group-title-edgeinsets' : '-ios-title-edgeinsets');
}

function renderPanel() {
  const body = $('#panelBody');
  // 4단계 만들기 안에서는 말풍선은 ②단계에서 고르므로 빼고 보여 준다
  const inWiz = $('#wzPanelHost').contains($('#panelBody'));
  const imgs = S.slots.filter((s) => s.group === tab && !(inWiz && s.bubble));
  const colors = S.decls.filter((d) => d.kind === 'color' && groupOf(d.selector) === tab);
  let html = '';
  if (imgs.length) {
    html += '<p class="group-title">이미지</p>';
    html += imgs.map((s) => {
      const size = isPng(S.files.get(s.path)) ? pngSize(S.files.get(s.path)) : null;
      const edited = S.replaced.has(s.path);
      return `<div class="slot" data-slot="${S.slots.indexOf(s)}">
        <div class="th"><img src="${pathUrl(s.path)}" alt=""></div>
        <div class="info">
          <div class="t">${esc(s.label)}</div>
          <div class="s">${edited ? '<span class="edited">바꿈</span> · ' : ''}${size ? `${size.w}×${size.h}` : ''}</div>
        </div>
        <div class="acts">
          ${s.bubble ? '<button class="btn-s" data-act="compose">말풍선 만들기</button>' : '<button class="btn-s" data-act="pick">사진 바꾸기</button>'}
          ${edited ? '<button class="btn-s" data-act="undo" title="원래대로">↺</button>' : ''}
        </div>
      </div>`;
    }).join('');
  }
  if (colors.length) {
    html += '<p class="group-title">색 <span class="muted small">· 네모를 누르면 색표가 열려요</span></p>';
    html += colors.map((d) => colorRow(d)).join('');
  }
  body.innerHTML = html || '<p class="empty">이 템플릿에는 여기서 바꿀 항목이 없어요.</p>';
}

$('#panelBody').addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const el = b.closest('.slot');
  const slot = S.slots[+el.dataset.slot];
  if (b.dataset.act === 'pick') pickImage(slot);
  if (b.dataset.act === 'compose') openComposer(slot);
  if (b.dataset.act === 'undo') {
    const paths = [slot.path];
    if (slot.bubble) {
      const info = bubbleInfo(slot.stem);
      if (info.selDecl && findPath(info.selDecl.file)) paths.push(findPath(info.selDecl.file));
      for (const d of [info.imgDecl, info.selDecl, info.insDecl]) if (d) S.edits.delete(d.id);
      S.compose.delete(slot.stem);
      S.sources.delete(slot.stem + 'Selected');
    }
    for (const p of paths) { if (S.replaced.has(p)) URL.revokeObjectURL(S.replaced.get(p).url); S.replaced.delete(p); }
    S.sources.delete(slot.stem);
    renderPanel(); renderPreview();
  }
  if (b.dataset.act === 'undoColor') {
    const d = S.decls.find((x) => x.id === el.dataset.id);
    S.edits.delete(d.id);
    const pa = alphaPartner(S.decls, d);
    if (pa) S.edits.delete(pa.id);
    renderPanel(); renderPreview();
  }
  if (b.dataset.act === 'chart') openChart(S.decls.find((x) => x.id === el.dataset.id));
});

$('#panelBody').addEventListener('input', (e) => {
  const el = e.target.closest('.slot');
  if (!el) return;
  if (e.target.classList.contains('hex')) {
    const c = parseColor(e.target.value.trim());
    if (!c) return;
    const d = S.decls.find((x) => x.id === el.dataset.id);
    setColor(d, { ...c, a: colorOf(d).a }, false);
  } else if (e.target.dataset.st !== undefined) {
    const slot = S.slots[+el.dataset.slot];
    const x = el.querySelector('[data-st=x]').value || 0;
    const y = el.querySelector('[data-st=y]').value || 0;
    for (const d of slot.decls) S.edits.set(d.id, imageValue(d, d.file, `${x}px ${y}px`));
    renderPreview();
  } else if (e.target.dataset.ins !== undefined) {
    const slot = S.slots[+el.dataset.slot];
    const insD = insetDeclFor(slot);
    const nums = [...el.querySelectorAll('[data-ins]')].map((i) => `${+i.value || 0}px`);
    S.edits.set(insD.id, nums.join(' '));
    renderPreview();
  }
});
$('#panelBody').addEventListener('change', (e) => { if (e.target.classList.contains('hex')) renderPanel(); });

// ---------------- 사진 바꾸기 ----------------
function pickImage(slot) {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files[0];
    if (!f) return;
    let bitmap;
    try { bitmap = await createImageBitmap(f); } catch { toast('이 사진은 열 수 없어요.'); return; }
    const { w, h } = pngSize(S.files.get(slot.path));
    const isBg = /Bg|Background/i.test(slot.stem) || /^profileImg|commonIcoTheme/.test(slot.stem);
    const src = { bitmap, fit: isBg ? 'cover' : 'contain', zoom: 1, ox: 0, oy: 0, bg: '' };
    const ok = await cropDialog(src, w, h, slot.label);
    if (!ok) return;
    const png = await canvasToPng(renderSource(src, w, h));
    const old = S.replaced.get(slot.path);
    if (old) URL.revokeObjectURL(old.url);
    S.replaced.set(slot.path, { png, url: URL.createObjectURL(new Blob([png], { type: 'image/png' })) });
    S.sources.set(slot.stem, src);
    renderPanel(); renderPreview();
  };
  inp.click();
}

function cropDialog(src, w, h, title) {
  const dlg = $('#cropDlg');
  const cv = $('#cropCanvas');
  const scale = Math.min(1, 360 / Math.max(w, h));
  cv.width = Math.max(1, Math.round(w * scale));
  cv.height = Math.max(1, Math.round(h * scale));
  $('#cropTitle').textContent = title;
  $('#cropSize').textContent = `완성 크기 ${w}×${h}px`;
  const zoom = $('#zoom'), bgSel = $('#bgSel'), bgColor = $('#bgColor');
  zoom.value = src.zoom;
  bgSel.value = ''; bgColor.hidden = true;
  const draw = () => {
    const g = cv.getContext('2d');
    g.clearRect(0, 0, cv.width, cv.height);
    g.drawImage(renderSource(src, cv.width, cv.height), 0, 0);
    document.querySelectorAll('#fitSeg button').forEach((b) => b.classList.toggle('on', b.dataset.fit === src.fit));
    $('#bgRow').style.display = src.fit === 'contain' || src.zoom < 1 ? '' : 'none';
  };
  $('#fitSeg').onclick = (e) => { const b = e.target.closest('button'); if (!b) return; src.fit = b.dataset.fit; src.ox = src.oy = 0; draw(); };
  zoom.oninput = () => { src.zoom = +zoom.value; draw(); };
  bgSel.onchange = () => {
    bgColor.hidden = bgSel.value !== 'pick';
    src.bg = bgSel.value === 'pick' ? bgColor.value : bgSel.value;
    draw();
  };
  bgColor.oninput = () => { src.bg = bgColor.value; draw(); };
  let drag = null;
  cv.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY, ox: src.ox, oy: src.oy }; cv.setPointerCapture(e.pointerId); };
  cv.onpointermove = (e) => {
    if (!drag) return;
    const r = cv.getBoundingClientRect();
    const bw = src.bitmap.width, bh = src.bitmap.height;
    let s = src.fit === 'contain' ? Math.min(cv.width / bw, cv.height / bh) : Math.max(cv.width / bw, cv.height / bh);
    s *= src.zoom;
    const overX = Math.abs(bw * s - cv.width) / 2 || 1, overY = Math.abs(bh * s - cv.height) / 2 || 1;
    const k = cv.width / r.width;
    src.ox = Math.max(-1, Math.min(1, drag.ox + ((e.clientX - drag.x) * k) / overX));
    src.oy = Math.max(-1, Math.min(1, drag.oy + ((e.clientY - drag.y) * k) / overY));
    draw();
  };
  cv.onpointerup = () => { drag = null; };
  draw();
  return new Promise((res) => {
    dlg.onclose = () => res(dlg.returnValue === 'ok');
    dlg.returnValue = '';
    dlg.showModal();
  });
}

// ---------------- 미리보기 ----------------
// 아이폰 규칙: 그림은 3배 크기, 늘어나는 지점(x, y)에서 1pt만 늘어난다. 글자는 글자 여백만큼 안쪽에 놓인다
/**
 * 말풍선 한 개를 그린다. 아이폰 규칙: 그림은 k배 크기, 늘어나는 지점(x, y pt)의 1pt만 늘어나고,
 * 글자는 글자 여백(위·왼쪽·아래·오른쪽 pt)만큼 안쪽에 놓인다
 */
function bubbleHtml({ url, w, h, st, ins, text, color, guide }) {
  const k = S.tpl.scale || 3;
  st = st || { x: w / k / 2, y: h / k / 2 };
  ins = ins || [9, 12, 9, 12];
  const L = Math.max(1, Math.min(w - 2, Math.round(st.x * k)));
  const T = Math.max(1, Math.min(h - 2, Math.round(st.y * k)));
  const R = Math.max(1, w - L - 1), B = Math.max(1, h - T - 1);
  const pad = `${ins[0]}px ${ins[3]}px ${ins[2]}px ${ins[1]}px`;
  const slice = (u, extra = '') => `<i style="border-width:${T / k}px ${R / k}px ${B / k}px ${L / k}px;border-image:url('${u}') ${T} ${R} ${B} ${L} fill stretch;${extra}"></i>`;
  return `<div class="bubble" style="padding:${pad};color:${color};min-width:${w / k}px;min-height:${h / k}px">${slice(url)}${guide ? slice(guide, 'z-index:-2') : ''}${text}</div>`;
}

const BUBBLE_RE = /^chatroomBubble(Send|Receive)0(\d)$/;
function bubbleInfo(stem) {
  const m = stem.match(BUBBLE_RE);
  const sel = 'MessageCellStyle-' + m[1];
  const g = m[2] === '2';
  return {
    side: m[1], sel,
    imgDecl: getDecl(sel, g ? '-ios-group-background-image' : '-ios-background-image'),
    selDecl: getDecl(sel, g ? '-ios-group-selected-background-image' : '-ios-selected-background-image'),
    insDecl: getDecl(sel, g ? '-ios-group-title-edgeinsets' : '-ios-title-edgeinsets'),
    textDecl: getDecl(sel, '-ios-text-color'),
  };
}
const imgExtra = (d) => (d ? val(d).replace(/^['"][^'"]+['"]\s*/, '') : '');

function bubble(sel, prop, insProp, text, textColor) {
  const d = getDecl(sel, prop);
  const p = d && d.kind === 'image' && findPath(d.file);
  if (!p) return `<div class="bubble plain" style="background:${/Send/.test(sel) ? '#fee500' : '#fff'};color:${textColor}">${text}</div>`;
  const { w, h } = pngSize(S.replaced.get(p)?.png || S.files.get(p));
  const stem = stemOf(d.file);
  const insD = getDecl(sel, insProp);
  // 아직 사용자가 만들지 않은 말풍선에는 원래 모양 가이드를 함께 보여준다
  const guide = !S.compose.has(stem) && S.guides[stem] ? S.guides[stem] : null;
  return bubbleHtml({ url: pathUrl(p), w, h, st: stretchOf(imgExtra(d)), ins: insD && insetsOf(val(insD)), text, color: textColor, guide });
}

function tabIcons() {
  const order = ['friends', 'chats', 'openchats', 'now', 'shopping', 'more'];
  const out = [];
  for (const t of order) {
    const u = declImg('TabBarStyle-Main', `-ios-${t}-${t === 'friends' ? 'selected' : 'normal'}-icon-image`);
    if (u) out.push(`<img src="${u}" alt="">`);
  }
  return out.length ? out.slice(0, 5).join('') : '<span class="blank"></span>'.repeat(5);
}

// 빛날희 인스타그램·사이트 미리보기 형식
// 1장: 제목 + 내 말풍선 두 개(연달아 → 기본) + 상대 말풍선 두 개
// 2장: 폰 틀 속 잠금화면 + 하단바, 점선 이름표
function renderPreview() {
  const name = (manifestValue(S.decls, '-kakaotalk-theme-name') || S.tpl.name || '').replace(/_/g, ' ');
  const chatBg = color([['BackgroundStyle-ChatRoom', 'background-color'], ['ChatRoomStyle', '-ios-background-color']], '#ffffff');
  const chatImg = declImg('BackgroundStyle-ChatRoom', '-ios-background-image') || declImg('ChatRoomStyle', '-ios-background-image');
  const sendText = color([['MessageCellStyle-Send', '-ios-text-color']], '#191919');
  const recvText = color([['MessageCellStyle-Receive', '-ios-text-color']], '#191919');
  const meta = color([['HeaderStyle-Main', '-ios-text-color']], '#8a8a8a');
  const R = 'MessageCellStyle-Receive', Sd = 'MessageCellStyle-Send';
  const headText = color([['HeaderStyle-Main', '-ios-text-color']], '#191919');
  const inBg = color([['InputBarStyle-Chat', 'background-color']], '#ffffff');
  const sendBg = color([['InputBarStyle-Chat', '-ios-send-normal-background-color']], '#fee500');
  const sendFg = color([['InputBarStyle-Chat', '-ios-send-normal-foreground-color']], '#191919');
  const inBtn = color([['InputBarStyle-Chat', '-ios-button-normal-foreground-color']], '#555555');
  const time = (_, t = '10:21') => `<div class="meta" style="color:${meta}">${t}</div>`;
  const nt = '<div class="meta"></div>';
  const cover = `
    <div class="pv pv-cover" style="background-color:${chatBg};${chatImg ? `background-image:url('${chatImg}')` : ''}">
      <div class="pv-title"><small>(iOS/AND) 아이폰/갤럭시 카톡테마</small><b>${esc(name)}</b><b>카카오톡 테마</b></div>
      <div class="pv-chathead" style="color:${headText}">
        <div class="pv-ch-top">
          <span class="pv-ch-pill">‹ 355</span>
          <span class="pv-ch-name"><b>BITNALHEE</b><small><i></i>보통 – 안에 응답 · 응답률 -% ⌄</small></span>
          <span class="pv-ch-pill">⌕ ☰</span>
        </div>
        <div class="pv-ch-notice">서비스 품질 관리를 위한 <u>대화내역 보관안내</u></div>
        <div class="pv-ch-date">2026년 11월 10일 화요일 ›</div>
      </div>
      <div class="pv-chat">
        <div class="row me">${time(true)}${bubble(Sd, '-ios-background-image', '-ios-title-edgeinsets', '아이폰·갤럭시 카카오톡 테마', sendText)}</div>
        <div class="row me">${time(true)}${bubble(Sd, '-ios-group-background-image', '-ios-group-title-edgeinsets', 'iPhone·Galaxy KakaoTalk Theme', sendText)}</div>
        <div class="gap"></div>
        <div class="row">${bubble(R, '-ios-background-image', '-ios-title-edgeinsets', '아이폰·갤럭시 테마 미리보기', recvText)}${time(false)}</div>
        <div class="row">${bubble(R, '-ios-group-background-image', '-ios-group-title-edgeinsets', 'iPhone·Galaxy theme preview', recvText)}${time(false)}</div>
        <div class="pv-more">
          <div class="gap"></div>
          <div class="row me">${time(true)}${bubble(Sd, '-ios-background-image', '-ios-title-edgeinsets', '아이폰·갤럭시 테마 미리보기 종료', sendText)}</div>
          <div class="row me">${time(true)}${bubble(Sd, '-ios-group-background-image', '-ios-group-title-edgeinsets', 'iPhone·Galaxy Theme Preview End', sendText)}</div>
        </div>
      </div>
      <div class="pv-input" style="background:${inBg}">
        <span class="pv-plus" style="color:${inBtn}">＋</span>
        <span class="pv-field">메시지 입력</span>
        <span class="pv-send" style="background:${sendBg};color:${sendFg}">↑</span>
      </div>
      <div hidden>
      </div>
    </div>`;

  const lockImg = declImg('BackgroundStyle-Passcode', '-ios-background-image') || declImg('PasscodeStyle', '-ios-background-image');
  const lockBg = color([['BackgroundStyle-Passcode', 'background-color'], ['PasscodeStyle', '-ios-background-color']], '#ffffff');
  const lockTitle = color([['LabelStyle-PasscodeTitle', '-ios-text-color'], ['PasscodeStyle', '-ios-title-text-color']], '#191919');
  const ord = ['first', 'second', 'third', 'fourth'];
  const bullets = ord.map((o, i) => {
    const u = i < 2
      ? declImg('PasscodeStyle', `-ios-bullet-selected-${o}-image`) || declImg('PasscodeStyle', `-ios-bullet-${o}-selected-image`)
      : declImg('PasscodeStyle', `-ios-bullet-${o}-image`);
    return u ? `<img src="${u}" alt="">` : '<span class="blank"></span>';
  }).join('');
  // 제목 색이 투명이면(배경 그림에 글자가 들어 있는 테마) 미리보기에서도 안 보이게 둔다
  const lockFit = () => {
    const d = getDecl('BackgroundStyle-Passcode', '-ios-background-image') || getDecl('PasscodeStyle', '-ios-background-image');
    const p = d && findPath(d.file);
    if (!p) return '';
    const { w, h } = pngSize(S.replaced.get(p)?.png || S.files.get(p));
    return h / w < 1.6 ? 'background-size:100% auto;background-position:top center;' : '';
  };
  const keyBg = color([['PasscodeStyle', '-ios-keypad-background-color']], 'transparent');
  const keyColor = color([['PasscodeStyle', '-ios-keypad-text-normal-color']], lockTitle);
  const tabImg = declImg('TabBarStyle-Main', '-ios-background-image');
  const tabBg = color([['TabBarStyle-Main', 'background-color']], '#ffffff');
  const lock = `
    <div class="pv pv-lock">
      <div class="pv-phone">
        <div class="pv-notch"><i></i></div>
        <div class="pv-screen" style="background-color:${lockBg};${lockImg ? `background-image:url('${lockImg}');${lockFit()}` : ''}">
          <div class="tt" style="color:${lockTitle}">암호 입력</div>
          <div class="st" style="color:${lockTitle}">카카오톡 암호를 입력해 주세요.</div>
          <div class="bullets">${bullets}</div>
          <div class="pv-keys" style="background:${keyBg};color:${keyColor}">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map((k) => `<span>${k}</span>`).join('')}</div>
        </div>
      </div>
      <div class="pv-tabbar" style="background-color:${tabBg};${tabImg ? `background-image:url('${tabImg}')` : ''}">${tabIcons()}</div>
    </div>`;

  $('#phones').innerHTML = `<div class="phone-wrap">${cover}<div class="cap">말풍선·채팅방</div></div><div class="phone-wrap">${lock}<div class="cap">잠금화면·하단바</div></div>`;
  const wp = document.querySelector('.wz-page:not([hidden]) .wz-prev');
  if (!wp) return;
  // ---- 4단계 만들기 미리보기: 휴대폰 모양 세 화면 ----
  const ph = (inner, style, cls = '') => `<div class="ph ${cls}"><div class="ph-screen" style="${style}">${inner}<div class="ph-island"></div></div></div>`;
  const bgOf = (c, img) => `background-color:${c};${img ? `background-image:url('${img}')` : ''}`;
  const who = `<div class="ph-who"><span class="ph-av">Ch</span><span style="color:${meta}">BITNALHEE</span></div>`;
  const rows = `
    <div class="row me">${nt}${bubble(Sd, '-ios-background-image', '-ios-title-edgeinsets', '아이폰·갤럭시 카카오톡 테마', sendText)}</div>
    <div class="row me">${time(true)}${bubble(Sd, '-ios-group-background-image', '-ios-group-title-edgeinsets', 'iPhone·Galaxy KakaoTalk Theme', sendText)}</div>
    <div class="gap"></div>
    ${who}
    <div class="row ph-in">${bubble(R, '-ios-background-image', '-ios-title-edgeinsets', '아이폰·갤럭시 테마 미리보기', recvText)}${nt}</div>
    <div class="row ph-in">${bubble(R, '-ios-group-background-image', '-ios-group-title-edgeinsets', 'iPhone·Galaxy theme preview', recvText)}${time(false)}</div>
    <div class="gap"></div>
    <div class="row me">${nt}${bubble(Sd, '-ios-background-image', '-ios-title-edgeinsets', '아이폰·갤럭시 테마 미리보기 종료', sendText)}</div>
    <div class="row me">${time(true, '10:22')}${bubble(Sd, '-ios-group-background-image', '-ios-group-title-edgeinsets', 'iPhone·Galaxy Theme Preview End', sendText)}</div>`;
  const chatView = ph(`
    <div class="pv-chathead" style="color:${headText}">
      <div class="pv-ch-top"><span class="pv-ch-pill">‹ 355</span><span class="pv-ch-name"><b>BITNALHEE</b><small><i></i>보통 – 안에 응답 · 응답률 -% ⌄</small></span><span class="pv-ch-pill">⌕ ☰</span></div>
      <div class="pv-ch-notice">서비스 품질 관리를 위한 <u>대화내역 보관안내</u></div>
      <div class="pv-ch-date">2026년 11월 10일 화요일 ›</div>
    </div>
    <div class="pv-chat ph-chat">${rows}</div>
    <div class="pv-input ph-input" style="background:${inBg}"><span class="pv-plus" style="color:${inBtn}">＋</span><span class="pv-field">메시지 입력</span><span class="pv-send" style="background:${sendBg};color:${sendFg}">↑</span></div>`,
    `${bgOf(chatBg, chatImg)};background-size:cover;background-position:center`);
  const mainBg = color([['MainViewStyle-Primary', 'background-color'], ['BackgroundStyle-Main', 'background-color']], '#ffffff');
  const mainImg = declImg('MainViewStyle-Primary', '-ios-background-image') || declImg('BackgroundStyle-Main', '-ios-background-image');
  const nameC = color([['MainViewStyle-Primary', '-ios-text-color']], '#191919');
  const descC = color([['MainViewStyle-Primary', '-ios-description-text-color']], '#8a8a8a');
  const secC = color([['SectionTitleStyle-Main', '-ios-text-color']], '#8a8a8a');
  const prof = declImg('DefaultProfileStyle', '-ios-profile-images');
  const av = (big) => `<span class="ph-av${big ? ' big' : ''}" style="${prof ? `background-image:url('${prof}')` : ''}"></span>`;
  const tabTxt = color([['HeaderStyle-Main', '-ios-tab-text-color']], headText);
  const tabOn = color([['HeaderStyle-Main', '-ios-tab-highlighted-text-color']], headText);
  const sec = (t, extra = '') => `<div class="ph-sec2" style="color:${nameC}"><span>${t}</span>${extra}<i style="border-color:${descC}"></i></div>`;
  const homeView = ph(`
    <div class="ph-home-top" style="color:${headText}">
      ${av()}<b>빛날희</b>
      <span class="ph-ico">
        <svg viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M15.5 15.5 20 20"/></svg>
        <svg viewBox="0 0 24 24"><circle cx="10" cy="8" r="4"/><path d="M3 20c0-4 3-6 7-6s5 1 6 2M18 13v6M15 16h6"/></svg>
        <svg viewBox="0 0 24 24"><path d="M12 7c-1-3-6-3-6 0 0 2 3 3 6 5 3-2 6-3 6-5 0-3-5-3-6 0zM5 12v7h14v-7M12 12v7"/></svg>
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/></svg>
      </span>
    </div>
    <div class="ph-pills"><span class="on" style="background:${tabOn};color:${mainBg}">친구</span><span style="color:${tabTxt}">소식 <em>N</em></span></div>
    ${sec('업데이트 프로필 11', '<sup>●</sup>')}
    ${sec('생일인 친구 3', `<sup>●</sup><span class="ph-avs">${av()}${av()}${av()}</span>`)}
    ${sec('AI 1')}
    ${sec('친구 658')}
    <div class="pv-tabbar ph-tab" style="background-color:${tabBg};${tabImg ? `background-image:url('${tabImg}')` : ''}">${tabIcons()}<b class="ph-badge">355</b></div>`,
    `${bgOf(mainBg, mainImg)};background-size:cover;background-position:center`);
  const lockImg2 = declImg('BackgroundStyle-Passcode', '-ios-background-image') || declImg('PasscodeStyle', '-ios-background-image');
  const lockView = ph(`
    <div class="ph-lock">
      <div class="tt" style="color:${lockTitle}">암호 입력</div>
      <div class="st" style="color:${lockTitle}">카카오톡 암호를 입력해 주세요.</div>
      <div class="bullets">${bullets}</div>
    </div>
    <div class="pv-keys ph-keys" style="background:${keyBg};color:${keyColor}">${[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map((k) => `<span>${k}</span>`).join('')}</div>`,
    `${bgOf(lockBg, lockImg2)};background-size:cover;background-position:center top`);
  const views = { chat: ['채팅방', chatView], home: ['친구목록 · 하단바', homeView], lock: ['잠금화면', lockView] };
  if (!views[wzView]) wzView = 'chat';
  wp.innerHTML = `<div class="wz-pv-tabs">${Object.entries(views).map(([k, [n]]) => `<button type="button" data-v="${k}" class="${wzView === k ? 'on' : ''}">${n}</button>`).join('')}</div>${views[wzView][1]}<p class="muted small">미리보기</p>`;
}

// ---------------- 말풍선 만들기 ----------------
// 그림 크기 그대로(픽셀)인 판 위에 그림 여러 장을 올려 하나로 합친다.
// 회색 가이드(원래 말풍선 모양), 글자 자리, 늘어나는 곳은 편집할 때만 보이고 결과에는 들어가지 않는다.
const BD = { slot: null, w: 0, h: 0, layers: [], sel: -1, st: null, ins: null, guideImg: null, D: 1 };
window.__bd = { get BD() { return BD; }, get S() { return S; } };
let layerSeq = 0;

function shapeCanvas(w, h, ins, fill, line) {
  const k = S.tpl.scale || 3;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  const pad = 6 * k;
  const x0 = Math.max(1, ins[1] * k - pad), y0 = Math.max(1, ins[0] * k - pad);
  const x1 = Math.min(w - 2, w - ins[3] * k + pad), y1 = Math.min(h - 2, h - ins[2] * k + pad);
  const r = Math.min(14 * k, (y1 - y0) / 2, (x1 - x0) / 2);
  g.beginPath(); g.roundRect(x0, y0, x1 - x0, y1 - y0, r);
  g.fillStyle = fill; g.fill();
  g.lineWidth = 1.2 * k / 2; g.strokeStyle = line; g.stroke();
  return c;
}

function sampleColor(png, x, y) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const [r, gg, b] = g.getImageData(Math.round(x), Math.round(y), 1, 1).data;
      res(toPicker({ r, g: gg, b }));
    };
    img.onerror = () => res('#ffffff');
    img.src = URL.createObjectURL(new Blob([png], { type: 'image/png' }));
  });
}
const darken = (hex, t) => { const c = parseColor(hex); return toPicker({ r: c.r * (1 - t), g: c.g * (1 - t), b: c.b * (1 - t) }); };

// 템플릿의 기본 말풍선(원래 말풍선 몸통 모양, 두 가지 색)을 색만 바꿀 수 있는 그림으로
// 말풍선은 말풍선만 깐다. 예시 캐릭터는 결과에 들어가지 않는 '자리 안내'로만 흐리게 보여 준다
async function libLayers(item) {
  const body = await newBodyLayer(new Uint8Array(await (await fetch(item.file)).arrayBuffer()));
  body.sel = item.sel || null;
  body.name = `말풍선 · ${item.shape.replace(/ (핑크|블루|그린|옐로우|화이트|크림)$/, '')} · ${item.colorName}`;
  return [body];
}
// 예시 사진(예시 캐릭터 + 말풍선)을 통째로 흐리게 깔아 둔다. 결과 파일에는 안 들어간다
async function libGuides(item) {
  const urls = item.ex ? [item.ex] : [item.char, item.front].filter(Boolean);
  const out = [];
  for (const u of urls) out.push(await createImageBitmap(await (await fetch(u)).blob()));
  // 원래 그림이 반투명한 말풍선(윤슬 등)은 예시를 더 진하게
  out.alpha = item.exAlpha || 0.35;
  return out;
}

// 글자 자리·늘어나는 곳: 원래 자리(흐리게, 고정)와 내가 옮긴 자리(진하게, 실제 적용)
function marksFresh(saved) {
  BD.ref = saved?.ref ? { st: { ...saved.ref.st }, ins: [...saved.ref.ins] } : null;
  BD.dSt = saved?.dSt ? { ...saved.dSt } : { x: 0, y: 0 };
  BD.dIns = saved?.dIns ? [...saved.dIns] : [0, 0, 0, 0];
}
function marksDelta() {
  if (!BD.ref) return;
  BD.dSt = { x: BD.st.x - BD.ref.st.x, y: BD.st.y - BD.ref.st.y };
  BD.dIns = BD.ins.map((v, i) => v - BD.ref.ins[i]);
}
function marksInputs() {
  $('#bdStX').value = BD.st.x; $('#bdStY').value = BD.st.y;
  document.querySelectorAll('[data-bdins]').forEach((i) => (i.value = BD.ins[+i.dataset.bdins]));
}
// 말풍선 그림을 판 위에서 옮기거나 키우면 글자 자리·늘어나는 곳도 같이 따라가게
function bubbleMeta(item, iw, ih, k) {
  return { st0: { x: item.st[0] * k, y: item.st[1] * k }, ins0: item.ins.map((v) => v * k), iw, ih };
}
function syncBubble() {
  const l = BD.layers.find((x) => x.meta);
  if (!l) return;
  const key = [l.x, l.y, l.s, l.flip, BD.w, BD.h].join(',');
  if (l.metaKey === key) return;
  l.metaKey = key;
  const k = S.tpl.scale || 3, m = l.meta;
  const fx = (px) => (l.flip ? m.iw - px : px);
  const st = { x: +((l.x + fx(m.st0.x) * l.s) / k).toFixed(2), y: +((l.y + m.st0.y * l.s) / k).toFixed(2) };
  const [t, lf, b, r] = m.ins0;
  const L = l.flip ? r : lf, R = l.flip ? lf : r;
  const ins = [(l.y + t * l.s) / k, (l.x + L * l.s) / k, (BD.h - (l.y + (m.ih - b) * l.s)) / k, (BD.w - (l.x + (m.iw - R) * l.s)) / k].map((v) => +Math.max(0, v).toFixed(2));
  BD.ref = { st, ins };
  if (!BD.dSt) marksFresh();
  BD.st = { x: +(st.x + BD.dSt.x).toFixed(2), y: +(st.y + BD.dSt.y).toFixed(2) };
  BD.ins = ins.map((v, i) => +Math.max(0, v + BD.dIns[i]).toFixed(2));
  marksInputs();
}

async function newBodyLayer(png) {
  const bm = await createImageBitmap(new Blob([png], { type: 'image/png' }));
  const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
  const g = c.getContext('2d'); g.drawImage(bm, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height);
  const count = new Map();
  for (let i = 0; i < data.data.length; i += 4) {
    if (data.data[i + 3] < 250) continue;
    const key = (data.data[i] << 16) | (data.data[i + 1] << 8) | data.data[i + 2];
    count.set(key, (count.get(key) || 0) + 1);
  }
  const top = [...count.entries()].sort((a, b) => b[1] - a[1]).map(([k2]) => k2);
  // 두 가지 색으로 된 말풍선만 색을 바꿀 수 있다(광택 있는 원래 그림은 그대로 둔다)
  const opaque = [...count.values()].reduce((a, b) => a + b, 0);
  const flat = top.length && (count.get(top[0]) + (count.get(top[1]) || 0)) / opaque > 0.97;
  if (!flat) return { id: ++layerSeq, kind: 'lib', name: '기본 말풍선 (원래 모양)', src: c, bw: c.width, bh: c.height, x: 0, y: 0, s: 1, flip: false };
  const hex = (n) => '#' + (n >>> 0).toString(16).padStart(6, '0');
  const fill0 = top[0] ?? 0xffffff, line0 = top[1] ?? fill0;
  return { id: ++layerSeq, kind: 'body', name: '기본 말풍선 (원래 모양)', base: data, fill0, line0, fill: hex(fill0), line: hex(line0), src: c, bw: c.width, bh: c.height, x: 0, y: 0, s: 1, flip: false };
}
function recolorBody(l) {
  const f = parseColor(l.fill), n = parseColor(l.line);
  const out = new ImageData(new Uint8ClampedArray(l.base.data), l.base.width, l.base.height);
  const d = out.data;
  for (let i = 0; i < d.length; i += 4) {
    if (!d[i + 3]) continue;
    const key = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2];
    const c = key === l.fill0 ? f : key === l.line0 ? n : null;
    if (c) { d[i] = c.r; d[i + 1] = c.g; d[i + 2] = c.b; }
  }
  const c = document.createElement('canvas'); c.width = out.width; c.height = out.height;
  c.getContext('2d').putImageData(out, 0, 0);
  l.src = c;
}

function newShapeLayer(fill, line) {
  return { id: ++layerSeq, kind: 'shape', name: '기본 말풍선', fill, line, src: shapeCanvas(BD.w, BD.h, BD.ins, fill, line), bw: BD.w, bh: BD.h, x: 0, y: 0, s: 1, flip: false };
}

async function openComposer(slot) {
  await composerCore(slot);
  const dlg = $('#bubbleDlg');
  dlg.returnValue = '';
  dlg.onclose = () => { if (dlg.returnValue === 'ok') bdApply(); };
  dlg.showModal();
}
async function composerCore(slot) {
  const info = bubbleInfo(slot.stem);
  const orig = S.files.get(slot.path);
  const { w, h } = pngSize(orig);
  const k = S.tpl.scale || 3;
  BD.slot = slot; BD.info = info; BD.w = w; BD.h = h;
  BD.st = stretchOf(imgExtra(info.imgDecl)) || { x: w / k / 2, y: h / k / 2 };
  BD.ins = (info.insDecl && insetsOf(val(info.insDecl))) || [9, 12, 9, 12];
  const saved = S.compose.get(slot.stem);
  marksFresh(saved);
  if (saved) {
    BD.layers = saved.layers.map((l) => ({ ...l }));
  } else {
    // 이 템플릿의 원래 말풍선(몸통 + 캐릭터 자리)을 말풍선 목록에서 찾아 두 장으로 나눠 깐다
    await loadLib();
    const item = libItem(slot, W ? W.color : 'orig');
    // 4단계 만들기: 판은 비워 두고 예시 사진만 흐리게. 말풍선·캐릭터는 직접 골라 올린다
    if (W) BD.layers = [];
    else BD.layers = item ? await libLayers(item) : [await newBodyLayer(orig)];
    BD.charGuides = item ? await libGuides(item) : [];
  }
  if (saved) BD.charGuides = saved.charGuides || [];
  $('#bdGuideRow').hidden = !BD.charGuides.length;
  BD.sel = BD.layers.length - 1;
  BD.guideImg = null;
  const gu = S.guides[slot.stem];
  if (gu) { const im = new Image(); im.onload = () => { BD.guideImg = im; bdDraw(); }; im.src = gu; }
  $('#bdTitle').textContent = `${slot.label} 만들기`;
  $('#bdStX').value = BD.st.x; $('#bdStY').value = BD.st.y;
  document.querySelectorAll('[data-bdins]').forEach((i) => (i.value = BD.ins[+i.dataset.bdins]));

  BD.gw = w; BD.gh = h; // 가이드는 템플릿 원래 크기일 때만 맞는다
  BD.item = saved ? saved.item : libItem(slot, W ? W.color : 'orig');
  bdCanvasSize();
  bdLayersUi(); bdDraw();
}

function bdCanvasSize() {
  const cv = $('#bdCanvas');
  const dpr = window.devicePixelRatio || 1;
  const maxW = Math.min(520, window.innerWidth - 120), maxH = 380;
  const view = Math.min(maxW / BD.w, maxH / BD.h, 2.5);
  cv.style.width = `${BD.w * view}px`; cv.style.height = `${BD.h * view}px`;
  cv.width = Math.round(BD.w * view * dpr); cv.height = Math.round(BD.h * view * dpr);
  BD.D = view * dpr;
}

function bdComposite(withMarks = false) {
  const c = document.createElement('canvas'); c.width = BD.w; c.height = BD.h;
  drawLayers(c.getContext('2d'), 1, withMarks);
  return c;
}

function drawLayers(g, D, editor) {
  g.setTransform(D, 0, 0, D, 0, 0);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.clearRect(0, 0, BD.w, BD.h);
  if (editor && $('#bdShowGuide').checked && BD.guideImg && BD.w === BD.gw && BD.h === BD.gh) g.drawImage(BD.guideImg, 0, 0, BD.w, BD.h);
  for (const l of BD.layers) {
    g.save();
    g.translate(l.x + (l.flip ? l.bw * l.s : 0), l.y);
    g.scale(l.flip ? -l.s : l.s, l.s);
    g.drawImage(l.src, 0, 0);
    g.restore();
  }
  // 예시 캐릭터 자리: 편집할 때만, 흐리게 (결과 파일에는 안 들어감)
  if (editor && $('#bdShowChar').checked && BD.charGuides?.length) {
    g.save(); g.globalAlpha = BD.charGuides.alpha || 0.35;
    for (const c of BD.charGuides) g.drawImage(c, 0, 0, BD.w, BD.h);
    g.restore();
  }
  if (!editor) return;
  const k = S.tpl.scale || 3;
  const px = 1 / D;
  if ($('#bdShowMarks').checked) {
    if (!BD.ref) { BD.ref = { st: { ...BD.st }, ins: [...BD.ins] }; marksDelta(); }
    const marks = (st, ins, blue, red, lw) => {
      const [t, l, b, r] = ins;
      g.setLineDash([4 * px, 3 * px]); g.lineWidth = lw * px; g.strokeStyle = blue;
      g.strokeRect(l * k, t * k, BD.w - (l + r) * k, BD.h - (t + b) * k);
      g.setLineDash([]); g.strokeStyle = red;
      g.beginPath();
      g.moveTo(st.x * k, 0); g.lineTo(st.x * k, BD.h);
      g.moveTo(0, st.y * k); g.lineTo(BD.w, st.y * k);
      g.stroke();
    };
    // 원래 자리: 흐리게 고정
    g.save(); g.globalAlpha = 0.3; marks(BD.ref.st, BD.ref.ins, '#3b82c4', '#e0565b', 1.5); g.restore();
    // 내가 정하는 자리: 진하게, 끌어서 옮길 수 있음
    marks(BD.st, BD.ins, '#1d5fa3', '#c62f36', 2.2);
    const [t, l, b, r] = BD.ins;
    const x0 = l * k, y0 = t * k, x1 = BD.w - r * k, y1 = BD.h - b * k, mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    g.fillStyle = '#fff'; g.lineWidth = 1.5 * px; g.strokeStyle = '#1d5fa3';
    for (const [x, y] of [[mx, y0], [mx, y1], [x0, my], [x1, my], [x0, y0], [x1, y0], [x0, y1], [x1, y1]]) { g.fillRect(x - 4 * px, y - 4 * px, 8 * px, 8 * px); g.strokeRect(x - 4 * px, y - 4 * px, 8 * px, 8 * px); }
    g.strokeStyle = '#c62f36'; g.beginPath(); g.arc(BD.st.x * k, BD.st.y * k, 5 * px, 0, Math.PI * 2); g.fill(); g.stroke();
  }
  const s = BD.layers[BD.sel];
  if (BD.crop) {
    const c = BD.crop;
    g.save(); g.fillStyle = 'rgba(0,0,0,.45)';
    g.beginPath(); g.rect(0, 0, BD.w, BD.h); g.rect(c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0); g.fill('evenodd');
    g.strokeStyle = '#fff'; g.lineWidth = 1.5 * px; g.strokeRect(c.x0, c.y0, c.x1 - c.x0, c.y1 - c.y0);
    g.fillStyle = '#fff'; g.strokeStyle = '#232321';
    for (const [x, y] of cropPts(c)) { g.fillRect(x - 5 * px, y - 5 * px, 10 * px, 10 * px); g.strokeRect(x - 5 * px, y - 5 * px, 10 * px, 10 * px); }
    g.restore();
  } else if (s) {
    g.setLineDash([3 * px, 3 * px]); g.lineWidth = 1 * px; g.strokeStyle = '#232321';
    g.strokeRect(s.x, s.y, s.bw * s.s, s.bh * s.s); g.setLineDash([]);
  }
}

let bdRaf = 0;
function bdDraw() {
  cancelAnimationFrame(bdRaf);
  bdRaf = requestAnimationFrame(() => {
    syncBubble();
    drawLayers($('#bdCanvas').getContext('2d'), BD.D, true);
    if (BD.inline) { clearTimeout(BD.t); BD.t = setTimeout(() => { bdApply(true).then(renderPreview); }, 150); }
    bdPreview();
    bdWarn();
    const l = BD.layers[BD.sel];
    $('#bdLayerCtl').hidden = !l;
    $('#bdCropBar').hidden = !BD.crop; $('#bdEraseBar').hidden = !BD.erase;
    if (l) {
      $('#bdScale').value = Math.round(l.s * 100);
      $('#bdScaleVal').textContent = `${Math.round(l.s * 100)}%`;
      $('#bdShapeCtl').hidden = l.kind !== 'shape' && l.kind !== 'body';
      $('#bdCutCtl').hidden = !cuttable(l) || !!BD.crop || !!BD.erase;
      $('#bdRestore').hidden = !l.src0;
      if (l.kind === 'shape' || l.kind === 'body') { $('#bdFill').value = l.fill; $('#bdLine').value = l.line; }
    }
  });
}

// 사진(캐릭터)이 늘어나는 곳 십자선에 걸리면 길게 쓸 때 늘어나 보여서 알려 준다
function bdWarn() {
  const k = S.tpl.scale || 3;
  const c = document.createElement('canvas'); c.width = BD.w; c.height = BD.h;
  const g = c.getContext('2d');
  for (const l of BD.layers) {
    if (l.kind === 'shape' || l.kind === 'body' || l.kind === 'lib' || l.kind === 'char') continue;
    g.save(); g.translate(l.x + (l.flip ? l.bw * l.s : 0), l.y); g.scale(l.flip ? -l.s : l.s, l.s); g.drawImage(l.src, 0, 0); g.restore();
  }
  const x = Math.min(BD.w - 1, Math.max(0, Math.round(BD.st.x * k))), y = Math.min(BD.h - 1, Math.max(0, Math.round(BD.st.y * k)));
  const col = g.getImageData(x, 0, 1, BD.h).data, row = g.getImageData(0, y, BD.w, 1).data;
  let hitX = false, hitY = false;
  for (let i = 3; i < col.length; i += 4) if (col[i] > 20) { hitX = true; break; }
  for (let i = 3; i < row.length; i += 4) if (row[i] > 20) { hitY = true; break; }
  const w = $('#bdWarn');
  w.hidden = !(hitX || hitY);
  w.textContent = hitX && hitY ? '올린 사진이 빨간 십자선에 걸려 있어요. 채팅이 길어지면 사진이 가로·세로로 늘어나요.'
    : hitX ? '올린 사진이 세로 빨간 선에 걸려 있어요. 채팅이 길어지면 사진이 옆으로 늘어나요.'
    : '올린 사진이 가로 빨간 선에 걸려 있어요. 여러 줄 채팅에서 사진이 위아래로 늘어나요.';
}

function bdPreview() {
  const url = bdComposite().toDataURL('image/png');
  const c = BD.info.textDecl && parseColor(val(BD.info.textDecl));
  const color = c ? toCss(c) : '#191919';
  const one = (text) => bubbleHtml({ url, w: BD.w, h: BD.h, st: BD.st, ins: BD.ins, text, color });
  const box = $('#bdPreview');
  box.classList.toggle('recv', BD.info.side === 'Receive');
  box.innerHTML = one('응') + one('오늘 같이 산책 갈래? 날씨가 정말 좋아') + one('저녁에 뭐 먹을지 고민하다가<br>결국 떡볶이로 정했어');
}

function bdLayersUi() {
  const ul = $('#bdLayers');
  if (!BD.layers.length) { ul.innerHTML = '<li class="empty">아직 올린 그림이 없어요</li>'; return; }
  ul.innerHTML = BD.layers.map((l, i) => ({ l, i })).reverse().map(({ l, i }) => {
    const t = document.createElement('canvas'); const s = 30 / Math.max(l.bw, l.bh);
    t.width = Math.max(1, Math.round(l.bw * s)); t.height = Math.max(1, Math.round(l.bh * s));
    t.getContext('2d').drawImage(l.src, 0, 0, t.width, t.height);
    return `<li data-i="${i}" class="${i === BD.sel ? 'on' : ''}"><img src="${t.toDataURL()}" alt=""><span class="nm">${esc(l.name)}</span>
      <button type="button" data-lact="up" title="앞으로">↑</button><button type="button" data-lact="down" title="뒤로">↓</button><button type="button" data-lact="del" title="지우기">✕</button></li>`;
  }).join('');
}

$('#bdLayers').addEventListener('click', (e) => {
  const li = e.target.closest('li[data-i]');
  if (!li) return;
  const i = +li.dataset.i;
  const act = e.target.dataset.lact;
  if (act === 'del') { BD.layers.splice(i, 1); BD.sel = Math.min(BD.sel, BD.layers.length - 1); }
  else if (act === 'up' && i < BD.layers.length - 1) { [BD.layers[i], BD.layers[i + 1]] = [BD.layers[i + 1], BD.layers[i]]; BD.sel = i + 1; }
  else if (act === 'down' && i > 0) { [BD.layers[i], BD.layers[i - 1]] = [BD.layers[i - 1], BD.layers[i]]; BD.sel = i - 1; }
  else BD.sel = i;
  bdLayersUi(); bdDraw();
});

$('#bdAddPhoto').onclick = () => {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
  inp.onchange = async () => {
    for (const f of inp.files) {
      let bm;
      try { bm = await createImageBitmap(f); } catch { toast(`${f.name}은 열 수 없어요.`); continue; }
      bm = await trimTransparent(bm);
      // 예시 자리가 없으면 말풍선의 40% 크기로 위쪽 가운데에 둔다
      let s = Math.min(BD.w / bm.width, BD.h / bm.height) * 0.4;
      let x = (BD.w - bm.width * s) / 2, y = 0;
      const it = BD.item;
      // 예시 캐릭터가 있으면 그 자리 크기에 맞춰 처음 놓는다 (그다음은 직접 끌어서 맞춘다)
      if (it && it.char) {
        const b = await alphaBox([it.char, it.front].filter(Boolean));
        s = Math.min((b.x1 - b.x0 + 1) / bm.width, (b.y1 - b.y0 + 1) / bm.height);
        x = (b.x0 + b.x1) / 2 - bm.width * s / 2; y = b.y1 + 1 - bm.height * s;
      }
      const layer = { id: ++layerSeq, kind: 'image', name: f.name, src: bm, bw: bm.width, bh: bm.height, s, x, y, flip: false };
      // 손이 말풍선 앞에 오는 모양(책상·팻말)은 캐릭터를 말풍선 뒤에 둔다
      if (it && (it.front || it.behind)) { BD.layers.unshift(layer); BD.sel = 0; } else { BD.layers.push(layer); BD.sel = BD.layers.length - 1; }
    }
    bdLayersUi(); bdDraw();
  };
  inp.click();
};
if ($('#bdAddShape')) $('#bdAddShape').onclick = () => {
  BD.layers.unshift(newShapeLayer('#ffffff', '#d5d5d5'));
  BD.sel = 0; bdLayersUi(); bdDraw();
};

// ---- 사진 자르기 · 누끼 · 모서리로 크기 ----
const cuttable = (l) => l && (l.kind === 'image' || (l.kind === 'lib' && l.own));
const cornerPts = (l) => { const x1 = l.x + l.bw * l.s, y1 = l.y + l.bh * l.s; return [[l.x, l.y], [x1, l.y], [l.x, y1], [x1, y1]]; };
const cropPts = (c) => { const mx = (c.x0 + c.x1) / 2, my = (c.y0 + c.y1) / 2; return [[c.x0, c.y0], [mx, c.y0], [c.x1, c.y0], [c.x0, my], [c.x1, my], [c.x0, c.y1], [mx, c.y1], [c.x1, c.y1]]; };
function srcCanvas(l) {
  const c = document.createElement('canvas'); c.width = l.bw; c.height = l.bh;
  c.getContext('2d').drawImage(l.src, 0, 0); return c;
}
function keepOrig(l) { if (!l.src0) l.src0 = { src: l.src, bw: l.bw, bh: l.bh, x: l.x, y: l.y }; }
// 판 위의 점 → 그림 안의 점(뒤집기 반영)
function toLocal(l, p) {
  let x = (p.x - l.x) / l.s; const y = (p.y - l.y) / l.s;
  if (l.flip) x = l.bw - x;
  return { x, y };
}
// 비슷한 색이 이어진 곳을 투명하게 (seeds: 시작점들)
function floodClear(c, seeds, tol) {
  const g = c.getContext('2d'), W2 = c.width, H2 = c.height;
  const img = g.getImageData(0, 0, W2, H2), d = img.data;
  const ref = [];
  for (const [x, y] of seeds) { const i = (y * W2 + x) * 4; if (d[i + 3] > 20) ref.push([d[i], d[i + 1], d[i + 2]]); }
  const near = (i) => {
    if (d[i + 3] < 20) return 0;
    let m = 1e9;
    for (const [r, gg, b] of ref) { const v = Math.abs(d[i] - r) + Math.abs(d[i + 1] - gg) + Math.abs(d[i + 2] - b); if (v < m) m = v; }
    return m;
  };
  const seen = new Uint8Array(W2 * H2), q = [];
  for (const [x, y] of seeds) { const k2 = y * W2 + x; if (!seen[k2] && near(k2 * 4) < tol * 3) { seen[k2] = 1; q.push(k2); } }
  const edge = [];
  while (q.length) {
    const k2 = q.pop(), x = k2 % W2, y = (k2 / W2) | 0;
    d[k2 * 4 + 3] = 0;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= W2 || ny >= H2) continue;
      const n = ny * W2 + nx; if (seen[n]) continue;
      const v = near(n * 4);
      if (v < tol * 3) { seen[n] = 1; q.push(n); } else if (v < tol * 4.5) { seen[n] = 1; edge.push([n, v]); }
    }
  }
  // 경계는 살짝 투명하게 해서 계단이 덜 보이게
  for (const [n, v] of edge) d[n * 4 + 3] = Math.round(d[n * 4 + 3] * Math.min(1, (v - tol * 3) / (tol * 1.5)));
  g.putImageData(img, 0, 0);
}
function setSrc(l, c) { l.src = c; l.bw = c.width; l.bh = c.height; l.metaKey = null; bdLayersUi(); bdDraw(); }
$('#bdCrop').onclick = () => {
  const l = BD.layers[BD.sel]; if (!cuttable(l)) return;
  BD.crop = { x0: l.x, y0: l.y, x1: l.x + l.bw * l.s, y1: l.y + l.bh * l.s };
  bdDraw();
};
$('#bdCropNo').onclick = () => { BD.crop = null; bdDraw(); };
$('#bdCropOk').onclick = async () => {
  const l = BD.layers[BD.sel], c = BD.crop; BD.crop = null;
  if (!l || !c) return bdDraw();
  const a = toLocal(l, { x: c.x0, y: c.y0 }), b = toLocal(l, { x: c.x1, y: c.y1 });
  const sx0 = Math.max(0, Math.floor(Math.min(a.x, b.x))), sx1 = Math.min(l.bw, Math.ceil(Math.max(a.x, b.x)));
  const sy0 = Math.max(0, Math.floor(Math.min(a.y, b.y))), sy1 = Math.min(l.bh, Math.ceil(Math.max(a.y, b.y)));
  if (sx1 - sx0 < 2 || sy1 - sy0 < 2) return bdDraw();
  keepOrig(l);
  const out = document.createElement('canvas'); out.width = sx1 - sx0; out.height = sy1 - sy0;
  out.getContext('2d').drawImage(l.src, -sx0, -sy0);
  l.x += (l.flip ? l.bw - sx1 : sx0) * l.s; l.y += sy0 * l.s;
  setSrc(l, out);
};
$('#bdNukki').onclick = () => {
  const l = BD.layers[BD.sel]; if (!cuttable(l)) return;
  keepOrig(l);
  const c = srcCanvas(l), W2 = c.width, H2 = c.height, seeds = [];
  const step = Math.max(1, Math.round(Math.min(W2, H2) / 60));
  for (let x = 0; x < W2; x += step) seeds.push([x, 0], [x, H2 - 1]);
  for (let y = 0; y < H2; y += step) seeds.push([0, y], [W2 - 1, y]);
  floodClear(c, seeds, +$('#bdTol').value);
  setSrc(l, c);
  toast('바깥 배경을 지웠어요. 안쪽에 남은 배경은 "눌러서 지우기"로 지워요.');
};
$('#bdErase').onclick = () => { const l = BD.layers[BD.sel]; if (!cuttable(l)) return; keepOrig(l); BD.erase = { undo: [] }; bdDraw(); };
$('#bdEraseOk').onclick = () => { BD.erase = null; bdDraw(); };
$('#bdUndo').onclick = () => { const l = BD.layers[BD.sel], u = BD.erase?.undo.pop(); if (l && u) setSrc(l, u); };
$('#bdRestore').onclick = () => {
  const l = BD.layers[BD.sel]; if (!l?.src0) return;
  Object.assign(l, l.src0); l.src0 = null; BD.crop = null; BD.erase = null;
  setSrc(l, l.src);
};
function scaleAbout(l, ns, cx, cy) {
  ns = Math.max(0.02, Math.min(8, ns));
  l.x = cx - (cx - l.x) * (ns / l.s); l.y = cy - (cy - l.y) * (ns / l.s); l.s = ns;
}
$('#bdScale').oninput = (e) => {
  const l = BD.layers[BD.sel]; if (!l) return;
  scaleAbout(l, +e.target.value / 100, l.x + (l.bw * l.s) / 2, l.y + (l.bh * l.s) / 2);
  bdDraw();
};
$('#bdFlip').onclick = () => { const l = BD.layers[BD.sel]; if (l) { l.flip = !l.flip; bdDraw(); } };
$('#bdFitW').onclick = () => { const l = BD.layers[BD.sel]; if (!l) return; l.s = BD.w / l.bw; l.x = 0; l.y = (BD.h - l.bh * l.s) / 2; bdDraw(); };
$('#bdCenter').onclick = () => { const l = BD.layers[BD.sel]; if (!l) return; l.x = (BD.w - l.bw * l.s) / 2; l.y = (BD.h - l.bh * l.s) / 2; bdDraw(); };
const reshape = () => {
  const l = BD.layers[BD.sel]; if (!l || (l.kind !== 'shape' && l.kind !== 'body')) return;
  l.fill = $('#bdFill').value; l.line = $('#bdLine').value;
  if (l.kind === 'body') { recolorBody(l); l.recolored = true; }
  else l.src = shapeCanvas(BD.w, BD.h, BD.ins, l.fill, l.line);
  bdLayersUi(); bdDraw();
};
$('#bdFill').oninput = reshape; $('#bdLine').oninput = reshape;
$('#bdShowGuide').onchange = bdDraw; $('#bdShowChar').onchange = bdDraw; $('#bdShowMarks').onchange = bdDraw;
$('#bdStX').oninput = (e) => { BD.st.x = +e.target.value || 0; marksDelta(); bdDraw(); };
$('#bdStY').oninput = (e) => { BD.st.y = +e.target.value || 0; marksDelta(); bdDraw(); };
document.querySelectorAll('[data-bdins]').forEach((i) => (i.oninput = () => { BD.ins[+i.dataset.bdins] = +i.value || 0; marksDelta(); bdDraw(); }));

// ---- 말풍선 고르기 ----
let LIB = null;
let pickColor = 'all';
async function loadLib() {
  if (LIB) return LIB;
  try { LIB = await (await fetch('bubbles/index.json', { cache: 'no-cache' })).json(); } catch { LIB = { colors: [], bubbles: [] }; }
  // 그림을 고쳐 올려도 예전 그림이 남지 않게
  for (const b of LIB.bubbles) for (const k of ['file', 'thumb', 'ex', 'char', 'front', 'sel']) if (typeof b[k] === 'string') b[k] += `?v=${TV}`;
  return LIB;
}
function pickRender() {
  const side = BD.info.side;
  const chips = [{ id: 'all', name: '전체' }, { id: 'orig', name: '원래 색' }, ...LIB.colors];
  $('#pickChips').innerHTML = chips.map((c) => `<button type="button" data-c="${c.id}" class="${c.id === pickColor ? 'on' : ''}">${esc(c.name)}</button>`).join('');
  const list = LIB.bubbles.map((b, i) => ({ b, i })).filter(({ b }) => !b.hidden &&
    (pickColor === 'all' || (pickColor === 'orig' ? b.original : !b.original && b.color === pickColor)));
  // 모든 말풍선을 어느 자리에서나 고를 수 있게: 같은 모양·같은 색은 하나만 보여주고,
  // 지금 자리(내/상대 · 첫/이어지는)에 맞게 만든 것이 있으면 그걸 쓴다
  const norm = (b) => b.shape.replace(/ (핑크|블루|그린|옐로우|화이트|크림)$/, '');
  const g = /02$/.test(BD.slot.stem) ? '2' : '1';
  const VAR = / (핑크|블루|그린|옐로우|화이트|크림)$/;
  const fit = ({ b }) => (b.side === side ? 2 : 0) + (b.group === g ? 1 : 0);
  const best = new Map();
  for (const it of list) {
    const k = `${norm(it.b)}|${it.b.original ? 'orig:' + it.b.shape : it.b.color}`;
    const cur = best.get(k);
    if (!cur || fit(it) > fit(cur)) best.set(k, it);
  }
  const rows = new Map();
  for (const it of best.values()) {
    const k = norm(it.b);
    if (!rows.has(k)) rows.set(k, []);
    rows.get(k).push(it);
  }
  const corder = LIB.colors.map((c) => c.id);
  const rank = ({ b }) => (b.original ? -1 : corder.indexOf(b.color));
  // 지금 템플릿 모양이 맨 위
  const mine = S.tpl.id;
  const keys = [...rows.keys()].sort((x, y) => (rows.get(y).some(({ b }) => b.tid === mine) ? 1 : 0) - (rows.get(x).some(({ b }) => b.tid === mine) ? 1 : 0));
  $('#pickGrid').innerHTML = keys.map((k) => `<div class="pick-row"><p class="pick-name">${esc(k)}</p><div class="pick-line">${rows.get(k).sort((x, y) => rank(x) - rank(y)).map(({ b, i }) =>
    `<button type="button" class="pick" data-i="${i}" title="${esc(k)} · ${esc(b.colorName)}"><span class="im"><img src="${b.thumb || b.file}" alt="" loading="lazy"></span><span class="sub">${esc(b.original ? (b.shape.match(VAR)?.[1] || '원래 색') : b.colorName)}</span></button>`).join('')}</div></div>`).join('')
    || '<p class="muted">이 색의 말풍선이 아직 없어요.</p>';
}
$('#pickChips').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; pickColor = b.dataset.c; pickRender(); });
$('#pickGrid').addEventListener('click', async (e) => {
  const t = e.target.closest('.pick'); if (!t) return;
  const item = LIB.bubbles[+t.dataset.i];
  if (W && BD.inline) { await placeBubble(item); $('#pickDlg').close(); return; }
  const bm = await createImageBitmap(await (await fetch(item.file)).blob());
  const k = S.tpl.scale || 3;
  BD.w = bm.width; BD.h = bm.height;
  BD.st = item.st ? { x: item.st[0], y: item.st[1] } : { x: BD.w / k / 2, y: BD.h / k / 2 };
  BD.ins = [...item.ins];
  marksFresh();
  const fresh = await libLayers(item);
  const keep = BD.layers.filter((l) => l.kind === 'image');
  BD.layers = [...fresh, ...keep];
  BD.sel = 0;
  BD.charGuides = await libGuides(item);
  $('#bdGuideRow').hidden = !BD.charGuides.length;
  $('#bdStX').value = BD.st.x; $('#bdStY').value = BD.st.y;
  document.querySelectorAll('[data-bdins]').forEach((i) => (i.value = BD.ins[+i.dataset.bdins]));
  bdCanvasSize(); bdLayersUi(); bdDraw();
  $('#pickDlg').close();
});
/** 고른 말풍선을 판 위에 올린다. 있던 말풍선은 빼고(하나만), 캐릭터는 그대로. 크기·자리는 직접 맞춘다 */
async function placeBubble(item, ownBitmap = null, name = '') {
  const k = S.tpl.scale || 3;
  let layer;
  if (ownBitmap) {
    layer = { id: ++layerSeq, kind: 'lib', own: true, name: `내 말풍선 · ${name}`, src: ownBitmap, bw: ownBitmap.width, bh: ownBitmap.height, x: 0, y: 0, s: 1, flip: false };
    const iw = ownBitmap.width, ih = ownBitmap.height;
    layer.meta = { st0: { x: iw / 2, y: ih / 2 }, ins0: [ih * 0.15, iw * 0.15, ih * 0.15, iw * 0.15], iw, ih };
  } else {
    [layer] = await libLayers(item);
    layer.item = item;
    layer.meta = bubbleMeta(item, layer.bw, layer.bh, k);
  }
  // 처음 자리: 예시 사진의 말풍선 자리에 맞춰 (크기가 같으면 그대로, 다르면 판 안에 들어가게 아래쪽 가운데)
  const ref = BD.item;
  if (!ownBitmap && item && ref && item.w === BD.w && item.h === BD.h) { layer.x = 0; layer.y = 0; layer.s = 1; }
  else {
    layer.s = Math.min(BD.w / layer.bw, BD.h / layer.bh);
    layer.x = (BD.w - layer.bw * layer.s) / 2; layer.y = BD.h - layer.bh * layer.s;
  }
  const chars = BD.layers.filter((l) => l.kind === 'image');
  const behind = chars.filter((c) => BD.layers.indexOf(c) < BD.layers.findIndex((l) => l.meta));
  BD.layers = [...behind, layer, ...chars.filter((c) => !behind.includes(c))];
  BD.sel = BD.layers.indexOf(layer);
  bdLayersUi(); bdDraw();
}
// 내 말풍선 그림 올리기: 템플릿 말풍선 대신 내 그림을 말풍선으로 쓴다 (캐릭터는 그대로)
$('#bdOwnBubble').onclick = () => {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/png,image/*';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    let bm;
    try { bm = await createImageBitmap(f); } catch { toast('이 그림은 열 수 없어요.'); return; }
    if (W && BD.inline) { await placeBubble(null, await trimTransparent(bm), f.name); return; }
    const k = S.tpl.scale || 3;
    const ow = BD.w, oh = BD.h;
    BD.w = bm.width; BD.h = bm.height;
    // 늘어나는 곳은 가운데, 글자 자리는 둘레 15%씩 비워 두고 시작 (숫자로 고칠 수 있어요)
    BD.st = { x: +(BD.w / k / 2).toFixed(1), y: +(BD.h / k / 2).toFixed(1) };
    const mx = +(BD.w / k * 0.15).toFixed(1), my = +(BD.h / k * 0.15).toFixed(1);
    BD.ins = [my, mx, my, mx];
    marksFresh();
    const chars = BD.layers.filter((l) => l.kind === 'image');
    if (ow && oh) for (const l of chars) { l.x *= BD.w / ow; l.y *= BD.h / oh; }
    const layer = { id: ++layerSeq, kind: 'lib', own: true, name: `내 말풍선 · ${f.name}`, src: bm, bw: bm.width, bh: bm.height, x: 0, y: 0, s: 1, flip: false };
    BD.layers = [layer, ...chars];
    BD.charGuides = [];
    $('#bdGuideRow').hidden = true;
    BD.sel = 0;
    $('#bdStX').value = BD.st.x; $('#bdStY').value = BD.st.y;
    document.querySelectorAll('[data-bdins]').forEach((i) => (i.value = BD.ins[+i.dataset.bdins]));
    bdCanvasSize(); bdLayersUi(); bdDraw();
    toast('내 말풍선을 넣었어요. 글자 자리와 늘어나는 곳은 아래 "숫자로 고치기"에서 맞출 수 있어요.', 5000);
  };
  inp.click();
};
$('#bdPick').onclick = async () => {
  await loadLib();
  pickRender();
  $('#pickDlg').showModal();
};

// 끌어서 옮기기, 휠로 크기
(() => {
  const cv = $('#bdCanvas');
  const pt = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * BD.w / r.width, y: (e.clientY - r.top) * BD.h / r.height }; };
  let drag = null, mdrag = null;
  // 진한 글자 자리·늘어나는 곳 잡기 (선 가까이 누르면 그 선만 움직인다)
  const markHit = (p) => {
    if (!$('#bdShowMarks').checked || !BD.ins) return null;
    const k = S.tpl.scale || 3, tol = 9 * BD.w / cv.getBoundingClientRect().width;
    const [t, l, b, r] = BD.ins;
    const x0 = l * k, y0 = t * k, x1 = BD.w - r * k, y1 = BD.h - b * k;
    const sx = BD.st.x * k, sy = BD.st.y * k;
    if (Math.abs(p.x - sx) < tol * 1.3 && Math.abs(p.y - sy) < tol * 1.3) return 'st';
    const inY = p.y > y0 - tol && p.y < y1 + tol, inX = p.x > x0 - tol && p.x < x1 + tol;
    // 꼭짓점: 두 변을 같이 (대각선으로)
    const nx0 = Math.abs(p.x - x0) < tol, nx1 = Math.abs(p.x - x1) < tol, ny0 = Math.abs(p.y - y0) < tol, ny1 = Math.abs(p.y - y1) < tol;
    if (nx0 && ny0) return 'i0,i1';
    if (nx1 && ny0) return 'i0,i3';
    if (nx0 && ny1) return 'i2,i1';
    if (nx1 && ny1) return 'i2,i3';
    if (inX && Math.abs(p.y - y0) < tol) return 'i0';
    if (inX && Math.abs(p.y - y1) < tol) return 'i2';
    if (inY && Math.abs(p.x - x0) < tol) return 'i1';
    if (inY && Math.abs(p.x - x1) < tol) return 'i3';
    if (Math.abs(p.x - sx) < tol) return 'sx';
    if (Math.abs(p.y - sy) < tol) return 'sy';
    // 네모 안쪽을 잡으면 글자 칸 전체가 그대로 옮겨진다
    if (p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1) return 'box';
    return null;
  };
  const CUR = { 'i0,i1': 'nwse-resize', 'i2,i3': 'nwse-resize', 'i0,i3': 'nesw-resize', 'i2,i1': 'nesw-resize', box: 'move', st: 'move', sx: 'ew-resize', sy: 'ns-resize', i0: 'ns-resize', i2: 'ns-resize', i1: 'ew-resize', i3: 'ew-resize' };
  cv.addEventListener('pointermove', (e) => {
    if (drag || mdrag || cdrag || rdrag) return;
    const p = pt(e);
    if (BD.erase) { cv.style.cursor = 'crosshair'; return; }
    if (BD.crop) { cv.style.cursor = 'move'; return; }
    cv.style.cursor = CUR[markHit(p)] || '';
  });
  const tolPx = () => 10 * BD.w / cv.getBoundingClientRect().width;
  let cdrag = null, rdrag = null;
  cv.onpointerdown = (e) => {
    const p = pt(e);
    if (BD.crop) {
      const c = BD.crop, t = tolPx(), names = ['nw', 'n', 'ne', 'w', 'e', 'sw', 's', 'se'];
      const i = cropPts(c).findIndex(([x, y]) => Math.abs(p.x - x) < t && Math.abs(p.y - y) < t);
      const inside = p.x > c.x0 && p.x < c.x1 && p.y > c.y0 && p.y < c.y1;
      if (i < 0 && !inside) return;
      cdrag = { h: i < 0 ? 'move' : names[i], p, c: { ...c } };
      cv.setPointerCapture(e.pointerId); return;
    }
    if (BD.erase) {
      const l = BD.layers[BD.sel]; if (!l) return;
      const q = toLocal(l, p), x = Math.floor(q.x), y = Math.floor(q.y);
      if (x < 0 || y < 0 || x >= l.bw || y >= l.bh) return;
      const before = srcCanvas(l); BD.erase.undo.push(before);
      const c = srcCanvas(l); floodClear(c, [[x, y]], +$('#bdTol').value); setSrc(l, c);
      return;
    }
    const mh = markHit(p);
    if (mh) {
      mdrag = { h: mh, p, st: { ...BD.st }, ins: [...BD.ins] };
      cv.setPointerCapture(e.pointerId);
      return;
    }
    let hit = -1;
    for (let i = BD.layers.length - 1; i >= 0; i--) {
      const l = BD.layers[i];
      if (p.x >= l.x && p.y >= l.y && p.x <= l.x + l.bw * l.s && p.y <= l.y + l.bh * l.s) { hit = i; break; }
    }
    if (hit < 0 && BD.layers[BD.sel]) hit = BD.sel;
    if (hit < 0) return;
    if (hit !== BD.sel) { BD.sel = hit; bdLayersUi(); }
    const l = BD.layers[hit];
    drag = { p, x: l.x, y: l.y };
    cv.setPointerCapture(e.pointerId);
    bdDraw();
  };
  cv.onpointermove = (e) => {
    if (cdrag) {
      const p = pt(e), dx = p.x - cdrag.p.x, dy = p.y - cdrag.p.y, c0 = cdrag.c, c = { ...c0 }, h = cdrag.h;
      if (h === 'move') { c.x0 += dx; c.x1 += dx; c.y0 += dy; c.y1 += dy; }
      if (h.includes('w')) c.x0 = Math.min(c0.x0 + dx, c0.x1 - 4);
      if (h.includes('e')) c.x1 = Math.max(c0.x1 + dx, c0.x0 + 4);
      if (h.includes('n')) c.y0 = Math.min(c0.y0 + dy, c0.y1 - 4);
      if (h.includes('s')) c.y1 = Math.max(c0.y1 + dy, c0.y0 + 4);
      BD.crop = c; bdDraw(); return;
    }
    if (rdrag) {
      const p = pt(e), r = rdrag, l = r.l;
      const d = Math.hypot(p.x - r.ox, p.y - r.oy);
      const ns = Math.max(0.02, Math.min(8, r.s0 * d / Math.max(1, r.d0)));
      // 반대쪽 모서리는 그대로 두고 키우고 줄인다
      const w = l.bw * ns, h2 = l.bh * ns;
      l.s = ns; l.x = r.i % 2 ? r.ox : r.ox - w; l.y = r.i > 1 ? r.oy : r.oy - h2;
      bdDraw(); return;
    }
    if (mdrag) {
      const k = S.tpl.scale || 3, p = pt(e), h = mdrag.h;
      const dx = (p.x - mdrag.p.x) / k, dy = (p.y - mdrag.p.y) / k, W3 = BD.w / k, H3 = BD.h / k;
      const r2 = (v) => +v.toFixed(1);
      if (h === 'st' || h === 'sx') BD.st.x = r2(Math.min(W3 - 1, Math.max(1, mdrag.st.x + dx)));
      if (h === 'st' || h === 'sy') BD.st.y = r2(Math.min(H3 - 1, Math.max(1, mdrag.st.y + dy)));
      if (h[0] === 'i' || h === 'box') {
        const ins = [...mdrag.ins];
        const hs = h.split(',');
        if (hs.includes('i0')) ins[0] = Math.max(0, Math.min(ins[0] + dy, H3 - ins[2] - 4));
        if (hs.includes('i2')) ins[2] = Math.max(0, Math.min(ins[2] - dy, H3 - ins[0] - 4));
        if (hs.includes('i1')) ins[1] = Math.max(0, Math.min(ins[1] + dx, W3 - ins[3] - 4));
        if (hs.includes('i3')) ins[3] = Math.max(0, Math.min(ins[3] - dx, W3 - ins[1] - 4));
        if (h === 'box') {
          const mx = Math.max(-ins[1], Math.min(dx, ins[3])), my = Math.max(-ins[0], Math.min(dy, ins[2]));
          ins[1] += mx; ins[3] -= mx; ins[0] += my; ins[2] -= my;
        }
        BD.ins = ins.map(r2);
      }
      marksDelta(); marksInputs(); bdDraw();
      return;
    }
    if (!drag) return;
    const p = pt(e); const l = BD.layers[BD.sel];
    l.x = drag.x + (p.x - drag.p.x); l.y = drag.y + (p.y - drag.p.y);
    bdDraw();
  };
  cv.onpointerup = cv.onpointercancel = () => { drag = null; mdrag = null; cdrag = null; rdrag = null; };
  cv.addEventListener('wheel', (e) => {
    const l = BD.layers[BD.sel]; if (!l) return;
    e.preventDefault();
    const p = pt(e);
    scaleAbout(l, l.s * Math.exp(-e.deltaY * 0.0015), p.x, p.y);
    bdDraw();
  }, { passive: false });
  $('#bubbleDlg').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); return; }
    if (e.target.tagName === 'INPUT') return;
    const l = BD.layers[BD.sel]; if (!l) return;
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d) return;
    e.preventDefault();
    const n = e.shiftKey ? 10 : 1;
    l.x += d[0] * n; l.y += d[1] * n; bdDraw();
  });
})();

async function bdApply(quiet = false) {
  syncBubble();
  const { slot, info } = BD;
  const comp = bdComposite();
  const png = await canvasToPng(comp);
  // 눌렀을 때 그림: 말풍선 그림에 '눌렀을 때' 판이 따로 있으면 그걸로 바꿔 끼워 만든다
  let selComp = comp, selPng = png;
  const bodyL = BD.layers.find((l) => (l.kind === 'body' || l.kind === 'lib') && l.sel && !l.recolored);
  if (bodyL) {
    const sb = await createImageBitmap(await (await fetch(bodyL.sel)).blob());
    const keep = bodyL.src; bodyL.src = sb;
    selComp = bdComposite(); bodyL.src = keep;
    selPng = await canvasToPng(selComp);
  }
  const selPath = info.selDecl && findPath(info.selDecl.file);
  const put = (p, data) => {
    const old = S.replaced.get(p);
    if (old) URL.revokeObjectURL(old.url);
    S.replaced.set(p, { png: data, url: URL.createObjectURL(new Blob([data], { type: 'image/png' })) });
  };
  put(slot.path, png);
  if (selPath && selPath !== slot.path) put(selPath, selPng);
  S.sources.set(slot.stem, { bitmap: comp, fit: 'contain' });
  S.sources.set(slot.stem + 'Selected', { bitmap: selComp, fit: 'contain' });
  const r = (n) => +(+n).toFixed(2);
  for (const d of [info.imgDecl, info.selDecl]) if (d) S.edits.set(d.id, imageValue(d, d.file, `${r(BD.st.x)}px ${r(BD.st.y)}px`));
  if (info.insDecl) S.edits.set(info.insDecl.id, BD.ins.map((n) => `${r(n)}px`).join(' '));
  S.compose.set(slot.stem, { layers: BD.layers.map((l) => ({ ...l })), charGuides: BD.charGuides, item: BD.item, w: BD.w, h: BD.h, st: { ...BD.st }, ins: [...BD.ins], ref: BD.ref, dSt: BD.dSt, dIns: BD.dIns });
  if (quiet) return;
  renderPanel(); renderPreview();
  toast('말풍선을 적용했어요.');
}


// ---------------- 색 고치기 (색표) ----------------
/** 지금 색. 투명도가 따로 적힌 항목이면 그 값을 투명도로 */
function colorOf(d) {
  const c = parseColor(val(d)) || { r: 255, g: 255, b: 255, a: 1, fmt: 'hex', empty: true };
  const pa = alphaPartner(S.decls, d);
  if (pa && val(pa).trim() !== '') c.a = Math.max(0, Math.min(1, +val(pa)));
  return c;
}
const checker = 'repeating-conic-gradient(#ddd 0 25%, #fff 0 50%) 0 0/10px 10px';
const swatchBg = (c) => (c.empty ? checker : `linear-gradient(${toCss(c)}, ${toCss(c)}), ${checker}`);

function colorRow(d) {
  const c = colorOf(d);
  const edited = S.edits.has(d.id) || (alphaPartner(S.decls, d) && S.edits.has(alphaPartner(S.decls, d).id));
  const note = edited ? '<span class="edited">바꿈</span>' : c.empty ? '비어 있음' : c.a < 1 ? `투명도 ${Math.round((1 - c.a) * 100)}%` : '';
  return `<div class="slot" data-id="${esc(d.id)}">
    <button class="swatch" data-act="chart" style="background:${swatchBg(c)}" title="색표 열기"></button>
    <div class="info"><div class="t">${esc(colorLabel(d))}</div><div class="s">${note}</div></div>
    <div class="acts"><input class="hex" value="${esc(c.empty ? '' : val(d))}" placeholder="#FFFFFF" spellcheck="false">
    ${edited ? '<button class="btn-s" data-act="undoColor" title="원래대로">↺</button>' : ''}</div>
  </div>`;
}

/** 색을 CSS에 쓴다. 원래 적힌 형식(#, rgba, # 8자리, 따로 적힌 투명도)을 따른다 */
function setColor(d, c, rerender = true) {
  const orig = parseColor(d.value);
  const pa = alphaPartner(S.decls, d);
  const a = Math.round(c.a * 100) / 100;
  let v;
  if (pa) {
    v = orig && orig.fmt === 'rgba' ? formatColor({ ...c, a: 1, fmt: 'rgba' }) : formatColor({ ...c, fmt: 'hex', upper: orig ? orig.upper : true });
    S.edits.set(pa.id, String(a));
  } else if (a < 1) {
    v = orig && orig.fmt === 'hex8' ? formatColor({ ...c, a, fmt: 'hex8', upper: orig.upper }) : formatColor({ ...c, a, fmt: 'rgba' });
  } else {
    v = orig && orig.fmt === 'rgba' ? formatColor({ ...c, a: 1, fmt: 'rgba' }) : formatColor({ ...c, a: 1, fmt: 'hex', upper: orig ? orig.upper : true });
  }
  S.edits.set(d.id, v);
  renderPreview();
  if (rerender) {
    const row = document.querySelector(`#panelBody .slot[data-id="${CSS.escape(d.id)}"]`);
    if (row) row.outerHTML = colorRow(d);
  }
}

// 색표: 색 12가지 × 밝기 7단계 + 회색 줄
const HUES = [0, 15, 30, 45, 60, 90, 140, 175, 200, 220, 260, 300];
const LIGHT = [94, 86, 76, 64, 52, 40, 28];
function hsl2rgb(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: Math.round(f(0) * 255), g: Math.round(f(8) * 255), b: Math.round(f(4) * 255) };
}
const PALETTE = [
  ...LIGHT.map((l) => HUES.map((h) => hsl2rgb(h, l > 80 ? 70 : l > 60 ? 60 : 55, l))),
  [100, 92, 84, 74, 62, 50, 40, 30, 22, 14, 8, 0].map((l) => hsl2rgb(0, 0, l)),
];
let recent = [];
let chartDecl = null, chartColor = null, chartStart = null;

function swatchBtn(c, extra = '') {
  return `<button type="button" class="cs" data-c="${c.r},${c.g},${c.b}" style="background:${toCss({ ...c, a: 1 })}" title="${toPicker(c).toUpperCase()}"${extra}></button>`;
}
function themeColors() {
  const seen = new Map();
  for (const d of S.decls) if (d.kind === 'color') { const c = parseColor(val(d)); if (c) seen.set(toPicker(c), c); }
  return [...seen.values()];
}
function chartRender() {
  const c = chartColor;
  $('#ccNow').style.background = swatchBg(c);
  $('#ccHex').value = toPicker(c).toUpperCase();
  $('#ccPick').value = toPicker(c);
  $('#ccAlpha').value = Math.round((1 - c.a) * 100);
  $('#ccAlphaVal').textContent = `${Math.round((1 - c.a) * 100)}%`;
  const cur = toPicker(c);
  document.querySelectorAll('#colorDlg .cs').forEach((b) => b.classList.toggle('on', toPicker(parseColor(`rgb(${b.dataset.c})`)) === cur));
}
function openChart(d) {
  chartDecl = d;
  chartStart = colorOf(d);
  chartColor = { ...chartStart, empty: false };
  $('#ccTitle').textContent = colorLabel(d);
  $('#ccTheme').innerHTML = themeColors().map((c) => swatchBtn(c)).join('');
  $('#ccGrid').innerHTML = PALETTE.map((row) => `<div class="cc-row">${row.map((c) => swatchBtn(c)).join('')}</div>`).join('');
  $('#ccRecentWrap').hidden = !recent.length;
  $('#ccRecent').innerHTML = recent.map((c) => swatchBtn(c)).join('');
  chartRender();
  const dlg = $('#colorDlg');
  dlg.onclose = () => {
    if (dlg.returnValue === 'reset') {
      S.edits.delete(d.id);
      const pa = alphaPartner(S.decls, d);
      if (pa) S.edits.delete(pa.id);
      renderPreview();
    } else if (!chartColor.empty) {
      const key = toPicker(chartColor);
      recent = [chartColor, ...recent.filter((x) => toPicker(x) !== key)].slice(0, 12);
    }
    renderPanel();
  };
  dlg.returnValue = '';
  dlg.showModal();
}
function chartSet(c) {
  chartColor = { ...chartColor, ...c, empty: false };
  setColor(chartDecl, chartColor, false);
  chartRender();
}
$('#colorDlg').addEventListener('click', (e) => {
  const b = e.target.closest('.cs');
  if (!b) return;
  const [r, g, bl] = b.dataset.c.split(',').map(Number);
  chartSet({ r, g, b: bl, a: chartColor.a === 0 ? 1 : chartColor.a });
});
$('#ccPick').oninput = (e) => { const c = parseColor(e.target.value); chartSet({ r: c.r, g: c.g, b: c.b }); };
$('#ccHex').oninput = (e) => { const c = parseColor(e.target.value.trim()); if (c) chartSet({ r: c.r, g: c.g, b: c.b, ...(c.fmt === 'hex8' ? { a: c.a } : {}) }); };
$('#ccAlpha').oninput = (e) => chartSet({ a: 1 - +e.target.value / 100 });
$('#colorDlg').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); });

// ---------------- 완성 ----------------
$('#finishBtn').onclick = () => {
  const dlg = $('#finishDlg');
  const hasAnd = !!(S.tpl.androidUrl || S.tpl.androidBytes);
  const andPick = $('#andPick');
  andPick.classList.toggle('off', !hasAnd);
  andPick.querySelector('input').disabled = !hasAnd;
  if (!hasAnd) dlg.querySelector('input[value=ios]').checked = true;
  $('#themeName').value ||= `나만의 ${manifestValue(S.decls, '-kakaotalk-theme-name') || S.tpl.name}`.slice(0, 30);
  const note = () => {
    const os = dlg.querySelector('input[name=os]:checked').value;
    $('#finishNote').textContent = os === 'ios'
      ? '받은 .ktheme 파일을 아이폰 파일 앱에서 열고 카카오톡으로 공유하면 적용돼요.'
      : hasAnd ? '갤럭시용에는 바꾼 사진이 들어가요. 색과 테마 이름은 아직 템플릿 그대로예요. 받은 .apk를 설치한 뒤 카카오톡 설정 › 테마에서 골라요.'
        : '이 템플릿은 아직 갤럭시 파일이 없어요.';
  };
  dlg.querySelectorAll('input[name=os]').forEach((r) => (r.onchange = note));
  note();
  dlg.returnValue = '';
  dlg.onclose = async () => {
    if (dlg.returnValue !== 'ok') return;
    const name = $('#themeName').value.trim();
    const author = $('#themeAuthor').value.trim();
    const os = dlg.querySelector('input[name=os]:checked').value;
    try {
      if (os === 'ios') await exportIos(name, author);
      else await exportAndroid(name, author);
    } catch (err) { console.error(err); toast('만들지 못했어요: ' + err.message, 5000); }
  };
  dlg.showModal();
};

function setManifest(edits, prop, value) {
  const d = S.decls.find((x) => /^ManifestStyle/.test(x.selector) && x.prop === prop);
  if (!d) return;
  const q = d.value.trim().startsWith('"') ? '"' : "'";
  edits.set(d.id, `${q}${value.replace(/['"\\;{}]/g, '')}${q}`);
}

async function shortHash(s) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return Array.from(h.subarray(0, 4), (b) => b.toString(16).padStart(2, '0')).join('');
}

// 내보내기 전에 CSS 실수를 바로잡는다: 빈 색, ##색, 그림 이름의 @3x, 파일에 없는 그림
function fixCss(css) {
  const have = new Set([...S.files.keys()].map((p) => p.split('/').pop().replace(/(@\dx)?\.\w+$/, '')));
  css = css.replace(/^([ \t]*)(background-color|-ios-[\w-]*color)\s*:\s*;/gm, (m, sp, prop) => (prop === 'background-color' ? `${sp}background-color: #ffffff;` : ''));
  css = css.replace(/##([0-9a-fA-F]{3,8})/g, '#$1');
  css = css.replace(/'([\w-]+)@\dx\.png'/g, "'$1.png'");
  return css.split('\n').map((line) => {
    const m = line.match(/'([\w-]+)\.png'/);
    if (!m || have.has(m[1])) return line;
    // 잠금화면 동그라미: 1~4번 그림이 없으면 기본 그림으로
    const base = m[1].replace(/\d+$/, '');
    if (base !== m[1] && have.has(base)) return line.replace(`'${m[1]}.png'`, `'${base}.png'`);
    return null; // 없는 그림을 가리키는 줄은 뺀다
  }).filter((l) => l !== null).join('\n');
}

export async function buildIos(name, author) {
  const edits = new Map(S.edits);
  setManifest(edits, '-kakaotalk-theme-name', name);
  setManifest(edits, '-kakaotalk-author-name', author);
  // 같은 테마 아이디끼리는 서로 덮어쓰므로, 만든 사람·이름마다 새 아이디를 준다
  let oldId = manifestValue(S.decls, '-kakaotalk-theme-id') || 'com.katalkmaker.theme';
  if (!/^[A-Za-z0-9._-]+$/.test(oldId)) oldId = 'com.katalkmaker.theme'; // 한글 등이 섞인 아이디는 설치가 안 될 수 있다
  setManifest(edits, '-kakaotalk-theme-id', `${oldId.replace(/\.km[0-9a-f]{8}$/, '')}.km${await shortHash(name + '|' + author)}`);
  const css = fixCss(writeCss(S.css, S.decls, edits));
  const out = [];
  for (const [path, data] of S.files) {
    let d = data;
    if (path === S.cssPath) d = new TextEncoder().encode(css);
    else if (S.replaced.has(path)) d = S.replaced.get(path).png;
    out.push(await makeEntry(path, d));
  }
  return writeZip(out).bytes;
}

async function exportIos(name, author) {
  toast('아이폰 테마를 만드는 중…');
  await download(await buildIos(name, author), `${safeName(name)}.ktheme`, 'application/octet-stream');
}

async function exportAndroid(name, author) {
  toast('갤럭시 테마를 만드는 중… 조금 걸려요', 8000);
  const tpl = S.tpl.androidBytes || new Uint8Array(await (await fetch(S.tpl.androidUrl)).arrayBuffer());
  const { bytes, report } = await bakeApk(tpl, S.sources, { seed: `${S.tpl.id}|${name}|${author}` });
  await download(bytes, `${safeName(name)}.apk`, 'application/vnd.android.package-archive');
  console.info('갤럭시 굽기 결과', report);
  const miss = report.missing.length ? ` (갤럭시에 자리가 없어 빠진 그림 ${report.missing.length}개)` : '';
  toast(`갤럭시 테마 파일을 받았어요. 바꾼 그림 ${report.replaced.length}개${miss}`, 5000);
}

const safeName = (s) => s.replace(/[\\/:*?"<>|]/g, '').trim() || 'theme';
async function download(bytes, filename, type) {
  // claude.ai 페이지 안에서는 downloads 기능으로 저장한다. 거기서는 .ktheme·.apk를 받을 수 없어 끝에 .zip을 붙인다
  const dl = window.claude && (await Promise.race([window.claude.use('downloads'), new Promise((r) => setTimeout(() => r(null), 3000))]));
  if (dl) {
    try {
      await dl.save({ filename, data: new Blob([bytes]) });
      return;
    } catch (e) {
      if (e && e.code === 'rejected_extension') {
        try {
          await dl.save({ filename: filename + '.zip', data: new Blob([bytes]) });
          toast('여기서는 .zip이 붙어서 받아져요. 파일 앱에서 이름 끝의 .zip을 지우면 바로 쓸 수 있어요.', 7000);
        } catch (e2) { if (e2 && e2.code !== 'declined') toast('파일을 저장하지 못했어요.'); }
        return;
      }
      if (e && e.code === 'declined') return;
    }
  }
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// 시험용 손잡이
window.__km = { get S() { return S; }, buildIos, openTheme };

// ================= 4단계 만들기 =================
let wzView = 'chat';
let wzStep = 1;
// W: 2~3단계에서 고른 것. 바뀔 때마다 말풍선을 처음부터 다시 만든다
let W = null;
function resetWizard() {
  W = { color: 'orig', bg: 'orig' };
  wzSide = 'chatroomBubbleSend01';
  $('#wzName').value = `나만의 ${S.tpl.name}`.slice(0, 30);
}
const bubbleSlots = () => S.slots.filter((x) => x.bubble);
const libItem = (slot, color) => {
  if (!LIB) return null;
  const info = bubbleInfo(slot.stem);
  const g = /02$/.test(slot.stem) ? '2' : '1';
  const all = LIB.bubbles.filter((b) => b.tid === S.tpl.id && b.side === info.side && b.group === g);
  return all.find((b) => (color === 'orig' ? b.original : !b.original && b.color === color)) || all.find((b) => b.original);
};
const hasCharSlot = () => bubbleSlots().some((x) => libItem(x, 'orig')?.char);

function goWiz(n) {
  if (n > 1 && !S) return;
  wzStep = n;
  document.querySelectorAll('.wz-page').forEach((p) => (p.hidden = +p.dataset.p !== n));
  document.querySelectorAll('#wzSteps button').forEach((b) => {
    const k = +b.dataset.s;
    b.classList.toggle('on', k === n);
    b.classList.toggle('done', k < n);
    b.disabled = k > 1 && !S;
  });
  if (n !== 2) unmountComposer();
  if (n === 2) {
    $('#wzCharDesc').textContent = hasCharSlot()
      ? '흐리게 깔린 예시 사진을 보고 "말풍선 고르기"로 말풍선을, "캐릭터 올리기"로 캐릭터를 올린 뒤 끌어서 크기와 자리를 맞춰 주세요. 예시 사진은 테마에 들어가지 않아요.'
      : '흐리게 깔린 예시 사진을 보고 "말풍선 고르기"로 말풍선을 올려 크기와 자리를 맞춰 주세요. 캐릭터도 원하면 올릴 수 있어요.';
    wzQueue(enterCharStep);
  }
  if (n === 3) {
    renderColorChoices();
    $('#wzPanelHost').appendChild($('#panelBody'));
    tab = document.querySelector('#wzAreas button.on')?.dataset.g || 'chat';
    renderPanel();
  }
  if (n === 4) {
    const hasAnd = !!(S.tpl.androidUrl || S.tpl.androidBytes);
    $('#wzAnd').disabled = !hasAnd;
    $('#wzOsNote').textContent = hasAnd ? '' : '이 모양은 아직 갤럭시 파일이 준비되지 않았어요. 아이폰용만 받을 수 있어요.';
  }
  if (n > 1) renderPreview();
  window.scrollTo(0, 0);
}
$('#wzSteps').onclick = (e) => { const b = e.target.closest('button'); if (b && !b.disabled) goWiz(+b.dataset.s); };
$('#wiz').addEventListener('click', async (e) => {
  const g = e.target.closest('[data-go]');
  if (g && wzStep === 2) { clearTimeout(BD.t); await bdApply(true); }
  if (g) goWiz(+g.dataset.go);
  const v = e.target.closest('.wz-pv-tabs button');
  if (v) { wzView = v.dataset.v; renderPreview(); }
});

// ---- 2단계: 캐릭터 (말풍선 만들기 창을 이 자리에 펼쳐 놓고 직접 맞춘다) ----
const boxCache = new Map();
async function alphaBox(urls) {
  const key = urls.join('|');
  if (boxCache.has(key)) return boxCache.get(key);
  let box = null;
  for (const u of urls) {
    const bm = await createImageBitmap(await (await fetch(u)).blob());
    const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
    const g = c.getContext('2d'); g.drawImage(bm, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      if (d[(y * c.width + x) * 4 + 3] < 30) continue;
      if (!box) box = { x0: x, y0: y, x1: x, y1: y };
      else { box.x0 = Math.min(box.x0, x); box.y0 = Math.min(box.y0, y); box.x1 = Math.max(box.x1, x); box.y1 = Math.max(box.y1, y); }
    }
  }
  boxCache.set(key, box || { x0: 0, y0: 0, x1: 1, y1: 1 });
  return boxCache.get(key);
}
// 사진 둘레의 투명한 여백을 잘라 낸다
async function trimTransparent(bm) {
  const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height;
  const g = c.getContext('2d'); g.drawImage(bm, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data;
  let x0 = c.width, y0 = c.height, x1 = -1, y1 = -1;
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    if (d[(y * c.width + x) * 4 + 3] < 12) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  if (x1 < 0 || (x0 === 0 && y0 === 0 && x1 === c.width - 1 && y1 === c.height - 1)) return bm;
  return createImageBitmap(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}

const userLayers = (stem) => (S.compose.get(stem)?.layers || []).filter((l) => l.kind === 'image' || l.own);
/** 말풍선 하나를 고른 색의 말풍선 그림 + 사용자가 올린 그림으로 다시 만든다 (예시 캐릭터는 넣지 않는다) */
async function buildSlot(slot) {
  const item = libItem(slot, W.color);
  if (!item) return;
  const keep = userLayers(slot.stem);
  const saved = S.compose.get(slot.stem);
  const bm = await createImageBitmap(await (await fetch(item.file)).blob());
  const k = S.tpl.scale || 3;
  BD.slot = slot; BD.info = bubbleInfo(slot.stem); BD.w = bm.width; BD.h = bm.height;
  BD.st = item.st ? { x: item.st[0], y: item.st[1] } : { x: BD.w / k / 2, y: BD.h / k / 2 };
  BD.ins = [...item.ins];
  marksFresh();
  const hasOwn = keep.some((l) => l.own);
  const body = hasOwn ? [] : await libLayers(item);
  for (const l of body) { l.item = item; l.meta = bubbleMeta(item, l.bw, l.bh, k); }
  // 원래 순서 유지: 말풍선보다 뒤에 있던 그림은 뒤에
  const bi = saved ? saved.layers.findIndex((l) => l.kind === 'body' || l.kind === 'lib') : -1;
  const before = bi > 0 ? saved.layers.slice(0, bi).filter((l) => keep.includes(l)) : [];
  BD.layers = [...before, ...body, ...keep.filter((l) => !before.includes(l))];
  if (hasOwn && saved) { BD.w = saved.w || BD.w; BD.h = saved.h || BD.h; BD.st = saved.st || BD.st; BD.ins = saved.ins || BD.ins; marksFresh(saved); }
  BD.charGuides = await libGuides(item);
  BD.item = item;
  BD.sel = -1;
  await bdApply(true);
}

/** 고른 말풍선은 자리·크기 그대로 두고 색만 바꾼다 */
async function recolorSlot(slot) {
  const saved = S.compose.get(slot.stem);
  if (!saved) return;
  BD.slot = slot; BD.info = bubbleInfo(slot.stem);
  BD.w = saved.w; BD.h = saved.h; BD.st = { ...saved.st }; BD.ins = [...saved.ins]; marksFresh(saved);
  BD.layers = saved.layers.map((l) => ({ ...l }));
  BD.item = saved.item; BD.charGuides = saved.charGuides || [];
  const l = BD.layers.find((x) => x.item && !x.own);
  if (l) {
    const it = l.item;
    const v = LIB.bubbles.find((b) => b.tid === it.tid && b.side === it.side && b.group === it.group && (W.color === 'orig' ? b.original : !b.original && b.color === W.color));
    if (v) { const [nb] = await libLayers(v); Object.assign(l, { src: nb.src, base: nb.base, fill0: nb.fill0, line0: nb.line0, fill: nb.fill, line: nb.line, kind: nb.kind, sel: nb.sel, item: v, recolored: false }); }
  }
  BD.sel = -1;
  await bdApply(true);
}
const hasBubble = (stem) => (S.compose.get(stem)?.layers || []).some((l) => l.meta || l.kind === 'body' || l.kind === 'lib');

let wzBusy = Promise.resolve();
const wzQueue = (fn) => (wzBusy = wzBusy.then(fn).catch((err) => { console.error(err); toast('말풍선을 만들지 못했어요: ' + err.message, 4000); }));
const BD_FORM = document.querySelector('#bubbleDlg form');
let wzSide = 'chatroomBubbleSend01';

async function enterCharStep() {
  await loadLib();
  // 템플릿에 그려져 있던 예시 캐릭터는 실제 말풍선에서 빼고, 편집 화면에서만 흐리게 보여 준다
  for (const slot of bubbleSlots()) {
    if (S.compose.has(slot.stem)) continue;
    await composerCore(slot); await bdApply(true);
  }
  await mountSide(wzSide);
  renderPreview();
}
async function mountSide(stem) {
  BD.crop = null; BD.erase = null;
  wzSide = stem;
  document.querySelectorAll('#wzSides button').forEach((b) => b.classList.toggle('on', b.dataset.stem === stem));
  const slot = bubbleSlots().find((x) => x.stem === stem) || bubbleSlots()[0];
  const form = BD_FORM;
  if (form.parentElement !== $('#wzComposer')) $('#wzComposer').appendChild(form);
  form.classList.add('inline');
  BD.inline = false;
  await composerCore(slot);
  BD.inline = true;
  const other = stem.includes('Send') ? 'chatroomBubbleSend01' : 'chatroomBubbleReceive01';
  $('#wzCopySide').hidden = !(stem.includes('Receive') && (S.compose.get(stem.replace('Receive', 'Send'))?.layers || []).length > 0);
}
function unmountComposer() {
  if (!BD.inline) return;
  clearTimeout(BD.t);
  BD.inline = false;
  wzQueue(() => bdApply(true).then(renderPreview));
  const form = BD_FORM;
  form.classList.remove('inline');
  $('#bubbleDlg').appendChild(form);
}
$('#wzSides').onclick = async (e) => {
  const b = e.target.closest('button'); if (!b || b.dataset.stem === wzSide) return;
  clearTimeout(BD.t); await bdApply(true);
  await mountSide(b.dataset.stem);
};
// 상대 말풍선: 내 말풍선에 올린 캐릭터를 좌우 뒤집어 같은 자리에
$('#wzCopySide').onclick = async () => {
  // 같은 종류(첫/이어지는)의 내 말풍선을 통째로(말풍선+캐릭터) 좌우 뒤집어 가져온다
  const from = S.compose.get(wzSide.replace('Receive', 'Send'));
  const src = (from?.layers || []).filter((l) => l.kind === 'image' || l.meta);
  const fw = from?.w || BD.w;
  BD.layers = BD.layers.filter((l) => !l.meta && !(src.some((x) => x.meta) && (l.kind === 'lib' || l.kind === 'body')));
  for (const l of src) {
    const c = { ...l, id: ++layerSeq, flip: !l.flip, metaKey: null };
    c.x = fw - (l.x + l.bw * l.s) + (BD.w - fw);
    BD.layers.push(c);
  }
  BD.sel = BD.layers.findIndex((l) => l.kind === 'image');
  $('#wzCopySide').hidden = true;
  bdLayersUi(); bdDraw();
};

// ---- 3단계: 색 ----
const BG_COLORS = [['orig', '원래대로', ''], ['#ffffff', '하양', '#ffffff'], ['#f6f1e9', '크림', '#f6f1e9'], ['#f8eef1', '연분홍', '#f8eef1'],
  ['#eef4ea', '연두', '#eef4ea'], ['#edf2f8', '하늘', '#edf2f8'], ['#efecf6', '연보라', '#efecf6'], ['#1f2230', '다크 모드', '#1f2230']];
function renderColorChoices() {
  const avail = new Set(LIB.bubbles.filter((b) => b.tid === S.tpl.id && !b.original).map((b) => b.color));
  const send1 = bubbleSlots().find((x) => /Send01$/.test(x.stem)) || bubbleSlots()[0];
  const opts = [{ id: 'orig', name: '원래 색', file: libItem(send1, 'orig')?.thumb || libItem(send1, 'orig')?.file }, ...LIB.colors.filter((c) => avail.has(c.id))
    .map((c) => ({ ...c, file: LIB.bubbles.find((b) => b.tid === S.tpl.id && !b.original && b.color === c.id && b.group === '1' && b.side === 'Send')?.thumb }))];
  $('#wzBubbleColors').innerHTML = opts.map((o) => `<button type="button" data-c="${o.id}" class="${W.color === o.id ? 'on' : ''}">
    <span class="im">${o.file ? `<img src="${o.file}" alt="">` : ''}</span><span>${esc(o.name)}</span></button>`).join('')
    || '<p class="muted small">이 모양은 색을 바꿀 수 없어요.</p>';
  $('#wzBgColors').innerHTML = BG_COLORS.map(([id, name, c]) => `<button type="button" data-bg="${id}" class="${W.bg === id ? 'on' : ''}">
    <span class="dot" style="${c ? `background:${c}` : 'background:linear-gradient(135deg,#fff 45%,#d33 46%,#d33 54%,#fff 55%)'}"></span><span>${name}</span></button>`).join('');
}
$('#wzBubbleColors').onclick = async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  W.color = b.dataset.c; renderColorChoices();
  await wzQueue(async () => {
    // 그림을 먼저 한꺼번에 받아 두면 빠르다
    await Promise.all(bubbleSlots().map((x) => libItem(x, W.color)).filter(Boolean).map((it) => fetch(it.file).then((r) => r.blob())));
    for (const slot of bubbleSlots()) { if (S.compose.has(slot.stem)) await recolorSlot(slot); else await buildSlot(slot); }
    for (const side of ['Send', 'Receive']) {
      const d = getDecl(`MessageCellStyle-${side}`, '-ios-text-color');
      if (!d) continue;
      if (W.color === 'black') setColor(d, { r: 255, g: 255, b: 255, a: 1 }, false); else S.edits.delete(d.id);
    }
  });
  renderPreview();
};
const BG_IMGS = [['BackgroundStyle-ChatRoom', '-ios-background-image'], ['ChatRoomStyle', '-ios-background-image'],
  ['BackgroundStyle-Main', '-ios-background-image'], ['MainViewStyle-Primary', '-ios-background-image'],
  ['BackgroundStyle-Passcode', '-ios-background-image'], ['PasscodeStyle', '-ios-background-image']];
$('#wzBgColors').onclick = async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  W.bg = b.dataset.bg; renderColorChoices();
  const paths = new Set(BG_IMGS.map(([sel, prop]) => getDecl(sel, prop)).filter(Boolean).map((d) => findPath(d.file)).filter(Boolean));
  for (const p of paths) {
    if (S.replaced.has(p)) { URL.revokeObjectURL(S.replaced.get(p).url); S.replaced.delete(p); }
    S.sources.delete(stemOf(p));
    if (W.bg === 'orig') continue;
    const { w, h } = pngSize(S.files.get(p));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); g.fillStyle = W.bg; g.fillRect(0, 0, w, h);
    const png = await canvasToPng(c);
    S.replaced.set(p, { png, url: URL.createObjectURL(new Blob([png], { type: 'image/png' })) });
    S.sources.set(stemOf(p), { bitmap: c, fit: 'cover' });
  }
  {
    // 다크 모드면 하단바 그림도 어두운 색으로, 아니면 원래대로
    const td = getDecl('TabBarStyle-Main', '-ios-background-image'), tp = td && findPath(td.file);
    if (tp) {
      if (S.replaced.has(tp)) { URL.revokeObjectURL(S.replaced.get(tp).url); S.replaced.delete(tp); }
      S.sources.delete(stemOf(tp));
      const c0 = W.bg !== 'orig' && parseColor(W.bg);
      if (c0 && c0.r * 0.299 + c0.g * 0.587 + c0.b * 0.114 < 110) {
        const { w, h } = pngSize(S.files.get(tp));
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const g = c.getContext('2d'); g.fillStyle = `rgb(${c0.r + 12},${c0.g + 12},${c0.b + 12})`; g.fillRect(0, 0, w, h);
        const png = await canvasToPng(c);
        S.replaced.set(tp, { png, url: URL.createObjectURL(new Blob([png], { type: 'image/png' })) });
        S.sources.set(stemOf(tp), { bitmap: c, fit: 'cover' });
      }
    }
  }
  applyBgColors(W.bg);
  renderPreview();
  if (wzStep === 3) renderPanel();
};
// 배경색을 고르면 CSS의 배경색·키패드색(배경과 같은 색)도 맞춰 넣는다. 어두운 배경이면 글자를 밝게
const BG_DECLS = [['BackgroundStyle-ChatRoom', 'background-color'], ['MainViewStyle-Primary', 'background-color'], ['MainViewStyle-Secondary', 'background-color'],
  ['BackgroundStyle-Main', 'background-color'], ['BackgroundStyle-Passcode', 'background-color'], ['PasscodeStyle', '-ios-background-color']];
const LIGHT_TEXT = [['PasscodeStyle', '-ios-keypad-text-normal-color'], ['LabelStyle-PasscodeTitle', '-ios-text-color'], ['HeaderStyle-Main', '-ios-text-color'],
  ['MainViewStyle-Primary', '-ios-text-color'], ['MainViewStyle-Primary', '-ios-description-text-color'], ['MainViewStyle-Primary', '-ios-paragraph-text-color'], ['SectionTitleStyle-Main', '-ios-text-color']];
function shade(hex, amt) {
  const c = parseColor(hex);
  const mx = Math.max(c.r, c.g, c.b), mn = Math.min(c.r, c.g, c.b);
  // 무채색이면 회색으로, 색이 있으면 그 색 쪽으로 조금 더 진하게
  const f = (v) => Math.max(0, Math.min(255, Math.round(v - amt * (mx - mn < 8 ? 1 : (255 - v) / (255 - mn + 1) + 0.6))));
  return { r: f(c.r), g: f(c.g), b: f(c.b), a: 1 };
}
function applyBgColors(bg) {
  clearDark();
  const decl = (sel, prop) => getDecl(sel, prop);
  const keyD = decl('PasscodeStyle', '-ios-keypad-background-color');
  const all = [...BG_DECLS, ...LIGHT_TEXT].map(([a, b]) => decl(a, b)).concat(keyD).filter(Boolean);
  if (bg === 'orig') { for (const d of all) { S.edits.delete(d.id); const pa = alphaPartner(S.decls, d); if (pa) S.edits.delete(pa.id); } return; }
  const c = parseColor(bg);
  for (const [a, b] of BG_DECLS) { const d = decl(a, b); if (d) setColor(d, { ...c, a: 1 }, false); }
  const dark = (c.r * 0.299 + c.g * 0.587 + c.b * 0.114) < 110;
  // 키패드도 배경과 같은 색으로
  if (keyD) setColor(keyD, { ...c, a: 1 }, false);
  for (const [a, b] of LIGHT_TEXT) {
    const d = decl(a, b); if (!d) continue;
    if (dark) setColor(d, { r: 245, g: 245, b: 245, a: 1 }, false); else { S.edits.delete(d.id); const pa = alphaPartner(S.decls, d); if (pa) S.edits.delete(pa.id); }
  }
  if (dark) darkMode(c);
}
// 다크 모드: 모든 글자는 흰색 계열, 하단바·입력창·띠 배경은 배경보다 조금 밝은 어두운 색
const DARK_BARS = /^(TabBarStyle-Main|InputBarStyle-Chat|MainViewStyle-Secondary|BackgroundStyle-DirectShareBar|BackgroundStyle-MessageNotificationBar|BottomBannerStyle|FeatureStyle-Primary)$/;
function darkMode(c) {
  const up = (n) => ({ r: Math.min(255, c.r + n), g: Math.min(255, c.g + n), b: Math.min(255, c.b + n), a: 1 });
  const white = { r: 245, g: 245, b: 245, a: 1 }, sub = { r: 168, g: 171, b: 180, a: 1 };
  W.darkIds = new Set();
  for (const d of S.decls) {
    if (d.kind !== 'color') continue;
    // 말풍선 속 글씨도 흰색 (읽음 숫자 등 다른 색은 그대로)
    if (/^MessageCellStyle/.test(d.selector)) { if (/^-ios-(text|selected-text)-color$/.test(d.prop)) { setColor(d, { r: 255, g: 255, b: 255, a: 1 }, false); W.darkIds.add(d.id); } continue; }
    let v = null;
    if (/-ios-send-/.test(d.prop)) continue; // 보내기 버튼 색은 그대로
    if (/background-color$/.test(d.prop) && DARK_BARS.test(d.selector)) v = up(d.selector === 'InputBarStyle-Chat' ? 22 : 12);
    else if (/description|paragraph|unread|tab-text-color/.test(d.prop)) v = sub;
    else if (/text(-normal)?-color$|tab-highlighted-text-color|button-normal-foreground-color/.test(d.prop)) v = white;
    if (v) { setColor(d, v, false); W.darkIds.add(d.id); }
  }
}
function clearDark() {
  for (const id of W.darkIds || []) {
    S.edits.delete(id);
    const d = S.decls.find((x) => x.id === id); const pa = d && alphaPartner(S.decls, d); if (pa) S.edits.delete(pa.id);
  }
  W.darkIds = null;
}

// ---- 4단계: 받기 ----
const wzMeta = () => {
  const name = $('#wzName').value.trim() || `나만의 ${S.tpl.name}`;
  const author = $('#wzAuthor').value.trim() || 'bitnalhee';
  return [name.slice(0, 30), author.slice(0, 30)];
};
$('#wzIos').onclick = async () => { await wzBusy; try { await exportIos(...wzMeta()); } catch (err) { console.error(err); toast('만들지 못했어요: ' + err.message, 5000); } };
$('#wzAnd').onclick = async () => { await wzBusy; try { await exportAndroid(...wzMeta()); } catch (err) { console.error(err); toast('만들지 못했어요: ' + err.message, 5000); } };
if ($('#wzMore')) $('#wzMore').onclick = async () => { await wzBusy; S.fromWizard = true; showEditor(); };

goWiz(1);
loadTemplates();
