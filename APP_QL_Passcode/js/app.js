// Giao diện app Kho Mật Khẩu.
import { h, icon, fmtDate, relDays, daysAgo, uid } from './util.js';
import * as V from './vault.js';
import * as G from './generator.js';
import * as T from './totp.js';
import * as W from './webauthn.js';

const APP_VERSION = '1.0.0';
const CATEGORIES = ['Ngân hàng', 'Mạng xã hội', 'Email', 'Mua sắm', 'Công việc', 'Game & Giải trí', 'Khác'];
const FILTER_ALL = 'Tất cả', FILTER_FAV = '★ Yêu thích', FILTER_WARN = '⚠ Cần xử lý';
const OLD_PASSWORD_DAYS = 365;

const root = document.getElementById('app');
const S = {
  header: null, dek: null, data: null,
  route: { name: 'list' },
  search: '', filter: FILTER_ALL,
  lastActivity: Date.now(), hiddenAt: 0,
  gen: { mode: 'random', ...G.DEFAULT_OPTIONS, words: 5, separator: '-', capitalize: true, addNumber: true },
};
let tickers = [];

// ================== Khởi động ==================

async function boot() {
  if (!window.isSecureContext || !crypto?.subtle) {
    root.replaceChildren(h('div', { class: 'center-screen' }, h('h1', null, 'Không thể chạy'),
      h('p', null, 'App cần chạy qua HTTPS để bảo mật. Hãy mở bằng đường link https.')));
    return;
  }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
  S.header = await V.loadHeader();
  render();
  setInterval(tick, 1000);
}

function tick() {
  for (const f of tickers) f();
  if (S.dek && Date.now() - S.lastActivity > S.data.settings.idleLockSec * 1000) lock();
}

// ================== Tự khoá & riêng tư ==================

['pointerdown', 'keydown', 'input', 'scroll'].forEach((ev) => document.addEventListener(ev, () => { S.lastActivity = Date.now(); }, { passive: true, capture: true }));

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    S.hiddenAt = Date.now();
    document.body.classList.add('privacy');
  } else {
    if (S.dek && Date.now() - S.hiddenAt >= S.data.settings.backgroundLockSec * 1000) lock();
    document.body.classList.remove('privacy');
    S.lastActivity = Date.now();
    tryClearClipboard();
  }
});
window.addEventListener('pagehide', () => { if (S.dek && S.data.settings.backgroundLockSec === 0) lock(); });

function lock() {
  S.dek = null;
  S.data = null;
  S.route = { name: 'list' };
  S.search = '';
  closeModal();
  render();
}

// ================== Clipboard tự xoá ==================

const CLIP_KEY = 'kmk-clip-deadline';

async function copyText(text, label = 'Đã copy') {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = h('textarea', { readonly: true, class: 'offscreen' });
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
  }
  const sec = S.data?.settings.clipboardClearSec ?? 30;
  localStorage.setItem(CLIP_KEY, String(Date.now() + sec * 1000));
  setTimeout(tryClearClipboard, sec * 1000 + 50);
  toast(`${label} — tự xoá sau ${sec} giây`);
}

function tryClearClipboard() {
  const deadline = Number(localStorage.getItem(CLIP_KEY) || 0);
  if (!deadline || Date.now() < deadline) return;
  navigator.clipboard?.writeText(' ').then(() => localStorage.removeItem(CLIP_KEY)).catch(() => {});
}
// Safari chỉ cho ghi clipboard khi người dùng chạm → thử xoá ở mỗi lần chạm.
document.addEventListener('pointerdown', tryClearClipboard, { capture: true });

// ================== Tiện ích giao diện ==================

function toast(msg, kind = '') {
  const t = h('div', { class: `toast ${kind}`, role: 'status' }, msg);
  document.body.appendChild(t);
  requestAnimationFrame(() => t.classList.add('show'));
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2600);
}

let modalEl = null;
function openModal(title, body, actions) {
  closeModal();
  modalEl = h('div', { class: 'modal-backdrop' },
    h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true' },
      h('h2', null, title), body,
      h('div', { class: 'modal-actions' }, actions)));
  document.body.appendChild(modalEl);
  const first = modalEl.querySelector('input');
  if (first) setTimeout(() => first.focus(), 50);
}
function closeModal() { modalEl?.remove(); modalEl = null; }

function busy(btn, text) {
  const old = [...btn.childNodes];
  btn.disabled = true;
  btn.replaceChildren(h('span', { class: 'spinner' }), text);
  return () => { btn.disabled = false; btn.replaceChildren(...old); };
}

function passwordInput({ placeholder = '', value = '', autocomplete = 'off', onInput, onEnter } = {}) {
  const input = h('input', {
    type: 'password', class: 'input mono', placeholder, value, autocomplete,
    autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
    onInput: (e) => onInput?.(e.target.value),
    onKeydown: (e) => { if (e.key === 'Enter') onEnter?.(); },
  });
  const btn = h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Hiện/ẩn' }, icon('eye', 20));
  btn.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.replaceChildren(icon(show ? 'eyeOff' : 'eye', 20));
  });
  const wrap = h('div', { class: 'input-wrap' }, input, btn);
  wrap.input = input;
  return wrap;
}

function strengthMeter() {
  const bar = h('div', { class: 'meter-bar' });
  const label = h('span', { class: 'meter-label' });
  const el = h('div', { class: 'meter' }, h('div', { class: 'meter-track' }, bar), label);
  el.update = (pw) => {
    const s = G.strength(pw);
    bar.style.setProperty('width', pw ? `${Math.min(100, (s.bits / 90) * 100)}%` : '0');
    bar.dataset.level = s.level;
    label.textContent = pw ? `${s.label} · ~${s.bits} bit` : '';
  };
  return el;
}

function field(labelText, ...children) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, labelText), ...children);
}

