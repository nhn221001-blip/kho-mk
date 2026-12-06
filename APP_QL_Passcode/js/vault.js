// Kho mật khẩu: tạo kho, mở khoá (mật khẩu chủ / Face ID), lưu, đổi mật khẩu chủ, sao lưu.
//
// Sơ đồ khoá:
//   DEK (32 byte ngẫu nhiên)  --AES-GCM-->  dữ liệu kho
//   KEK_pw  = PBKDF2(mật khẩu chủ, salt)   --bọc--> DEK
//   KEK_bio = HKDF(PRF của passkey Face ID) --bọc--> DEK  (tuỳ chọn)

import * as C from './crypto.js';
import * as DB from './db.js';

const AAD_PW = 'kmk:dek:pw:v1';
const AAD_BIO = 'kmk:dek:bio:v1';
const AAD_DATA = 'kmk:data:v1';
const AAD_BACKUP = 'kmk:backup:v1';
const BIO_INFO = 'kmk:bio-kek:v1';

export const MIN_MASTER_LENGTH = 12;
export const PASSWORD_RECHECK_DAYS = 14;
export const WIPE_AFTER_FAILS = 10;

export class VaultError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.code = code;
    Object.assign(this, extra);
  }
}

export function emptyData() {
  return {
    entries: [],
    settings: { idleLockSec: 120, backgroundLockSec: 30, clipboardClearSec: 30 },
    lastBackupAt: 0,
  };
}

export async function loadHeader() {
  return (await DB.get('header')) || null;
}

async function saveHeader(header) {
  await DB.put('header', header);
  return header;
}

export async function saveData(dek, data) {
  await DB.put('data', await C.encryptJSON(dek, data, AAD_DATA));
}

async function loadData(dek) {
  const box = await DB.get('data');
  const data = await C.decryptJSON(dek, box, AAD_DATA);
  const base = emptyData();
  data.settings = { ...base.settings, ...(data.settings || {}) };
  data.entries = Array.isArray(data.entries) ? data.entries : [];
  return data;
}

async function wrapWithPassword(rawDek, password, iterations) {
  const salt = C.randomBytes(16);
  const kek = await C.deriveKeyFromPassword(password, salt, iterations);
  return { kdf: { alg: 'PBKDF2-SHA256', iterations, salt: C.toB64(salt) }, box: await C.encryptBytes(kek, rawDek, AAD_PW) };
}

async function unwrapWithPassword(header, password) {
  const kek = await C.deriveKeyFromPassword(password, C.fromB64(header.pw.kdf.salt), header.pw.kdf.iterations);
  return C.decryptBytes(kek, header.pw.box, AAD_PW); // ném lỗi nếu sai mật khẩu
}

export async function createVault(password, initialData = null, { iterations = C.PBKDF2_ITERATIONS } = {}) {
  if (C.normalizePassword(password).length < MIN_MASTER_LENGTH) throw new VaultError('weak', `Mật khẩu chủ cần ít nhất ${MIN_MASTER_LENGTH} ký tự.`);
  const raw = C.randomBytes(32);
  const pw = await wrapWithPassword(raw, password, iterations);
  const dek = await C.importDataKey(raw);
  raw.fill(0);
  const header = {
    v: 1,
    createdAt: Date.now(),
    pw,
    bio: null,
    lastPasswordAt: Date.now(),
    failCount: 0,
    lockUntil: 0,
    wipeOnFail: false,
  };
  const data = initialData || emptyData();
  await DB.putMany([['header', header], ['data', await C.encryptJSON(dek, data, AAD_DATA)]]);
  return { header, dek, data };
}

// Thời gian chờ tăng dần sau mỗi lần nhập sai.
export function lockoutMs(failCount) {
  if (failCount < 5) return 0;
  const table = [30, 60, 300, 900];
  return (table[failCount - 5] ?? 3600) * 1000;
}

export async function unlockWithPassword(password) {
  const header = await loadHeader();
  if (!header) throw new VaultError('novault', 'Chưa có kho.');
  if (header.lockUntil > Date.now()) throw new VaultError('locked', 'Tạm khoá do nhập sai nhiều lần.', { until: header.lockUntil });

  let raw;
  try {
    raw = await unwrapWithPassword(header, password);
  } catch {
    header.failCount += 1;
    if (header.wipeOnFail && header.failCount >= WIPE_AFTER_FAILS) {
      await wipeAll();
      throw new VaultError('wiped', 'Nhập sai quá nhiều lần. Toàn bộ dữ liệu đã bị xoá.');
    }
    header.lockUntil = Date.now() + lockoutMs(header.failCount);
    await saveHeader(header);
    throw new VaultError('badpw', 'Sai mật khẩu chủ.', { failCount: header.failCount, until: header.lockUntil });
  }
  const dek = await C.importDataKey(raw);
  raw.fill(0);
  header.failCount = 0;
  header.lockUntil = 0;
  header.lastPasswordAt = Date.now();
  await saveHeader(header);
  return { header, dek, data: await loadData(dek) };
}

export function needsPasswordRecheck(header) {
  return Date.now() - (header.lastPasswordAt || 0) > PASSWORD_RECHECK_DAYS * 86400000;
}

export async function unlockWithBio(prfOutput) {
  const header = await loadHeader();
  if (!header?.bio) throw new VaultError('nobio', 'Chưa bật Face ID.');
  if (header.lockUntil > Date.now()) throw new VaultError('locked', 'Tạm khoá do nhập sai nhiều lần.', { until: header.lockUntil });
  const kek = await C.deriveKeyFromSecret(prfOutput, C.fromB64(header.bio.hkdfSalt), BIO_INFO);
  let raw;
  try {
    raw = await C.decryptBytes(kek, header.bio.box, AAD_BIO);
  } catch {
    throw new VaultError('badbio', 'Face ID không khớp với kho này. Hãy dùng mật khẩu chủ.');
  }
  const dek = await C.importDataKey(raw);
  raw.fill(0);
  return { header, dek, data: await loadData(dek) };
}

