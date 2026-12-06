// Tạo mật khẩu ngẫu nhiên bằng bộ sinh số ngẫu nhiên mật mã (crypto.getRandomValues)
// và ước lượng độ mạnh mật khẩu.

const LOWER = 'abcdefghijklmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS = '0123456789';
const SYMBOLS = '!@#$%^&*()-_=+[]{};:,.?/~';
const AMBIGUOUS = /[O0oIl1|]/g;

// Số nguyên ngẫu nhiên đều trong [0, max) — loại bỏ mẫu lệch (rejection sampling).
export function randomInt(max) {
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  do { crypto.getRandomValues(buf); } while (buf[0] >= limit);
  return buf[0] % max;
}

function pick(chars) { return chars[randomInt(chars.length)]; }

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export const DEFAULT_OPTIONS = { length: 20, lower: true, upper: true, digits: true, symbols: true, avoidAmbiguous: true };

export function generatePassword(opts = {}) {
  const o = { ...DEFAULT_OPTIONS, ...opts };
  const strip = (s) => (o.avoidAmbiguous ? s.replace(AMBIGUOUS, '') : s);
  const sets = [];
  if (o.lower) sets.push(strip(LOWER));
  if (o.upper) sets.push(strip(UPPER));
  if (o.digits) sets.push(strip(DIGITS));
  if (o.symbols) sets.push(SYMBOLS);
  if (!sets.length) sets.push(strip(LOWER));
  const length = Math.max(sets.length, Math.min(128, o.length | 0));
  const all = sets.join('');
  // Đảm bảo có ít nhất 1 ký tự của mỗi nhóm được chọn.
  const chars = sets.map(pick);
  while (chars.length < length) chars.push(pick(all));
  return shuffle(chars).join('');
}

// Cụm từ dễ nhớ: các "từ" ghép từ âm tiết ngẫu nhiên, vd. "Bavo-Kemi-Rotu-Sela-7".
const CONS = 'bdfghklmnprstvz';
const VOWELS = 'aeiou';

export function generatePassphrase({ words = 5, separator = '-', capitalize = true, addNumber = true } = {}) {
  const list = [];
  for (let i = 0; i < words; i++) {
    let w = pick(CONS) + pick(VOWELS) + pick(CONS) + pick(VOWELS);
    if (capitalize) w = w[0].toUpperCase() + w.slice(1);
    list.push(w);
  }
  if (addNumber) list.push(String(randomInt(90) + 10));
  return list.join(separator);
}

export function passphraseBits({ words = 5, addNumber = true } = {}) {
  return words * Math.log2(15 * 5 * 15 * 5) + (addNumber ? Math.log2(90) : 0);
}

const COMMON = ['password', 'matkhau', '123456', 'qwerty', 'abc123', 'admin', 'iloveyou', 'letmein', 'welcome', 'anhyeuem', 'vietnam', 'abcdef', '111111', '000000'];

// Ước lượng entropy (bit). Đơn giản nhưng phạt các mẫu phổ biến.
export function estimateBits(pw) {
  if (!pw) return 0;
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/[0-9]/.test(pw)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) pool += 33;
  // Đếm độ dài "hiệu quả": bỏ ký tự lặp liên tiếp và chuỗi tăng/giảm dần.
  let eff = 0;
  for (let i = 0; i < pw.length; i++) {
    const c = pw.charCodeAt(i), p = pw.charCodeAt(i - 1), pp = pw.charCodeAt(i - 2);
    if (i > 0 && c === p) eff += 0.25;
    else if (i > 1 && c - p === p - pp && Math.abs(c - p) === 1) eff += 0.25;
    else eff += 1;
  }
  let bits = eff * Math.log2(pool || 1);
  const lower = pw.toLowerCase();
  for (const w of COMMON) if (lower.includes(w)) bits -= w.length * 3.5;
  if (/^[a-z]+[0-9]{1,4}$/i.test(pw)) bits *= 0.7;
  return Math.max(0, Math.round(bits));
}

export function strength(pw) {
  const bits = estimateBits(pw);
  if (bits < 36) return { bits, level: 0, label: 'Rất yếu' };
  if (bits < 50) return { bits, level: 1, label: 'Yếu' };
  if (bits < 64) return { bits, level: 2, label: 'Khá' };
  if (bits < 80) return { bits, level: 3, label: 'Mạnh' };
  return { bits, level: 4, label: 'Rất mạnh' };
}
