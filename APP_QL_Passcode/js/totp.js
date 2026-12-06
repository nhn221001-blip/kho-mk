// Mã xác thực 2 lớp (TOTP, RFC 6238) — giống Google Authenticator.

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function cleanSecret(s) {
  return String(s).toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
}

export function base32Decode(input) {
  const s = cleanSecret(input);
  if (!s || /[^A-Z2-7]/.test(s)) throw new Error('Mã bí mật không hợp lệ (chỉ gồm A–Z và 2–7).');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of s) {
    value = (value << 5) | B32.indexOf(ch);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

const ALGOS = { 'SHA-1': 'SHA-1', SHA1: 'SHA-1', 'SHA-256': 'SHA-256', SHA256: 'SHA-256', 'SHA-512': 'SHA-512', SHA512: 'SHA-512' };

export function normalizeAlgorithm(a) {
  return ALGOS[String(a || 'SHA-1').toUpperCase()] || 'SHA-1';
}

export async function hotp(keyBytes, counter, { algorithm = 'SHA-1', digits = 6 } = {}) {
  const key = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: normalizeAlgorithm(algorithm) }, false, ['sign']);
  const msg = new Uint8Array(8);
  let c = counter;
  for (let i = 7; i >= 0; i--) { msg[i] = c & 0xff; c = Math.floor(c / 256); }
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, msg));
  const off = mac[mac.length - 1] & 0x0f;
  const bin = ((mac[off] & 0x7f) << 24) | (mac[off + 1] << 16) | (mac[off + 2] << 8) | mac[off + 3];
  return String(bin % 10 ** digits).padStart(digits, '0');
}

export async function totp(totpCfg, timeMs = Date.now()) {
  const period = totpCfg.period || 30;
  const counter = Math.floor(timeMs / 1000 / period);
  const code = await hotp(base32Decode(totpCfg.secret), counter, { algorithm: totpCfg.algorithm, digits: totpCfg.digits || 6 });
  const remaining = period - (Math.floor(timeMs / 1000) % period);
  return { code, remaining, period };
}

// Chấp nhận mã bí mật thuần hoặc link otpauth://totp/...
export function parseTotpInput(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (/^otpauth:\/\//i.test(raw)) {
    let u;
    try { u = new URL(raw); } catch { throw new Error('Link otpauth không hợp lệ.'); }
    if (u.host.toLowerCase() !== 'totp') throw new Error('Chỉ hỗ trợ loại TOTP (mã theo thời gian).');
    const p = u.searchParams;
    const label = decodeURIComponent(u.pathname.replace(/^\//, ''));
    const [labelIssuer, account] = label.includes(':') ? label.split(':', 2) : ['', label];
    const cfg = {
      secret: cleanSecret(p.get('secret') || ''),
      algorithm: normalizeAlgorithm(p.get('algorithm')),
      digits: parseInt(p.get('digits') || '6', 10),
      period: parseInt(p.get('period') || '30', 10),
    };
    base32Decode(cfg.secret);
    if (![6, 7, 8].includes(cfg.digits)) cfg.digits = 6;
    if (!(cfg.period > 0 && cfg.period <= 300)) cfg.period = 30;
    return { cfg, issuer: p.get('issuer') || labelIssuer || '', account: (account || '').trim() };
  }
  const secret = cleanSecret(raw);
  base32Decode(secret);
  return { cfg: { secret, algorithm: 'SHA-1', digits: 6, period: 30 }, issuer: '', account: '' };
}
