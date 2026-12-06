// Lớp mã hoá: chỉ dùng WebCrypto có sẵn trong Safari (không thư viện ngoài).
// - PBKDF2-SHA256 (1.000.000 vòng) để biến mật khẩu chủ thành khoá.
// - HKDF-SHA256 để biến bí mật Face ID (PRF) thành khoá.
// - AES-256-GCM để mã hoá + chống sửa đổi dữ liệu.

const enc = new TextEncoder();
const dec = new TextDecoder();

export const PBKDF2_ITERATIONS = 1_000_000;

export function randomBytes(n) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

export function toB64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s);
}

export function fromB64(str) {
  const bin = atob(str);
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
}

// Chuẩn hoá Unicode để mật khẩu có dấu tiếng Việt luôn cho cùng một khoá.
export function normalizePassword(pw) {
  return String(pw).normalize('NFC');
}

export async function deriveKeyFromPassword(password, salt, iterations = PBKDF2_ITERATIONS) {
  const base = await crypto.subtle.importKey('raw', enc.encode(normalizePassword(password)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function deriveKeyFromSecret(secretBytes, salt, info) {
  const base = await crypto.subtle.importKey('raw', secretBytes, 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode(info) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

// Khoá dữ liệu: không cho phép xuất ra (non-extractable) sau khi nạp.
export async function importDataKey(rawBytes) {
  return crypto.subtle.importKey('raw', rawBytes, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
}

export async function encryptBytes(key, bytes, aad) {
  const iv = randomBytes(12);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(aad) }, key, bytes));
  return { iv: toB64(iv), ct: toB64(ct) };
}

export async function decryptBytes(key, box, aad) {
  const pt = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromB64(box.iv), additionalData: enc.encode(aad) },
    key,
    fromB64(box.ct),
  );
  return new Uint8Array(pt);
}

export async function encryptJSON(key, obj, aad) {
  return encryptBytes(key, enc.encode(JSON.stringify(obj)), aad);
}

export async function decryptJSON(key, box, aad) {
  const bytes = await decryptBytes(key, box, aad);
  const obj = JSON.parse(dec.decode(bytes));
  bytes.fill(0);
  return obj;
}
