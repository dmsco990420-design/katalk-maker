// 그림 그리기와 PNG 다루기

/**
 * src: { bitmap, fit:'cover'|'contain', zoom, ox, oy, bg }
 * ox, oy: -1 ~ 1. 남거나 모자란 만큼 어느 쪽으로 밀지
 */
export function renderSource(src, w, h, mode = src.fit) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  if (mode === 'splash') {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, w, h);
    const size = Math.round(Math.min(w, h) * 0.28);
    const x = (w - size) / 2, y = (h - size) / 2, r = size * 0.22;
    g.save();
    g.beginPath();
    g.roundRect(x, y, size, size, r);
    g.clip();
    drawFit(g, src, x, y, size, size, 'cover');
    g.restore();
    return c;
  }
  if (mode === 'adaptiveFg') {
    const inner = Math.round(Math.min(w, h) * 0.62);
    drawFit(g, src, (w - inner) / 2, (h - inner) / 2, inner, inner, 'cover');
    return c;
  }
  if (src.bg) { g.fillStyle = src.bg; g.fillRect(0, 0, w, h); }
  drawFit(g, src, 0, 0, w, h, mode);
  return c;
}

function drawFit(g, src, x, y, w, h, mode) {
  const bw = src.bitmap.width, bh = src.bitmap.height;
  let s = mode === 'contain' ? Math.min(w / bw, h / bh) : Math.max(w / bw, h / bh);
  s *= src.zoom || 1;
  const dw = bw * s, dh = bh * s;
  const dx = x + (w - dw) / 2 + (src.ox || 0) * Math.abs(dw - w) / 2;
  const dy = y + (h - dh) / 2 + (src.oy || 0) * Math.abs(dh - h) / 2;
  g.drawImage(src.bitmap, dx, dy, dw, dh);
}

export function canvasToPng(c) {
  return new Promise((res, rej) => c.toBlob(async (b) => {
    if (!b) return rej(new Error('그림을 PNG로 바꾸지 못했어요.'));
    res(new Uint8Array(await b.arrayBuffer()));
  }, 'image/png'));
}

// ---------- PNG ----------
const SIG = [137, 80, 78, 71, 13, 10, 26, 10];
export const isPng = (u8) => SIG.every((b, i) => u8[i] === b);

export function pngSize(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  return { w: dv.getUint32(16), h: dv.getUint32(20) };
}

export function pngChunks(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const out = [];
  let p = 8;
  while (p + 8 <= u8.length) {
    const len = dv.getUint32(p);
    const type = String.fromCharCode(u8[p + 4], u8[p + 5], u8[p + 6], u8[p + 7]);
    out.push({ type, data: u8.subarray(p + 8, p + 8 + len), start: p, end: p + 12 + len });
    p += 12 + len;
    if (type === 'IEND') break;
  }
  return out;
}

import { crc32, concat } from './zip.js?v=202612021901';

function chunkBytes(type, data) {
  const head = new Uint8Array(8);
  const dv = new DataView(head.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) head[4 + i] = type.charCodeAt(i);
  const crc = new Uint8Array(4);
  new DataView(crc.buffer).setUint32(0, crc32(concat([head.subarray(4), data])));
  return concat([head, data, crc]);
}

/** 컴파일된 나인패치(npTc 등) 정보를 새 PNG에 옮겨 붙인다 */
export function carryNinePatch(fromPng, toPng) {
  const keep = pngChunks(fromPng).filter((c) => /^np(Tc|Lb|Ol)$/.test(c.type));
  if (!keep.length) return toPng;
  const chunks = pngChunks(toPng);
  const ihdr = chunks.find((c) => c.type === 'IHDR');
  const extra = keep.map((c) => {
    let data = c.data;
    if (c.type === 'npTc') data = neutralColors(data);
    return chunkBytes(c.type, data);
  });
  return concat([toPng.subarray(0, ihdr.end), ...extra, toPng.subarray(ihdr.end)]);
}

// 그림이 바뀌었으니 '이 칸은 한 가지 색' 힌트를 모두 '힌트 없음'으로 바꾼다
function neutralColors(d) {
  const out = d.slice();
  const nx = out[1], ny = out[2], nc = out[3];
  const dv = new DataView(out.buffer);
  const start = 32 + nx * 4 + ny * 4;
  for (let i = 0; i < nc && start + i * 4 + 4 <= out.length; i++) dv.setUint32(start + i * 4, 1);
  return out;
}
