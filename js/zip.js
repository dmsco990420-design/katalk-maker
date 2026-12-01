// zip 읽기·쓰기 (외부 라이브러리 없이 브라우저 CompressionStream 사용)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function pipe(u8, stream) {
  const res = new Response(new Blob([u8]).stream().pipeThrough(stream));
  return new Uint8Array(await res.arrayBuffer());
}
export const inflateRaw = (u8) => pipe(u8, new DecompressionStream('deflate-raw'));
export const deflateRaw = (u8) => pipe(u8, new CompressionStream('deflate-raw'));

const utf8 = new TextDecoder('utf-8');
const enc = new TextEncoder();

/** zip을 읽어 항목 목록을 돌려준다. raw는 압축된 그대로의 바이트 */
export function readZip(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('압축 파일(zip) 형식이 아니에요.');
  const count = dv.getUint16(eocd + 10, true);
  const cdOff = dv.getUint32(eocd + 16, true);
  const entries = [];
  let p = cdOff;
  for (let i = 0; i < count; i++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('zip 목록이 손상됐어요.');
    const method = dv.getUint16(p + 10, true);
    const time = dv.getUint16(p + 12, true);
    const date = dv.getUint16(p + 14, true);
    const crc = dv.getUint32(p + 16, true);
    const compSize = dv.getUint32(p + 20, true);
    const size = dv.getUint32(p + 24, true);
    const nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const localOff = dv.getUint32(p + 42, true);
    const name = utf8.decode(u8.subarray(p + 46, p + 46 + nlen));
    const lnlen = dv.getUint16(localOff + 26, true);
    const lxlen = dv.getUint16(localOff + 28, true);
    const start = localOff + 30 + lnlen + lxlen;
    entries.push({ name, method, time, date, crc, compSize, size, raw: u8.subarray(start, start + compSize) });
    p += 46 + nlen + xlen + clen;
  }
  return entries;
}

export async function entryData(e) {
  if (e.method === 0) return e.raw;
  if (e.method === 8) return inflateRaw(e.raw);
  throw new Error(`지원하지 않는 압축 방식(${e.method}): ${e.name}`);
}

/** 새 항목 만들기. store=true면 압축하지 않음 */
export async function makeEntry(name, data, { store = false, time = 0, date = 0x5821 } = {}) {
  const crc = crc32(data);
  let raw = data, method = 0;
  if (!store) {
    const d = await deflateRaw(data);
    if (d.length < data.length) { raw = d; method = 8; }
  }
  return { name, method, time, date, crc, compSize: raw.length, size: data.length, raw };
}

/**
 * zip 쓰기. align: 압축 안 한 항목의 데이터 시작을 맞출 바이트 수(APK는 4)
 * 돌려주는 값: { bytes, cdOffset } — cdOffset은 서명 블록이 들어갈 자리
 */
export function writeZip(entries, { align = 0 } = {}) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const e of entries) {
    const nameBytes = enc.encode(e.name);
    let xlen = 0;
    const base = offset + 30 + nameBytes.length;
    const A = e.method === 0 && align ? (e.name.endsWith('.so') ? 4096 : align) : 0;
    if (A && base % A !== 0) xlen = ((A - ((base + 6) % A)) % A) + 6;
    const h = new Uint8Array(30 + nameBytes.length + xlen);
    const dv = new DataView(h.buffer);
    dv.setUint32(0, 0x04034b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 0x0800, true);
    dv.setUint16(8, e.method, true);
    dv.setUint16(10, e.time || 0, true);
    dv.setUint16(12, e.date || 0x5821, true);
    dv.setUint32(14, e.crc, true);
    dv.setUint32(18, e.compSize, true);
    dv.setUint32(22, e.size, true);
    dv.setUint16(26, nameBytes.length, true);
    dv.setUint16(28, xlen, true);
    h.set(nameBytes, 30);
    if (xlen) {
      dv.setUint16(30 + nameBytes.length, 0xd935, true);
      dv.setUint16(32 + nameBytes.length, xlen - 4, true);
      dv.setUint16(34 + nameBytes.length, A, true);
    }
    central.push({ e, nameBytes, offset });
    parts.push(h, e.raw);
    offset += h.length + e.raw.length;
  }
  const cdOffset = offset;
  for (const { e, nameBytes, offset: lo } of central) {
    const c = new Uint8Array(46 + nameBytes.length);
    const dv = new DataView(c.buffer);
    dv.setUint32(0, 0x02014b50, true);
    dv.setUint16(4, 20, true);
    dv.setUint16(6, 20, true);
    dv.setUint16(8, 0x0800, true);
    dv.setUint16(10, e.method, true);
    dv.setUint16(12, e.time || 0, true);
    dv.setUint16(14, e.date || 0x5821, true);
    dv.setUint32(16, e.crc, true);
    dv.setUint32(20, e.compSize, true);
    dv.setUint32(24, e.size, true);
    dv.setUint16(28, nameBytes.length, true);
    dv.setUint32(42, lo, true);
    c.set(nameBytes, 46);
    parts.push(c);
    offset += c.length;
  }
  const end = new Uint8Array(22);
  const dv = new DataView(end.buffer);
  dv.setUint32(0, 0x06054b50, true);
  dv.setUint16(8, entries.length, true);
  dv.setUint16(10, entries.length, true);
  dv.setUint32(12, offset - cdOffset, true);
  dv.setUint32(16, cdOffset, true);
  parts.push(end);
  return { bytes: concat(parts), cdOffset };
}

export function concat(parts) {
  let n = 0;
  for (const p of parts) n += p.length;
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
