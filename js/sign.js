// APK 서명 (APK Signature Scheme v2, ECDSA P-256 / SHA-256)
// 서명 키와 인증서는 이 브라우저에 저장해 두고 계속 같은 키로 서명한다.
import { concat } from './zip.js?v=202612021901';

const subtle = crypto.subtle;
const STORE = 'katalk-maker-sign-key-v1';

// ---------- DER(ASN.1) ----------
function derLen(n) {
  if (n < 128) return Uint8Array.of(n);
  const b = [];
  while (n) { b.unshift(n & 255); n = Math.floor(n / 256); }
  return Uint8Array.of(0x80 | b.length, ...b);
}
const tlv = (tag, c) => concat([Uint8Array.of(tag), derLen(c.length), c]);
const seq = (...xs) => tlv(0x30, concat(xs));
const set = (...xs) => tlv(0x31, concat(xs));
function derInt(bytes) {
  let i = 0;
  while (i < bytes.length - 1 && bytes[i] === 0) i++;
  let b = bytes.subarray(i);
  if (b[0] & 0x80) b = concat([Uint8Array.of(0), b]);
  return tlv(0x02, b);
}
function oid(s) {
  const p = s.split('.').map(Number);
  const out = [40 * p[0] + p[1]];
  for (const n of p.slice(2)) {
    const t = [n & 0x7f];
    let v = Math.floor(n / 128);
    while (v) { t.unshift((v & 0x7f) | 0x80); v = Math.floor(v / 128); }
    out.push(...t);
  }
  return tlv(0x06, Uint8Array.from(out));
}
const text = (s) => new TextEncoder().encode(s);
const pad2 = (n) => String(n).padStart(2, '0');
const utcTime = (d) => tlv(0x17, text(`${pad2(d.getUTCFullYear() % 100)}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`));
const genTime = (d) => tlv(0x18, text(`${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`));

/** WebCrypto의 r||s 서명을 DER(ECDSA-Sig-Value)로 */
function rawToDer(raw) {
  const h = raw.length / 2;
  return seq(derInt(raw.subarray(0, h)), derInt(raw.subarray(h)));
}

const ECDSA_SHA256 = '1.2.840.10045.4.3.2';

async function makeCert(keyPair, cn) {
  const spki = new Uint8Array(await subtle.exportKey('spki', keyPair.publicKey));
  const name = seq(set(seq(oid('2.5.4.3'), tlv(0x0c, text(cn)))));
  const serial = crypto.getRandomValues(new Uint8Array(8));
  serial[0] &= 0x7f; serial[0] |= 0x01;
  const now = new Date();
  const until = new Date(now.getTime());
  until.setUTCFullYear(now.getUTCFullYear() + 30);
  const tbs = seq(
    tlv(0xa0, derInt(Uint8Array.of(2))),
    derInt(serial),
    seq(oid(ECDSA_SHA256)),
    name,
    seq(utcTime(now), genTime(until)),
    name,
    spki,
  );
  const sig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keyPair.privateKey, tbs));
  const cert = seq(tbs, seq(oid(ECDSA_SHA256)), tlv(0x03, concat([Uint8Array.of(0), rawToDer(sig)])));
  return { cert, spki };
}

const b64 = (u8) => btoa(String.fromCharCode(...u8));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** 저장된 서명 키를 꺼내거나, 없으면 새로 만든다 */
export async function getSigningKey() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) || 'null');
    if (saved) {
      const privateKey = await subtle.importKey('pkcs8', unb64(saved.pkcs8), { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
      return { privateKey, cert: unb64(saved.cert), spki: unb64(saved.spki), id: saved.id };
    }
  } catch (e) { console.warn('서명 키를 읽지 못해 새로 만들어요', e); }
  const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const { cert, spki } = await makeCert(kp, 'Katalk Maker');
  const pkcs8 = new Uint8Array(await subtle.exportKey('pkcs8', kp.privateKey));
  const id = Array.from(new Uint8Array(await subtle.digest('SHA-256', spki)).subarray(0, 4), (b) => b.toString(16).padStart(2, '0')).join('');
  try { localStorage.setItem(STORE, JSON.stringify({ pkcs8: b64(pkcs8), cert: b64(cert), spki: b64(spki), id })); } catch {}
  return { privateKey: kp.privateKey, cert, spki, id };
}

// ---------- v2 서명 ----------
const le32 = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
const le64 = (n) => { const b = new Uint8Array(8); const dv = new DataView(b.buffer); dv.setUint32(0, n % 2 ** 32, true); dv.setUint32(4, Math.floor(n / 2 ** 32), true); return b; };
const lp = (u8) => concat([le32(u8.length), u8]);
const sha256 = async (u8) => new Uint8Array(await subtle.digest('SHA-256', u8));

async function v2Digest(sections) {
  const CHUNK = 1024 * 1024;
  const digests = [];
  for (const s of sections) {
    for (let o = 0; o < s.length; o += CHUNK) {
      const c = s.subarray(o, Math.min(s.length, o + CHUNK));
      digests.push(await sha256(concat([Uint8Array.of(0xa5), le32(c.length), c])));
    }
  }
  return sha256(concat([Uint8Array.of(0x5a), le32(digests.length), ...digests]));
}

const ALG_ECDSA_SHA256 = 0x0201;
const V2_ID = 0x7109871a;
const MAGIC = text('APK Sig Block 42');

/** writeZip 결과(bytes, cdOffset)에 v2 서명 블록을 넣은 새 바이트를 돌려준다 */
export async function signApkV2(bytes, cdOffset, key) {
  const eocdOff = bytes.length - 22;
  const entries = bytes.subarray(0, cdOffset);
  const cd = bytes.subarray(cdOffset, eocdOff);
  const eocd = bytes.slice(eocdOff);

  const digest = await v2Digest([entries, cd, eocd]);
  const signedData = concat([
    lp(lp(concat([le32(ALG_ECDSA_SHA256), lp(digest)]))),
    lp(lp(key.cert)),
    lp(new Uint8Array(0)),
  ]);
  const rawSig = new Uint8Array(await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key.privateKey, signedData));
  const signer = concat([
    lp(signedData),
    lp(lp(concat([le32(ALG_ECDSA_SHA256), lp(rawToDer(rawSig))]))),
    lp(key.spki),
  ]);
  const value = lp(lp(signer));
  const pair = concat([le64(4 + value.length), le32(V2_ID), value]);
  const size = pair.length + 8 + 16;
  const block = concat([le64(size), pair, le64(size), MAGIC]);

  new DataView(eocd.buffer, eocd.byteOffset).setUint32(16, cdOffset + block.length, true);
  return concat([entries, block, cd, eocd]);
}