function askPassword({ title, message, confirm = false, minLength = 0, okText = 'Đồng ý', meter = false }) {
  return new Promise((resolve) => {
    let v1 = '', v2 = '';
    const err = h('p', { class: 'error' });
    const m = meter ? strengthMeter() : null;
    const submit = () => {
      if (minLength && v1.length < minLength) { err.textContent = `Cần ít nhất ${minLength} ký tự.`; return; }
      if (confirm && v1 !== v2) { err.textContent = 'Hai mật khẩu không khớp.'; return; }
      if (!v1) return;
      closeModal();
      resolve(v1);
    };
    const p1 = passwordInput({ placeholder: 'Mật khẩu', onInput: (v) => { v1 = v; m?.update(v); }, onEnter: confirm ? null : submit });
    const p2 = confirm ? passwordInput({ placeholder: 'Nhập lại', onInput: (v) => { v2 = v; }, onEnter: submit }) : null;
    openModal(title, h('div', null, message && h('p', { class: 'muted' }, message), p1, m, p2, err), [
      h('button', { class: 'btn ghost', onClick: () => { closeModal(); resolve(null); } }, 'Huỷ'),
      h('button', { class: 'btn primary', onClick: submit }, okText),
    ]);
  });
}

function askConfirm(title, message, okText = 'Đồng ý', danger = false) {
  return new Promise((resolve) => {
    openModal(title, h('p', { class: 'muted' }, message), [
      h('button', { class: 'btn ghost', onClick: () => { closeModal(); resolve(false); } }, 'Huỷ'),
      h('button', { class: `btn ${danger ? 'danger' : 'primary'}`, onClick: () => { closeModal(); resolve(true); } }, okText),
    ]);
  });
}

function askTyped(title, message, word) {
  return new Promise((resolve) => {
    const input = h('input', { class: 'input', placeholder: word, autocapitalize: 'characters', autocomplete: 'off' });
    openModal(title, h('div', null, h('p', { class: 'muted' }, message), input), [
      h('button', { class: 'btn ghost', onClick: () => { closeModal(); resolve(false); } }, 'Huỷ'),
      h('button', { class: 'btn danger', onClick: () => { const ok = input.value.trim().toUpperCase() === word; closeModal(); resolve(ok); } }, 'Xác nhận'),
    ]);
  });
}

function pickFile(accept) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, class: 'offscreen' });
    input.addEventListener('change', () => { resolve(input.files[0] || null); input.remove(); });
    document.body.appendChild(input);
    input.click();
  });
}

async function persistData() {
  S.data.updatedAt = Date.now();
  await V.saveData(S.dek, S.data);
}

function navigate(route) {
  S.route = route;
  render();
  window.scrollTo(0, 0);
}

// ================== Render ==================

function render() {
  tickers = [];
  let view;
  if (!S.header) view = screenSetup();
  else if (!S.dek) view = screenUnlock();
  else view = shell();
  if (view) root.replaceChildren(view);
}

// ---------- Thiết lập lần đầu ----------

function screenSetup(restored = null) {
  let pw = '', pw2 = '', agreed = false;
  const err = h('p', { class: 'error' });
  const meter = strengthMeter();
  const btn = h('button', { class: 'btn primary block' }, icon('lock', 20), 'Tạo kho mật khẩu');

  btn.addEventListener('click', async () => {
    err.textContent = '';
    if (pw.length < V.MIN_MASTER_LENGTH) return (err.textContent = `Mật khẩu chủ cần ít nhất ${V.MIN_MASTER_LENGTH} ký tự.`);
    if (G.strength(pw).level < 2) return (err.textContent = 'Mật khẩu chủ còn yếu. Hãy dài hơn hoặc trộn chữ hoa, số, ký tự đặc biệt.');
    if (pw !== pw2) return (err.textContent = 'Hai mật khẩu không khớp.');
    if (!agreed) return (err.textContent = 'Vui lòng đánh dấu xác nhận bên dưới.');
    const done = busy(btn, 'Đang mã hoá…');
    try {
      const r = await V.createVault(pw, restored);
      Object.assign(S, { header: r.header, dek: r.dek, data: r.data, route: { name: 'list' }, lastActivity: Date.now() });
      navigator.storage?.persist?.().catch(() => {});
      const masterPw = pw;
      pw = pw2 = '';
      render();
      offerBio(masterPw);
    } catch (e) {
      done();
      err.textContent = e.message;
    }
  });

  const restoreBtn = h('button', { class: 'btn ghost block' }, icon('upload', 20), 'Khôi phục từ file sao lưu');
  restoreBtn.addEventListener('click', async () => {
    const file = await pickFile('.vault,.json,application/json');
    if (!file) return;
    const bpw = await askPassword({ title: 'Mật khẩu sao lưu', message: `Nhập mật khẩu đã dùng khi xuất file “${file.name}”.`, okText: 'Giải mã' });
    if (!bpw) return;
    try {
      const data = await V.readBackup(await file.text(), bpw);
      root.replaceChildren(screenSetup(data));
      toast(`Đã đọc ${data.entries.length} tài khoản. Hãy đặt mật khẩu chủ.`);
    } catch (e) { toast(e.message, 'bad'); }
  });

  return h('div', { class: 'center-screen' },
    h('div', { class: 'brand' }, icon('shield', 44)),
    h('h1', null, 'Kho Mật Khẩu'),
    h('p', { class: 'muted' }, 'Mọi dữ liệu được mã hoá AES-256 và chỉ nằm trên iPhone này. Không có máy chủ, không gửi đi đâu cả.'),
    restored && h('div', { class: 'banner ok' }, icon('check', 18), `Đã nạp ${restored.entries.length} tài khoản từ bản sao lưu. Đặt mật khẩu chủ để hoàn tất.`),
    h('div', { class: 'card form' },
      field('Mật khẩu chủ (ít nhất 12 ký tự)', passwordInput({ autocomplete: 'new-password', onInput: (v) => { pw = v; meter.update(v); } })),
      meter,
      field('Nhập lại mật khẩu chủ', passwordInput({ autocomplete: 'new-password', onInput: (v) => { pw2 = v; } })),
      h('label', { class: 'check' },
        h('input', { type: 'checkbox', onChange: (e) => { agreed = e.target.checked; } }),
        h('span', null, 'Tôi hiểu: nếu quên mật khẩu chủ thì KHÔNG ai khôi phục được dữ liệu (chỉ còn cách dùng file sao lưu).')),
      err, btn),
    h('p', { class: 'tip' }, 'Gợi ý: dùng một câu dễ nhớ, ví dụ “Con meo nha toi an 3 con ca moi sang!”'),
    !restored && restoreBtn);
}

