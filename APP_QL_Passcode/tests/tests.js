// Kiểm thử chạy trong trình duyệt: mở tests/index.html qua máy chủ localhost.
import * as C from '../js/crypto.js';
import * as T from '../js/totp.js';
import * as G from '../js/generator.js';
import * as V from '../js/vault.js';
import * as DB from '../js/db.js';

const tests = [];
const test = (name, fn) => tests.push({ name, fn });
const assert = (cond, msg) => { if (!cond) throw new Error(msg || 'assert failed'); };
const eq = (a, b, msg) => assert(a === b, `${msg || ''} expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);
const rejects = async (p, code) => {
  try { await p; } catch (e) { if (code) eq(e.code, code, 'error code'); return; }
  throw new Error('expected rejection');
};
const ITER = { iterations: 1000 }; // nhanh cho kiểm thử; app thật dùng 1.000.000

// ---- Mã hoá ----
test('AES-GCM mã hoá rồi giải mã ra đúng dữ liệu', async () => {
  const key = await C.deriveKeyFromPassword('mật khẩu thử', C.randomBytes(16), 1000);
  const box = await C.encryptJSON(key, { a: 'xin chào', n: 1 }, 'aad');
  const out = await C.decryptJSON(key, box, 'aad');
  eq(out.a, 'xin chào'); eq(out.n, 1);
});
test('AES-GCM từ chối khi sai AAD hoặc dữ liệu bị sửa', async () => {
  const key = await C.deriveKeyFromPassword('pw', C.randomBytes(16), 1000);
  const box = await C.encryptJSON(key, { a: 1 }, 'aad');
  await rejects(C.decryptJSON(key, box, 'other'));
  const ct = C.fromB64(box.ct); ct[0] ^= 1;
  await rejects(C.decryptJSON(key, { iv: box.iv, ct: C.toB64(ct) }, 'aad'));
});
test('Mật khẩu có dấu dạng NFC và NFD cho cùng khoá', async () => {
  const salt = C.randomBytes(16);
  const k1 = await C.deriveKeyFromPassword('Mật khẩu'.normalize('NFC'), salt, 1000);
  const k2 = await C.deriveKeyFromPassword('Mật khẩu'.normalize('NFD'), salt, 1000);
  const box = await C.encryptBytes(k1, new Uint8Array([1, 2, 3]), 'x');
  eq((await C.decryptBytes(k2, box, 'x')).join(), '1,2,3');
});
test('PBKDF2-SHA256 khớp vector chuẩn', async () => {
  // RFC 7914 §11: PBKDF2-HMAC-SHA256("passwd","salt",1,64) — so 16 byte đầu.
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode('passwd'), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('salt'), iterations: 1 }, base, 128));
  eq(Array.from(bits, (b) => b.toString(16).padStart(2, '0')).join(''), '55ac046e56e3089fec1691c22544b605');
});

// ---- TOTP (RFC 6238, khoá ASCII "12345678901234567890") ----
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
for (const [t, code] of [[59, '94287082'], [1111111109, '07081804'], [1234567890, '89005924'], [2000000000, '69279037']]) {
  test(`TOTP SHA-1 tại T=${t} = ${code}`, async () => {
    const r = await T.totp({ secret: RFC_SECRET, digits: 8, period: 30, algorithm: 'SHA-1' }, t * 1000);
    eq(r.code, code);
  });
}
test('TOTP SHA-256 khớp RFC 6238', async () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQGEZA'; // 32 byte
  eq((await T.totp({ secret, digits: 8, period: 30, algorithm: 'SHA-256' }, 59000)).code, '46119246');
});
test('Đọc link otpauth://', () => {
  const p = T.parseTotpInput('otpauth://totp/Google:anh%40gmail.com?secret=JBSWY3DPEHPK3PXP&issuer=Google&digits=6');
  eq(p.cfg.secret, 'JBSWY3DPEHPK3PXP'); eq(p.issuer, 'Google'); eq(p.account, 'anh@gmail.com');
});
test('Mã bí mật có khoảng trắng/chữ thường vẫn hợp lệ, ký tự lạ bị từ chối', () => {
  eq(T.parseTotpInput('jbsw y3dp ehpk 3pxp').cfg.secret, 'JBSWY3DPEHPK3PXP');
  let threw = false; try { T.parseTotpInput('abc$%'); } catch { threw = true; }
  assert(threw);
});

// ---- Tạo mật khẩu ----
test('Mật khẩu ngẫu nhiên đúng độ dài và có đủ nhóm ký tự', () => {
  for (let i = 0; i < 200; i++) {
    const pw = G.generatePassword({ length: 16 });
    eq(pw.length, 16);
    assert(/[a-z]/.test(pw) && /[A-Z]/.test(pw) && /[0-9]/.test(pw) && /[^a-zA-Z0-9]/.test(pw), pw);
    assert(!/[O0oIl1|]/.test(pw), 'có ký tự dễ nhầm: ' + pw);
  }
});
test('Mật khẩu chỉ số khi chỉ chọn số', () => {
  const pw = G.generatePassword({ length: 10, lower: false, upper: false, symbols: false, avoidAmbiguous: false });
  assert(/^[0-9]{10}$/.test(pw), pw);
});
test('randomInt phân bố đều (thống kê thô)', () => {
  const counts = new Array(6).fill(0);
  for (let i = 0; i < 60000; i++) counts[G.randomInt(6)]++;
  for (const c of counts) assert(c > 9300 && c < 10700, counts.join());
});
test('Đánh giá độ mạnh', () => {
  assert(G.strength('123456').level === 0);
  assert(G.strength('password1').level <= 1);
  assert(G.strength(G.generatePassword({ length: 20 })).level === 4);
});

// ---- Kho ----
test('Tạo kho → mở khoá đúng mật khẩu → dữ liệu khớp', async () => {
  await V.wipeAll();
  const pw = 'Con meo an ca 123!';
  const r = await V.createVault(pw, null, ITER);
  r.data.entries.push({ id: 'a1', title: 'Gmail', username: 'u', password: 'p@ss', history: [], createdAt: 1, updatedAt: 1 });
  await V.saveData(r.dek, r.data);
  const u = await V.unlockWithPassword(pw);
  eq(u.data.entries[0].title, 'Gmail');
  eq(u.data.entries[0].password, 'p@ss');
});
test('IndexedDB không chứa mật khẩu dạng rõ', async () => {
  const header = JSON.stringify(await DB.get('header'));
  const data = JSON.stringify(await DB.get('data'));
  assert(!header.includes('p@ss') && !data.includes('p@ss') && !data.includes('Gmail'));
});
test('Sai mật khẩu bị từ chối, đếm số lần sai và tạm khoá', async () => {
  for (let i = 0; i < 5; i++) await rejects(V.unlockWithPassword('sai mat khau ' + i), 'badpw');
  const h = await V.loadHeader();
  eq(h.failCount, 5);
  assert(h.lockUntil > Date.now(), 'phải bị tạm khoá');
  await rejects(V.unlockWithPassword('Con meo an ca 123!'), 'locked');
  h.lockUntil = 0; await DB.put('header', h);
  await V.unlockWithPassword('Con meo an ca 123!');
  eq((await V.loadHeader()).failCount, 0);
});
test('Tự xoá kho sau 10 lần sai (khi bật)', async () => {
  await V.setWipeOnFail(true);
  const h = await V.loadHeader(); h.failCount = 9; h.lockUntil = 0; await DB.put('header', h);
  await rejects(V.unlockWithPassword('sai'), 'wiped');
  eq(await V.loadHeader(), null);
});
test('Đổi mật khẩu chủ: mật khẩu cũ hết tác dụng', async () => {
  await V.wipeAll();
  await V.createVault('Mat khau cu 2026!', null, ITER);
  await V.changeMasterPassword('Mat khau cu 2026!', 'Mat khau moi 2027#', ITER);
  await rejects(V.unlockWithPassword('Mat khau cu 2026!'), 'badpw');
  const h = await V.loadHeader(); h.lockUntil = 0; await DB.put('header', h);
  await V.unlockWithPassword('Mat khau moi 2027#');
});
test('Face ID (giả lập PRF): đúng bí mật mở được, sai bị từ chối', async () => {
  const prf = C.randomBytes(32);
  await V.enableBio('Mat khau moi 2027#', { credId: 'x', prfSalt: 'y', prfOutput: prf });
  const r = await V.unlockWithBio(prf);
  assert(Array.isArray(r.data.entries));
  await rejects(V.unlockWithBio(C.randomBytes(32)), 'badbio');
});
test('Mật khẩu ngắn hơn 12 ký tự bị từ chối', async () => {
  await rejects(V.createVault('ngan', null, ITER), 'weak');
});

// ---- Sao lưu ----
test('Sao lưu → khôi phục ra đúng dữ liệu; sai mật khẩu thì không mở được', async () => {
  const data = V.emptyData();
  data.entries.push({ id: 'b1', title: 'Ngân hàng', username: 'me', password: 'Bí-mật-1', history: [{ password: 'cu', changedAt: 5, setAt: 1 }], createdAt: 1, updatedAt: 2, totp: { secret: RFC_SECRET } });
  const text = await V.exportBackup(data, 'Mat khau sao luu!', ITER);
  assert(!text.includes('Bí-mật-1') && !text.includes('Ngân hàng'), 'file sao lưu lộ dữ liệu');
  const back = await V.readBackup(text, 'Mat khau sao luu!');
  eq(back.entries[0].password, 'Bí-mật-1');
  eq(back.entries[0].history[0].password, 'cu');
  eq(back.entries[0].totp.digits, 6);
  await rejects(V.readBackup(text, 'sai'), 'badpw');
  await rejects(V.readBackup('{"x":1}', 'a'), 'format');
});
test('Gộp sao lưu: thêm mới, giữ bản cập nhật sau cùng', () => {
  const cur = { entries: [{ id: '1', title: 'A', updatedAt: 10 }, { id: '2', title: 'B', updatedAt: 10 }] };
  const inc = { entries: [{ id: '2', title: 'B2', updatedAt: 20 }, { id: '1', title: 'A-old', updatedAt: 5 }, { id: '3', title: 'C', updatedAt: 1 }] };
  const r = V.mergeData(cur, inc);
  eq(r.added, 1); eq(r.updated, 1);
  eq(r.data.entries.find((e) => e.id === '1').title, 'A');
  eq(r.data.entries.find((e) => e.id === '2').title, 'B2');
});

// ---- Chạy ----
// An toàn: không bao giờ chạy (và xoá) khi máy đang có kho thật.
if (await V.loadHeader()) {
  document.getElementById('summary').textContent = 'Đã dừng: máy này đang có kho mật khẩu. Kiểm thử sẽ xoá kho nên không chạy ở đây.';
  document.getElementById('summary').className = 'fail';
  throw new Error('vault exists — tests aborted');
}
const list = document.getElementById('results');
let pass = 0, fail = 0;
for (const t of tests) {
  const li = document.createElement('li');
  try { await t.fn(); li.className = 'pass'; li.textContent = '✓ ' + t.name; pass++; }
  catch (e) { li.className = 'fail'; li.textContent = `✗ ${t.name} — ${e.message}`; fail++; console.error(t.name, e); }
  list.appendChild(li);
}
await V.wipeAll();
document.getElementById('summary').textContent = `${pass}/${tests.length} đạt${fail ? `, ${fail} LỖI` : ''}`;
document.getElementById('summary').className = fail ? 'fail' : 'pass';
window.__testResult = { pass, fail, total: tests.length };
