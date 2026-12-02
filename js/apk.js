// 갤럭시 테마 APK 굽기: 템플릿 APK의 그림을 바꾸고, 패키지 이름을 새로 정하고, 다시 서명한다.
import { readZip, entryData, makeEntry, writeZip } from './zip.js?v=202612021752';
import { signApkV2, getSigningKey } from './sign.js?v=202612021752';
import { renderSource, canvasToPng, pngSize, carryNinePatch, isPng } from './imaging.js?v=202612021752';

// 아이폰 그림 이름 → 안드로이드 그림 이름(여러 후보). fit을 따로 적으면 그 방식으로 그린다
const TABS = ['friends', 'chats', 'now', 'local', 'piccoma', 'shopping', 'call', 'more'];
export const ANDROID_MAP = {
  mainBgImage: ['theme_background_image'],
  chatroomBgImage: ['theme_chatroom_background_image'],
  passcodeBgImage: ['theme_passcode_background_image'],
  maintabBgImage: ['theme_maintab_cell_image', 'theme_maintab_background_image'],
  profileImg01: ['theme_profile_01_image'],
  passcodeKeypadPressed: ['theme_passcode_keypad_pressed_image', 'theme_passcode_keypad_pressed'],
  commonIcoTheme: [
    'ic_launcher', 'ic_launcher_round',
    { name: 'ic_launcher_foreground', fit: 'adaptiveFg' },
    { name: 'theme_splash_image', fit: 'splash' },
  ],
};
for (const t of TABS) {
  const T = t[0].toUpperCase() + t.slice(1);
  ANDROID_MAP[`maintabIco${T}`] = [`theme_maintab_ico_${t}_image`];
  ANDROID_MAP[`maintabIco${T}Selected`] = [`theme_maintab_ico_${t}_focused_image`];
}
// 암호 칸 그림 이름은 테마마다 달라서(passcodeImgCode, passcodeImgCode1, passcodeImgCode01, passcodeImgCodeSelected1 …) 모두 받는다
ANDROID_MAP.passcodeImgCode = [1, 2, 3, 4].map((i) => `theme_passcode_0${i}_image`);
ANDROID_MAP.passcodeImgCodeSelected = [1, 2, 3, 4].map((i) => `theme_passcode_0${i}_checked_image`);
for (let i = 1; i <= 4; i++) {
  for (const n of [`${i}`, `0${i}`]) {
    ANDROID_MAP[`passcodeImgCode${n}`] = [`theme_passcode_0${i}_image`];
    ANDROID_MAP[`passcodeImgCode${n}Selected`] = [`theme_passcode_0${i}_checked_image`];
    ANDROID_MAP[`passcodeImgCodeSelected${n}`] = [`theme_passcode_0${i}_checked_image`];
  }
}
for (const [ios, and] of [['Send', 'me'], ['Receive', 'you']]) {
  for (const n of ['01', '02']) {
    ANDROID_MAP[`chatroomBubble${ios}${n}`] = [`theme_chatroom_bubble_${and}_${n}_image`];
    ANDROID_MAP[`chatroomBubble${ios}${n}Selected`] = [`theme_chatroom_bubble_${and}_${n}_focused_image`, `theme_chatroom_bubble_${and}_${n}_pressed_image`];
  }
}

const stemOf = (file) => file.split('/').pop().replace(/(@\dx)?(\.9)?\.png$/i, '');

// ---------- 바이너리 리소스에서 패키지 이름 바꾸기 ----------
function arscPackage(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let p = dv.getUint16(2, true);
  while (p + 8 <= u8.length) {
    const type = dv.getUint16(p, true), size = dv.getUint32(p + 4, true);
    if (type === 0x0200) {
      let name = '';
      for (let i = 0; i < 128; i++) {
        const c = dv.getUint16(p + 12 + i * 2, true);
        if (!c) break;
        name += String.fromCharCode(c);
      }
      return { name, at: p + 12 };
    }
    if (!size) break;
    p += size;
  }
  return null;
}

function setArscPackage(u8, at, name) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  for (let i = 0; i < 128; i++) dv.setUint16(at + i * 2, i < name.length ? name.charCodeAt(i) : 0, true);
}