async function offerBio(masterPw) {
  if (!(await W.bioAvailable())) return;
  const ok = await askConfirm('Bật mở khoá bằng Face ID?', 'Hằng ngày anh mở app bằng Face ID. Mật khẩu chủ vẫn cần khi Face ID lỗi và định kỳ 14 ngày/lần để anh không quên.', 'Bật Face ID');
  if (ok) await enableBioFlow(masterPw);
}

async function enableBioFlow(masterPw) {
  try {
    const reg = await W.registerBio();
    if (!reg.prfOutput) {
      // Một số máy cần xác nhận Face ID lần 2 (phải bấm nút do yêu cầu của Safari).
      const go = await askConfirm('Xác nhận lần 2', 'Bấm “Tiếp tục” và quét Face ID thêm một lần để hoàn tất.', 'Tiếp tục');
      if (!go) return;
      reg.prfOutput = await W.getPrf(reg.credId, reg.prfSalt);
    }
    S.header = await V.enableBio(masterPw, reg);
    toast('Đã bật Face ID', 'ok');
    render();
  } catch (e) {
    if (e?.name === 'NotAllowedError') toast('Đã huỷ Face ID');
    else toast(e.message || 'Không bật được Face ID', 'bad');
  }
}

// ---------- Mở khoá ----------

function screenUnlock() {
  const header = S.header;
  let pw = '';
  const err = h('p', { class: 'error' });
  const info = h('p', { class: 'muted small' });
  const needPw = V.needsPasswordRecheck(header);
  const pwInput = passwordInput({ placeholder: 'Mật khẩu chủ', autocomplete: 'current-password', onInput: (v) => { pw = v; }, onEnter: () => btn.click() });
  const btn = h('button', { class: 'btn primary block' }, 'Mở khoá');

  const updateLock = () => {
    const left = Math.ceil(((S.header.lockUntil || 0) - Date.now()) / 1000);
    btn.disabled = left > 0;
    if (left > 0) info.textContent = `Nhập sai nhiều lần. Thử lại sau ${left >= 60 ? Math.ceil(left / 60) + ' phút' : left + ' giây'}.`;
    else if (S.header.failCount) {
      info.textContent = `Đã sai ${S.header.failCount} lần.` + (S.header.wipeOnFail ? ` Còn ${V.WIPE_AFTER_FAILS - S.header.failCount} lần trước khi kho bị XOÁ.` : '');
    } else info.textContent = '';
  };
  tickers.push(updateLock);
  updateLock();

  const onUnlocked = (r) => {
    Object.assign(S, { header: r.header, dek: r.dek, data: r.data, route: { name: 'list' }, lastActivity: Date.now() });
    navigator.storage?.persist?.().catch(() => {});
    render();
  };

  btn.addEventListener('click', async () => {
    if (!pw) return;
    err.textContent = '';
    const done = busy(btn, 'Đang kiểm tra…');
    try {
      onUnlocked(await V.unlockWithPassword(pw));
    } catch (e) {
      done();
      if (e.code === 'wiped') { S.header = null; render(); toast(e.message, 'bad'); return; }
      S.header = (await V.loadHeader()) || S.header;
      err.textContent = e.message;
      pwInput.input.value = ''; pw = '';
      updateLock();
    }
  });

  let bioBtn = null;
  if (header.bio && !needPw) {
    bioBtn = h('button', { class: 'btn primary block big' }, icon('face', 24), 'Mở bằng Face ID');
    bioBtn.addEventListener('click', async () => {
      err.textContent = '';
      try {
        const prf = await W.getPrf(header.bio.credId, header.bio.prfSalt);
        onUnlocked(await V.unlockWithBio(prf));
      } catch (e) {
        err.textContent = e?.name === 'NotAllowedError' ? 'Face ID bị huỷ hoặc không thành công.' : e.message;
      }
    });
  }

  const forgot = h('button', { class: 'link-btn' }, 'Quên mật khẩu chủ?');
  forgot.addEventListener('click', async () => {
    const ok = await askTyped('Quên mật khẩu chủ', 'Không có cách nào giải mã kho khi quên mật khẩu chủ. Anh chỉ có thể XOÁ kho hiện tại rồi khôi phục từ file sao lưu. Gõ XOA để xoá toàn bộ.', 'XOA');
    if (!ok) return;
    await V.wipeAll();
    S.header = null;
    render();
  });

  return h('div', { class: 'center-screen' },
    h('div', { class: 'brand locked' }, icon('lock', 44)),
    h('h1', null, 'Kho đã khoá'),
    needPw && header.bio && h('div', { class: 'banner' }, icon('clock', 18), `Đã ${V.PASSWORD_RECHECK_DAYS} ngày — nhập mật khẩu chủ một lần để chắc chắn anh vẫn nhớ.`),
    bioBtn,
    h('div', { class: 'card form' }, pwInput, err, info, btn),
    forgot);
}

// ---------- Khung chính ----------