export async function enableBio(password, { credId, prfSalt, prfOutput }) {
  const header = await loadHeader();
  let raw;
  try { raw = await unwrapWithPassword(header, password); } catch { throw new VaultError('badpw', 'Sai mật khẩu chủ.'); }
  const hkdfSalt = C.randomBytes(16);
  const kek = await C.deriveKeyFromSecret(prfOutput, hkdfSalt, BIO_INFO);
  header.bio = { credId, prfSalt, hkdfSalt: C.toB64(hkdfSalt), box: await C.encryptBytes(kek, raw, AAD_BIO), createdAt: Date.now() };
  raw.fill(0);
  return saveHeader(header);
}

export async function verifyMasterPassword(password) {
  const header = await loadHeader();
  try { (await unwrapWithPassword(header, password)).fill(0); return true; } catch { return false; }
}

export async function disableBio() {
  const header = await loadHeader();
  header.bio = null;
  return saveHeader(header);
}

export async function changeMasterPassword(oldPassword, newPassword, { iterations = C.PBKDF2_ITERATIONS } = {}) {
  if (C.normalizePassword(newPassword).length < MIN_MASTER_LENGTH) throw new VaultError('weak', `Mật khẩu chủ cần ít nhất ${MIN_MASTER_LENGTH} ký tự.`);
  const header = await loadHeader();
  let raw;
  try { raw = await unwrapWithPassword(header, oldPassword); } catch { throw new VaultError('badpw', 'Mật khẩu chủ hiện tại không đúng.'); }
  header.pw = await wrapWithPassword(raw, newPassword, iterations);
  header.lastPasswordAt = Date.now();
  raw.fill(0);
  return saveHeader(header);
}

export async function setWipeOnFail(enabled) {
  const header = await loadHeader();
  header.wipeOnFail = !!enabled;
  return saveHeader(header);
}

export async function wipeAll() {
  await DB.destroy();
  try { localStorage.clear(); sessionStorage.clear(); } catch { /* bỏ qua */ }
}

// ---------- Sao lưu ----------

export async function exportBackup(data, password, { iterations = C.PBKDF2_ITERATIONS } = {}) {
  const salt = C.randomBytes(16);
  const key = await C.deriveKeyFromPassword(password, salt, iterations);
  const payload = { entries: data.entries, settings: data.settings };
  return JSON.stringify({
    format: 'kho-mat-khau-backup',
    v: 1,
    createdAt: Date.now(),
    count: data.entries.length,
    kdf: { alg: 'PBKDF2-SHA256', iterations, salt: C.toB64(salt) },
    box: await C.encryptJSON(key, payload, AAD_BACKUP),
  });
}

export async function readBackup(text, password) {
  let file;
  try { file = JSON.parse(text); } catch { throw new VaultError('format', 'File không phải bản sao lưu hợp lệ.'); }
  if (file?.format !== 'kho-mat-khau-backup' || !file.box || !file.kdf) throw new VaultError('format', 'File không phải bản sao lưu hợp lệ.');
  const key = await C.deriveKeyFromPassword(password, C.fromB64(file.kdf.salt), file.kdf.iterations);
  let payload;
  try { payload = await C.decryptJSON(key, file.box, AAD_BACKUP); } catch { throw new VaultError('badpw', 'Sai mật khẩu sao lưu hoặc file bị hỏng.'); }
  const data = emptyData();
  data.entries = (payload.entries || []).map(sanitizeEntry).filter(Boolean);
  data.settings = { ...data.settings, ...(payload.settings || {}) };
  return data;
}

const str = (v) => (typeof v === 'string' ? v : '');
const num = (v) => (typeof v === 'number' && isFinite(v) ? v : 0);

export function sanitizeEntry(e) {
  if (!e || typeof e !== 'object' || !str(e.id)) return null;
  return {
    id: str(e.id),
    title: str(e.title),
    username: str(e.username),
    password: str(e.password),
    url: str(e.url),
    notes: str(e.notes),
    category: str(e.category) || 'Khác',
    favorite: !!e.favorite,
    totp: e.totp && str(e.totp.secret)
      ? { secret: str(e.totp.secret), algorithm: str(e.totp.algorithm) || 'SHA-1', digits: num(e.totp.digits) || 6, period: num(e.totp.period) || 30 }
      : null,
    history: Array.isArray(e.history) ? e.history.map((x) => ({ password: str(x?.password), changedAt: num(x?.changedAt), setAt: num(x?.setAt) })) : [],
    createdAt: num(e.createdAt),
    updatedAt: num(e.updatedAt),
    passwordChangedAt: num(e.passwordChangedAt),
  };
}

// Gộp: tài khoản mới được thêm, tài khoản trùng thì giữ bản cập nhật sau cùng.
export function mergeData(current, incoming) {
  const map = new Map(current.entries.map((e) => [e.id, e]));
  let added = 0, updated = 0;
  for (const e of incoming.entries) {
    const cur = map.get(e.id);
    if (!cur) { map.set(e.id, e); added++; }
    else if ((e.updatedAt || 0) > (cur.updatedAt || 0)) { map.set(e.id, e); updated++; }
  }
  return { data: { ...current, entries: [...map.values()] }, added, updated };
}