/** 바이너리 XML(매니페스트)의 문자열 묶음에서 oldName으로 시작하는 문자열을 같은 길이의 newName으로 바꾼다 */
function renameInAxml(u8, oldName, newName) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const sp = dv.getUint16(2, true); // 파일 머리 크기 다음이 문자열 묶음
  if (dv.getUint16(sp, true) !== 0x0001) throw new Error('매니페스트 형식을 읽지 못했어요.');
  const hsize = dv.getUint16(sp + 2, true);
  const count = dv.getUint32(sp + 8, true);
  const utf8 = (dv.getUint32(sp + 16, true) & 0x100) !== 0;
  const strStart = sp + dv.getUint32(sp + 20, true);
  let changed = 0;
  for (let i = 0; i < count; i++) {
    let p = strStart + dv.getUint32(sp + hsize + i * 4, true);
    let len;
    if (utf8) {
      p += u8[p] & 0x80 ? 2 : 1; // 글자 수
      len = u8[p] & 0x80 ? ((u8[p] & 0x7f) << 8) | u8[p + 1] : u8[p];
      p += u8[p] & 0x80 ? 2 : 1;
      if (len < oldName.length) continue;
      let s = '';
      for (let k = 0; k < oldName.length + 1 && k < len; k++) s += String.fromCharCode(u8[p + k]);
      if (s === oldName || s.startsWith(oldName + '.') || (len === oldName.length && s.startsWith(oldName))) {
        for (let k = 0; k < newName.length; k++) u8[p + k] = newName.charCodeAt(k);
        changed++;
      }
    } else {
      len = dv.getUint16(p, true);
      if (len & 0x8000) { len = ((len & 0x7fff) << 16) | dv.getUint16(p + 2, true); p += 4; } else p += 2;
      if (len < oldName.length) continue;
      let s = '';
      for (let k = 0; k < Math.min(len, oldName.length + 1); k++) s += String.fromCharCode(dv.getUint16(p + k * 2, true));
      if (s === oldName || s.startsWith(oldName + '.')) {
        for (let k = 0; k < newName.length; k++) dv.setUint16(p + k * 2, newName.charCodeAt(k), true);
        changed++;
      }
    }
  }
  return changed;
}

async function newPackageName(oldName, seed) {
  const cut = oldName.lastIndexOf('.');
  const last = oldName.slice(cut + 1);
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(seed)));
  const abc = 'abcdefghijklmnopqrstuvwxyz', all = abc + '0123456789';
  let s = abc[h[0] % 26];
  for (let i = 1; i < last.length; i++) s += all[h[i % h.length] % 36];
  return oldName.slice(0, cut + 1) + s;
}

/**
 * templateApk: Uint8Array
 * sources: Map(아이폰 그림 이름(확장자 없이) → 그림 원본 정보)
 * 돌려주는 값: { bytes, report }
 */
export async function bakeApk(templateApk, sources, { seed, onProgress = () => {} }) {
  const entries = readZip(templateApk);
  const key = await getSigningKey();
  const report = { replaced: [], missing: [], packageName: '' };

  // 안드로이드 이름 → [아이폰 이름, fit]
  const want = new Map();
  for (const [iosStem, list] of Object.entries(ANDROID_MAP)) {
    if (!sources.has(iosStem)) continue;
    for (const item of list) {
      const t = typeof item === 'string' ? { name: item } : item;
      want.set(t.name, { iosStem, fit: t.fit });
    }
  }
  const hit = new Set();

  const arscEntry = entries.find((e) => e.name === 'resources.arsc');
  const manEntry = entries.find((e) => e.name === 'AndroidManifest.xml');
  let rename = null;
  if (arscEntry && manEntry) {
    const arsc = (await entryData(arscEntry)).slice();
    const pkg = arscPackage(arsc);
    if (pkg) {
      const name = await newPackageName(pkg.name, `${seed}|${key.id}`);
      setArscPackage(arsc, pkg.at, name);
      const man = (await entryData(manEntry)).slice();
      renameInAxml(man, pkg.name, name);
      rename = { arsc, man };
      report.packageName = name;
    }
  }

  const out = [];
  let done = 0;
  for (const e of entries) {
    done++;
    if (/^META-INF\/(MANIFEST\.MF|.*\.(SF|RSA|DSA|EC))$/i.test(e.name)) continue;
    if (rename && e.name === 'resources.arsc') { out.push(await makeEntry(e.name, rename.arsc, { store: true })); continue; }
    if (rename && e.name === 'AndroidManifest.xml') { out.push(await makeEntry(e.name, rename.man, { store: e.method === 0 })); continue; }
    const m = e.name.match(/^res\/[^/]+\/([^/]+?)(\.9)?\.png$/i);
    const job = m && want.get(m[1]);
    if (job) {
      const orig = await entryData(e);
      if (isPng(orig)) {
        const { w, h } = pngSize(orig);
        const canvas = renderSource(sources.get(job.iosStem), w, h, job.fit);
        let png = await canvasToPng(canvas);
        png = carryNinePatch(orig, png);
        out.push(await makeEntry(e.name, png, { store: e.method === 0 }));
        hit.add(m[1]);
        report.replaced.push(e.name);
        onProgress(done / entries.length);
        continue;
      }
    }
    out.push(e);
  }
  for (const [name, job] of want) if (!hit.has(name)) report.missing.push(`${job.iosStem} → ${name}`);

  const { bytes, cdOffset } = writeZip(out, { align: 4 });
  const signed = await signApkV2(bytes, cdOffset, key);
  return { bytes: signed, report };
}

export { stemOf };