function shell() {
  const r = S.route;
  const tab = ['generator', 'settings'].includes(r.name) ? r.name : 'list';
  const lockBtn = h('button', { class: 'icon-btn', 'aria-label': 'Khoá ngay', onClick: lock }, icon('lock'));
  let title = 'Kho Mật Khẩu', back = null, content;

  if (r.name === 'list') content = viewList();
  else if (r.name === 'detail') { const e = findEntry(r.id); if (!e) return navigate({ name: 'list' }); title = e.title; back = { name: 'list' }; content = viewDetail(e); }
  else if (r.name === 'edit') { const e = r.id ? findEntry(r.id) : null; title = e ? 'Sửa tài khoản' : 'Thêm tài khoản'; back = e ? { name: 'detail', id: e.id } : { name: 'list' }; content = viewEdit(e); }
  else if (r.name === 'generator') { title = 'Tạo mật khẩu'; content = viewGenerator(); }
  else if (r.name === 'settings') { title = 'Cài đặt'; content = viewSettings(); }

  const tabBtn = (name, ic, label) => h('button', { class: `tab ${tab === name ? 'active' : ''}`, onClick: () => navigate({ name }) }, icon(ic), h('span', null, label));

  return h('div', { class: 'shell' },
    h('header', { class: 'topbar' },
      back ? h('button', { class: 'icon-btn', 'aria-label': 'Quay lại', onClick: () => navigate(back) }, icon('back')) : h('span', { class: 'icon-spacer' }),
      h('h1', { class: 'topbar-title' }, title),
      lockBtn),
    h('main', { class: 'content' }, content),
    h('nav', { class: 'tabbar' }, tabBtn('list', 'key', 'Kho'), tabBtn('generator', 'spark', 'Tạo MK'), tabBtn('settings', 'settings', 'Cài đặt')));
}

const findEntry = (id) => S.data.entries.find((e) => e.id === id);

// ---------- Phân tích bảo mật ----------

function analyze() {
  const counts = new Map();
  for (const e of S.data.entries) if (e.password) counts.set(e.password, (counts.get(e.password) || 0) + 1);
  const issues = new Map();
  for (const e of S.data.entries) {
    const list = [];
    if (e.password && G.strength(e.password).level < 2) list.push('weak');
    if (e.password && counts.get(e.password) > 1) list.push('reused');
    if (e.password && daysAgo(e.passwordChangedAt || e.createdAt) > OLD_PASSWORD_DAYS) list.push('old');
    if (list.length) issues.set(e.id, list);
  }
  return issues;
}

const ISSUE_TEXT = { weak: 'Mật khẩu yếu', reused: 'Dùng trùng với tài khoản khác', old: `Hơn ${OLD_PASSWORD_DAYS / 365} năm chưa đổi` };

// ---------- Danh sách ----------

function viewList() {
  const issues = analyze();
  const listEl = h('div', { class: 'list' });

  const renderList = () => {
    const q = S.search.trim().toLowerCase();
    let items = S.data.entries.filter((e) => {
      if (S.filter === FILTER_FAV && !e.favorite) return false;
      if (S.filter === FILTER_WARN && !issues.has(e.id)) return false;
      if (![FILTER_ALL, FILTER_FAV, FILTER_WARN].includes(S.filter) && e.category !== S.filter) return false;
      if (!q) return true;
      return [e.title, e.username, e.url, e.notes].some((x) => x?.toLowerCase().includes(q));
    });
    items.sort((a, b) => (b.favorite - a.favorite) || a.title.localeCompare(b.title, 'vi'));
    if (!items.length) {
      listEl.replaceChildren(h('div', { class: 'empty' },
        S.data.entries.length ? 'Không tìm thấy tài khoản nào.' : h('div', null, h('p', null, 'Kho đang trống.'), h('p', { class: 'muted' }, 'Bấm nút + để lưu tài khoản đầu tiên.'))));
      return;
    }
    listEl.replaceChildren(...items.map((e) => h('button', { class: 'row', onClick: () => navigate({ name: 'detail', id: e.id }) },
      h('div', { class: 'avatar', 'data-c': String(hashColor(e.title)) }, (e.title.trim()[0] || '?').toUpperCase()),
      h('div', { class: 'row-main' },
        h('div', { class: 'row-title' }, e.title || '(không tên)', e.favorite && h('span', { class: 'star' }, icon('star', 14)), e.totp && h('span', { class: 'pill' }, '2FA')),
        h('div', { class: 'row-sub' }, e.username || e.category)),
      issues.has(e.id) && h('span', { class: 'warn-dot', title: 'Cần xử lý' }, icon('alert', 18)))));
  };

  const search = h('div', { class: 'search' }, icon('search', 18),
    h('input', { class: 'search-input', type: 'search', placeholder: 'Tìm tài khoản…', value: S.search, autocomplete: 'off', autocapitalize: 'off',
      onInput: (e) => { S.search = e.target.value; renderList(); } }));

  const filters = [FILTER_ALL, FILTER_FAV, ...(issues.size ? [FILTER_WARN] : []), ...CATEGORIES.filter((c) => S.data.entries.some((e) => e.category === c))];
  const chips = h('div', { class: 'chips' }, filters.map((f) => {
    const chip = h('button', { class: `chip ${S.filter === f ? 'active' : ''}` }, f === FILTER_WARN ? `${f} (${issues.size})` : f);
    chip.addEventListener('click', () => { S.filter = f; chips.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === chip)); renderList(); });
    return chip;
  }));

  const banners = [];
  const n = S.data.entries.length;
  const bk = S.data.lastBackupAt;
  if (n && (!bk || daysAgo(bk) > 30)) {
    banners.push(h('button', { class: 'banner warn', onClick: () => navigate({ name: 'settings' }) }, icon('download', 18),
      bk ? `Đã ${daysAgo(bk)} ngày chưa sao lưu. Bấm để xuất file sao lưu.` : 'Chưa có bản sao lưu nào. Mất máy là mất dữ liệu — bấm để sao lưu.'));
  }
  if (!S.header.bio) banners.push(h('button', { class: 'banner', onClick: () => navigate({ name: 'settings' }) }, icon('face', 18), 'Bật Face ID để mở app nhanh hơn.'));

  renderList();
  return h('div', null, banners, search, chips, listEl,
    h('button', { class: 'fab', 'aria-label': 'Thêm tài khoản', onClick: () => navigate({ name: 'edit', id: null }) }, icon('plus', 28)));
}

function hashColor(s) {
  let x = 0;
  for (const ch of s) x = (x * 31 + ch.codePointAt(0)) >>> 0;
  return x % 8;
}

// ---------- Chi tiết ----------

function secretValue(value, { mono = true } = {}) {
  const span = h('span', { class: `secret ${mono ? 'mono' : ''}` }, '••••••••••');
  let shown = false;
  const eye = h('button', { class: 'icon-btn', 'aria-label': 'Hiện/ẩn' }, icon('eye', 20));
  eye.addEventListener('click', () => {
    shown = !shown;
    span.textContent = shown ? value : '••••••••••';
    eye.replaceChildren(icon(shown ? 'eyeOff' : 'eye', 20));
  });
  return { span, eye };
}

function detailRow(label, valueEl, ...actions) {
  return h('div', { class: 'drow' }, h('div', { class: 'drow-main' }, h('div', { class: 'field-label' }, label), valueEl), h('div', { class: 'drow-actions' }, actions));
}

function copyBtn(text, label) {
  return h('button', { class: 'icon-btn', 'aria-label': 'Copy', onClick: () => copyText(text, label) }, icon('copy', 20));
}

function viewDetail(e) {
  const issues = analyze().get(e.id) || [];
  const rows = [];
  if (e.username) rows.push(detailRow('Tên đăng nhập', h('span', { class: 'value' }, e.username), copyBtn(e.username, 'Đã copy tên đăng nhập')));
  if (e.password) {
    const s = secretValue(e.password);
    const st = G.strength(e.password);
    rows.push(detailRow('Mật khẩu', h('div', null, s.span, h('div', { class: 'small muted' }, `${st.label} · đổi lần cuối ${relDays(e.passwordChangedAt || e.createdAt)}`)), s.eye, copyBtn(e.password, 'Đã copy mật khẩu')));
  }
  if (e.totp) rows.push(totpRow(e.totp));
  if (e.url) {
    const safe = /^https?:\/\//i.test(e.url) ? e.url : `https://${e.url}`;
    rows.push(detailRow('Website', h('a', { class: 'value link', href: safe, target: '_blank', rel: 'noopener noreferrer' }, e.url), copyBtn(e.url, 'Đã copy link')));
  }
  if (e.notes) {
    const s = secretValue(e.notes, { mono: false });
    s.span.classList.add('notes');
    rows.push(detailRow('Ghi chú', s.span, s.eye));
  }

  const history = [...(e.history || [])].sort((a, b) => b.changedAt - a.changedAt);
  const reusedWith = issues.includes('reused') ? S.data.entries.filter((x) => x.id !== e.id && x.password === e.password).map((x) => x.title) : [];

  const del = h('button', { class: 'btn danger-ghost block' }, icon('trash', 20), 'Xoá tài khoản');
  del.addEventListener('click', async () => {
    if (!(await askConfirm('Xoá tài khoản?', `Xoá “${e.title}” và toàn bộ lịch sử mật khẩu của nó. Không thể hoàn tác.`, 'Xoá', true))) return;
    S.data.entries = S.data.entries.filter((x) => x.id !== e.id);
    await persistData();
    toast('Đã xoá');
    navigate({ name: 'list' });
  });

  return h('div', null,
    h('div', { class: 'detail-head' },
      h('div', { class: 'avatar lg', 'data-c': String(hashColor(e.title)) }, (e.title.trim()[0] || '?').toUpperCase()),
      h('div', null, h('div', { class: 'detail-title' }, e.title), h('div', { class: 'muted small' }, e.category))),
    issues.length > 0 && h('div', { class: 'banner warn' }, icon('alert', 18),
      h('div', null, issues.map((i) => h('div', null, ISSUE_TEXT[i] + (i === 'reused' ? `: ${reusedWith.join(', ')}` : ''))))),
    h('div', { class: 'card' }, rows.length ? rows : h('p', { class: 'muted' }, 'Chưa có thông tin.')),
    h('button', { class: 'btn primary block', onClick: () => navigate({ name: 'edit', id: e.id }) }, icon('edit', 20), 'Sửa / Đổi mật khẩu'),
    h('h3', { class: 'section-title' }, icon('clock', 18), `Lịch sử mật khẩu (${history.length})`),
    h('div', { class: 'card' }, history.length
      ? history.map((x) => {
        const s = secretValue(x.password);
        return detailRow(`Dùng ${x.setAt ? 'từ ' + fmtDate(x.setAt) + ' ' : ''}đến ${fmtDate(x.changedAt)}`, s.span, s.eye, copyBtn(x.password, 'Đã copy mật khẩu cũ'));
      })
      : h('p', { class: 'muted small' }, 'Mỗi lần anh đổi mật khẩu, mật khẩu cũ sẽ được lưu lại ở đây.')),
    h('p', { class: 'muted small center' }, `Tạo: ${fmtDate(e.createdAt)} · Cập nhật: ${fmtDate(e.updatedAt)}`),
    del);
}

function totpRow(cfg) {
  const code = h('span', { class: 'otp mono' }, '··· ···');
  const ring = h('div', { class: 'otp-ring' });
  let current = '';
  const update = async () => {
    try {
      const r = await T.totp(cfg);
      current = r.code;
      code.textContent = r.code.length === 6 ? `${r.code.slice(0, 3)} ${r.code.slice(3)}` : r.code;
      ring.textContent = r.remaining;
      ring.style.setProperty('--p', `${(r.remaining / r.period) * 100}%`);
      ring.classList.toggle('low', r.remaining <= 5);
    } catch { code.textContent = 'Lỗi mã bí mật'; }
  };
  update();
  tickers.push(update);
  return detailRow('Mã 2FA', h('div', { class: 'otp-wrap' }, code, ring),
    h('button', { class: 'icon-btn', 'aria-label': 'Copy mã', onClick: () => current && copyText(current, 'Đã copy mã 2FA') }, icon('copy', 20)));
}

// ---------- Thêm / sửa ----------

function viewEdit(existing) {
  const e = existing ? structuredClone(existing) : {
    id: uid(), title: '', username: '', password: '', url: '', notes: '', category: 'Khác', favorite: false, totp: null, history: [],
    createdAt: Date.now(), updatedAt: Date.now(), passwordChangedAt: Date.now(),
  };
  const err = h('p', { class: 'error' });
  const meter = strengthMeter();
  meter.update(e.password);

  const title = h('input', { class: 'input', value: e.title, placeholder: 'vd. Vietcombank, Facebook, Gmail', autocomplete: 'off', onInput: (ev) => { e.title = ev.target.value; } });
  const user = h('input', { class: 'input', value: e.username, placeholder: 'Email, SĐT hoặc tên đăng nhập', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', onInput: (ev) => { e.username = ev.target.value; } });
  const pw = passwordInput({ value: e.password, onInput: (v) => { e.password = v; meter.update(v); } });
  const genBtn = h('button', { class: 'btn small', type: 'button' }, icon('spark', 18), 'Tạo mật khẩu mạnh');
  genBtn.addEventListener('click', () => {
    e.password = G.generatePassword({ length: 20 });
    pw.input.value = e.password;
    pw.input.type = 'text';
    meter.update(e.password);
  });
  const url = h('input', { class: 'input', value: e.url, placeholder: 'vd. facebook.com', inputmode: 'url', autocomplete: 'off', autocapitalize: 'off', onInput: (ev) => { e.url = ev.target.value.trim(); } });
  const cat = h('select', { class: 'input', onChange: (ev) => { e.category = ev.target.value; } },
    CATEGORIES.map((c) => h('option', { value: c, selected: c === e.category }, c)));
  const notes = h('textarea', { class: 'input', rows: 3, placeholder: 'Câu hỏi bảo mật, mã dự phòng, số tài khoản…', onInput: (ev) => { e.notes = ev.target.value; } });
  notes.value = e.notes;
  const fav = h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: e.favorite, onChange: (ev) => { e.favorite = ev.target.checked; } }), h('span', null, 'Đánh dấu yêu thích'));

  // 2FA
  let totpText = e.totp ? e.totp.secret : '';
  const totpPreview = h('div', { class: 'small muted' });
  const updateTotp = async () => {
    if (!totpText.trim()) { totpPreview.textContent = 'Để trống nếu tài khoản không dùng 2FA.'; return; }
    try {
      const p = T.parseTotpInput(totpText);
      const r = await T.totp(p.cfg);
      totpPreview.textContent = `✓ Hợp lệ — mã hiện tại: ${r.code}`;
    } catch (ex) { totpPreview.textContent = `✗ ${ex.message}`; }
  };
  const totpInput = h('input', { class: 'input mono', value: totpText, placeholder: 'Mã bí mật hoặc link otpauth://', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false',
    onInput: (ev) => { totpText = ev.target.value; updateTotp(); } });
  updateTotp();

  const save = h('button', { class: 'btn primary block' }, icon('check', 20), 'Lưu');
  save.addEventListener('click', async () => {
    err.textContent = '';
    if (!e.title.trim()) return (err.textContent = 'Vui lòng nhập tên dịch vụ.');
    if (totpText.trim()) {
      try {
        const p = T.parseTotpInput(totpText);
        e.totp = p.cfg;
        if (!e.username && p.account) e.username = p.account;
      } catch (ex) { return (err.textContent = `Mã 2FA: ${ex.message}`); }
    } else e.totp = null;

    const now = Date.now();
    if (existing && existing.password && existing.password !== e.password) {
      e.history = [{ password: existing.password, setAt: existing.passwordChangedAt || existing.createdAt, changedAt: now }, ...(e.history || [])].slice(0, 50);
      e.passwordChangedAt = now;
    }
    if (existing && !existing.password && e.password) e.passwordChangedAt = now;
    e.title = e.title.trim();
    e.updatedAt = now;

    const reused = e.password && S.data.entries.some((x) => x.id !== e.id && x.password === e.password);
    if (reused && !(await askConfirm('Mật khẩu bị trùng', 'Mật khẩu này đang được dùng cho tài khoản khác. Dùng chung mật khẩu rất nguy hiểm — lộ một chỗ là lộ tất cả. Vẫn lưu?', 'Vẫn lưu'))) return;

    const i = S.data.entries.findIndex((x) => x.id === e.id);
    if (i >= 0) S.data.entries[i] = e; else S.data.entries.push(e);
    await persistData();
    toast(existing && existing.password !== e.password ? 'Đã lưu — mật khẩu cũ đã vào lịch sử' : 'Đã lưu', 'ok');
    navigate({ name: 'detail', id: e.id });
  });

  return h('div', { class: 'card form' },
    field('Tên dịch vụ *', title),
    field('Nhóm', cat),
    field('Tên đăng nhập', user),
    field('Mật khẩu', pw), meter, genBtn,
    existing?.password && h('p', { class: 'small muted' }, 'Khi đổi mật khẩu, mật khẩu cũ sẽ tự động được lưu vào lịch sử.'),
    field('Website', url),
    field('Mã 2FA (tuỳ chọn)', totpInput), totpPreview,
    field('Ghi chú', notes),
    fav, err, save);
}

// ---------- Tạo mật khẩu ----------

function viewGenerator() {
  const g = S.gen;
  const out = h('div', { class: 'gen-output mono' });
  const meter = strengthMeter();
  let value = '';

  const regenerate = () => {
    value = g.mode === 'random'
      ? G.generatePassword(g)
      : G.generatePassphrase(g);
    out.replaceChildren(...[...value].map((ch) => h('span', { class: /[0-9]/.test(ch) ? 'c-digit' : /[^a-zA-Z0-9]/.test(ch) ? 'c-sym' : '' }, ch)));
    if (g.mode === 'random') meter.update(value);
    else {
      const bits = Math.round(G.passphraseBits(g));
      meter.update(value);
      meter.querySelector('.meter-label').textContent = `Dễ nhớ · ~${bits} bit`;
    }
  };

  const opts = h('div', { class: 'card form' });
  const renderOpts = () => {
    const toggle = (key, label) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: g[key], onChange: (ev) => { g[key] = ev.target.checked; regenerate(); } }), h('span', null, label));
    const modeSeg = h('div', { class: 'segmented' },
      ['random', 'phrase'].map((m) => h('button', { class: g.mode === m ? 'active' : '', onClick: () => { g.mode = m; renderOpts(); regenerate(); } }, m === 'random' ? 'Ngẫu nhiên' : 'Dễ nhớ')));
    if (g.mode === 'random') {
      const lenLabel = h('span', { class: 'field-label' }, `Độ dài: ${g.length}`);
      opts.replaceChildren(modeSeg,
        h('div', { class: 'field' }, lenLabel, h('input', { type: 'range', min: 8, max: 64, value: g.length, class: 'range',
          onInput: (ev) => { g.length = +ev.target.value; lenLabel.textContent = `Độ dài: ${g.length}`; regenerate(); } })),
        toggle('lower', 'Chữ thường (a–z)'), toggle('upper', 'Chữ hoa (A–Z)'), toggle('digits', 'Số (0–9)'), toggle('symbols', 'Ký tự đặc biệt (!@#…)'), toggle('avoidAmbiguous', 'Bỏ ký tự dễ nhầm (0 O 1 l I)'));
    } else {
      const wLabel = h('span', { class: 'field-label' }, `Số từ: ${g.words}`);
      opts.replaceChildren(modeSeg,
        h('div', { class: 'field' }, wLabel, h('input', { type: 'range', min: 3, max: 8, value: g.words, class: 'range',
          onInput: (ev) => { g.words = +ev.target.value; wLabel.textContent = `Số từ: ${g.words}`; regenerate(); } })),
        field('Dấu nối', h('select', { class: 'input', onChange: (ev) => { g.separator = ev.target.value; regenerate(); } },
          [['-', 'Gạch ngang -'], ['.', 'Chấm .'], ['_', 'Gạch dưới _'], [' ', 'Khoảng trắng']].map(([v, l]) => h('option', { value: v, selected: g.separator === v }, l)))),
        toggle('capitalize', 'Viết hoa chữ đầu mỗi từ'), toggle('addNumber', 'Thêm số ở cuối'));
    }
  };
  renderOpts();
  regenerate();

  return h('div', null,
    h('div', { class: 'card' }, out, meter,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn ghost', onClick: regenerate }, icon('refresh', 20), 'Tạo lại'),
        h('button', { class: 'btn primary', onClick: () => copyText(value, 'Đã copy mật khẩu') }, icon('copy', 20), 'Copy'))),
    opts);
}

// ---------- Cài đặt ----------

function viewSettings() {
  const st = S.data.settings;
  const saveSetting = async (key, val) => { st[key] = val; await persistData(); toast('Đã lưu cài đặt'); };
  const select = (key, options) => h('select', { class: 'input', onChange: (ev) => saveSetting(key, +ev.target.value) },
    options.map(([v, l]) => h('option', { value: v, selected: st[key] === v }, l)));

  // Face ID
  const bioCard = h('div', { class: 'card' });
  W.bioAvailable().then((avail) => {
    const on = !!S.header.bio;
    const btn = h('button', { class: `btn block ${on ? 'ghost' : 'primary'}` }, icon('face', 20), on ? 'Tắt Face ID' : 'Bật Face ID');
    btn.addEventListener('click', async () => {
      if (on) {
        if (!(await askConfirm('Tắt Face ID?', 'Sau khi tắt, anh phải nhập mật khẩu chủ mỗi lần mở app.', 'Tắt'))) return;
        S.header = await V.disableBio();
        toast('Đã tắt Face ID');
        render();
        return;
      }
      const pw = await askPassword({ title: 'Xác nhận mật khẩu chủ', message: 'Cần mật khẩu chủ để liên kết Face ID với kho.', okText: 'Tiếp tục' });
      if (!pw) return;
      if (!(await V.verifyMasterPassword(pw))) return toast('Sai mật khẩu chủ', 'bad');
      await enableBioFlow(pw);
    });
    bioCard.replaceChildren(
      h('div', { class: 'setting-line' }, h('span', null, 'Mở khoá bằng Face ID'), h('span', { class: on ? 'tag ok' : 'tag' }, on ? 'Đang bật' : 'Đang tắt')),
      avail ? btn : h('p', { class: 'muted small' }, 'Trình duyệt này không hỗ trợ Face ID cho web app.'),
      h('p', { class: 'muted small' }, `Vẫn phải nhập mật khẩu chủ ${V.PASSWORD_RECHECK_DAYS} ngày/lần để anh không quên.`));
  });

  const wipeToggle = h('input', { type: 'checkbox', checked: S.header.wipeOnFail });
  wipeToggle.addEventListener('change', async () => {
    if (wipeToggle.checked && !(await askConfirm('Bật tự xoá?', `Nếu nhập sai mật khẩu chủ ${V.WIPE_AFTER_FAILS} lần liên tiếp, toàn bộ kho sẽ bị XOÁ VĨNH VIỄN. Chỉ bật khi anh có file sao lưu.`, 'Bật', true))) {
      wipeToggle.checked = false;
      return;
    }
    S.header = await V.setWipeOnFail(wipeToggle.checked);
    toast(wipeToggle.checked ? 'Đã bật tự xoá' : 'Đã tắt tự xoá');
  });

  const changePw = h('button', { class: 'btn ghost block' }, icon('key', 20), 'Đổi mật khẩu chủ');
  changePw.addEventListener('click', async () => {
    const oldPw = await askPassword({ title: 'Mật khẩu chủ hiện tại', okText: 'Tiếp tục' });
    if (!oldPw) return;
    if (!(await V.verifyMasterPassword(oldPw))) return toast('Sai mật khẩu chủ hiện tại', 'bad');
    const newPw = await askPassword({ title: 'Mật khẩu chủ mới', message: `Ít nhất ${V.MIN_MASTER_LENGTH} ký tự.`, confirm: true, minLength: V.MIN_MASTER_LENGTH, okText: 'Đổi', meter: true });
    if (!newPw) return;
    if (G.strength(newPw).level < 2) return toast('Mật khẩu chủ mới còn yếu', 'bad');
    try {
      S.header = await V.changeMasterPassword(oldPw, newPw);
      toast('Đã đổi mật khẩu chủ', 'ok');
    } catch (e) { toast(e.message, 'bad'); }
  });

  const exportBtn = h('button', { class: 'btn primary block' }, icon('download', 20), 'Xuất file sao lưu');
  exportBtn.addEventListener('click', async () => {
    const pw = await askPassword({
      title: 'Mật khẩu cho file sao lưu',
      message: 'File sao lưu được mã hoá bằng mật khẩu này (có thể dùng mật khẩu chủ hoặc một mật khẩu khác). Hãy ghi nhớ — mất là không mở được file.',
      confirm: true, minLength: V.MIN_MASTER_LENGTH, okText: 'Xuất', meter: true,
    });
    if (!pw) return;
    const done = busy(exportBtn, 'Đang mã hoá…');
    try {
      const text = await V.exportBackup(S.data, pw);
      const name = `KhoMatKhau-${new Date().toISOString().slice(0, 10)}.vault`;
      const file = new File([text], name, { type: 'application/octet-stream' });
      let shared = false;
      if (navigator.canShare?.({ files: [file] })) {
        try { await navigator.share({ files: [file], title: name }); shared = true; } catch (e) { if (e.name === 'AbortError') { done(); return; } }
      }
      if (!shared) {
        const a = h('a', { href: URL.createObjectURL(file), download: name, class: 'offscreen' });
        document.body.appendChild(a);
        a.click();
        setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
      }
      S.data.lastBackupAt = Date.now();
      await persistData();
      toast('Đã xuất sao lưu. Hãy lưu vào “Tệp” hoặc máy tính.', 'ok');
    } catch (e) { toast(e.message, 'bad'); }
    done();
    render();
  });

  const importBtn = h('button', { class: 'btn ghost block' }, icon('upload', 20), 'Nhập từ file sao lưu');
  importBtn.addEventListener('click', async () => {
    const file = await pickFile('.vault,.json,application/json');
    if (!file) return;
    const pw = await askPassword({ title: 'Mật khẩu sao lưu', message: `Nhập mật khẩu của file “${file.name}”.`, okText: 'Giải mã' });
    if (!pw) return;
    try {
      const incoming = await V.readBackup(await file.text(), pw);
      const r = V.mergeData(S.data, incoming);
      if (!(await askConfirm('Gộp dữ liệu?', `File có ${incoming.entries.length} tài khoản: ${r.added} mới, ${r.updated} bản mới hơn sẽ thay thế. Tài khoản hiện có không bị xoá.`, 'Gộp'))) return;
      S.data.entries = r.data.entries;
      await persistData();
      toast(`Đã nhập: ${r.added} mới, ${r.updated} cập nhật`, 'ok');
      render();
    } catch (e) { toast(e.message, 'bad'); }
  });

  const wipeBtn = h('button', { class: 'btn danger-ghost block' }, icon('trash', 20), 'Xoá toàn bộ dữ liệu');
  wipeBtn.addEventListener('click', async () => {
    if (!(await askTyped('Xoá toàn bộ?', 'Tất cả tài khoản, lịch sử và cài đặt sẽ bị xoá vĩnh viễn khỏi máy này. Gõ XOA để xác nhận.', 'XOA'))) return;
    await V.wipeAll();
    Object.assign(S, { header: null, dek: null, data: null });
    render();
  });

  const storageInfo = h('p', { class: 'muted small' });
  navigator.storage?.persisted?.().then((p) => { storageInfo.textContent = p ? '✓ iOS sẽ không tự xoá dữ liệu của app.' : 'Lưu ý: hãy mở app từ màn hình chính để iOS giữ dữ liệu lâu dài.'; });

  return h('div', null,
    h('h3', { class: 'section-title' }, icon('face', 18), 'Face ID'), bioCard,
    h('h3', { class: 'section-title' }, icon('lock', 18), 'Tự động khoá'),
    h('div', { class: 'card form' },
      field('Khi không thao tác', select('idleLockSec', [[30, '30 giây'], [60, '1 phút'], [120, '2 phút'], [300, '5 phút']])),
      field('Khi rời khỏi app', select('backgroundLockSec', [[0, 'Ngay lập tức'], [30, 'Sau 30 giây'], [60, 'Sau 1 phút'], [300, 'Sau 5 phút']])),
      field('Tự xoá mật khẩu đã copy sau', select('clipboardClearSec', [[15, '15 giây'], [30, '30 giây'], [60, '1 phút'], [120, '2 phút']]))),
    h('h3', { class: 'section-title' }, icon('shield', 18), 'Bảo mật'),
    h('div', { class: 'card form' },
      h('label', { class: 'check' }, wipeToggle, h('span', null, `Xoá sạch kho nếu nhập sai mật khẩu chủ ${V.WIPE_AFTER_FAILS} lần`)),
      changePw),
    h('h3', { class: 'section-title' }, icon('download', 18), 'Sao lưu'),
    h('div', { class: 'card form' },
      h('p', { class: 'muted small' }, S.data.lastBackupAt ? `Sao lưu gần nhất: ${fmtDate(S.data.lastBackupAt)} (${relDays(S.data.lastBackupAt)})` : 'Chưa sao lưu lần nào.'),
      exportBtn, importBtn,
      h('p', { class: 'muted small' }, 'Nên sao lưu mỗi tháng và sau khi đổi nhiều mật khẩu. Lưu file vào Tệp → “Trên iPhone” rồi chép sang máy tính/USB.')),
    h('h3', { class: 'section-title' }, icon('alert', 18), 'Vùng nguy hiểm'),
    h('div', { class: 'card form' }, wipeBtn),
    h('div', { class: 'about' },
      h('p', null, `Kho Mật Khẩu v${APP_VERSION} · ${S.data.entries.length} tài khoản`),
      h('p', null, 'Mã hoá AES-256-GCM · PBKDF2-SHA256 1.000.000 vòng · Không kết nối mạng'),
      storageInfo));
}

boot();
