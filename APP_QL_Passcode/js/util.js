// Tiện ích chung: tạo DOM an toàn (không dùng innerHTML với dữ liệu người dùng), icon, định dạng.

export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'style') Object.entries(v).forEach(([p, val]) => el.style.setProperty(p, val));
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  lock: [['rect', 5, 11, 14, 10, 2], ['path', 'M8 11V7a4 4 0 0 1 8 0v4']],
  plus: [['path', 'M12 5v14M5 12h14']],
  copy: [['rect', 9, 9, 11, 11, 2], ['path', 'M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1']],
  eye: [['path', 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z'], ['circle', 12, 12, 3]],
  eyeOff: [['path', 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z'], ['circle', 12, 12, 3], ['path', 'M3 3l18 18']],
  key: [['circle', 7.5, 15.5, 4.5], ['path', 'M10.7 12.3L20 3m-3 3l3 3m-6 0l2 2']],
  settings: [['path', 'M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1'], ['circle', 15, 6, 2], ['circle', 9, 12, 2], ['circle', 17, 18, 2]],
  search: [['circle', 11, 11, 7], ['path', 'M20 20l-3.5-3.5']],
  star: [['poly', '12,3 14.8,8.9 21,9.6 16.4,13.9 17.7,20 12,16.9 6.3,20 7.6,13.9 3,9.6 9.2,8.9']],
  back: [['path', 'M15 18l-6-6 6-6']],
  trash: [['path', 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13']],
  edit: [['path', 'M4 20h4L19 9l-4-4L4 16v4z']],
  refresh: [['path', 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7']],
  shield: [['path', 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6l8-3z']],
  face: [['path', 'M7 3H5a2 2 0 0 0-2 2v2M17 3h2a2 2 0 0 1 2 2v2M7 21H5a2 2 0 0 1-2-2v-2M17 21h2a2 2 0 0 0 2-2v-2M9 9v1M15 9v1M12 9v4h-1M9 16c1.7 1.3 4.3 1.3 6 0']],
  clock: [['circle', 12, 12, 9], ['path', 'M12 7v5l3 2']],
  download: [['path', 'M12 3v12m-5-5l5 5 5-5M4 21h16']],
  upload: [['path', 'M12 21V9m-5 5l5-5 5 5M4 3h16']],
  alert: [['path', 'M12 3l10 18H2L12 3zM12 10v4M12 17v.5']],
  spark: [['path', 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6']],
  link: [['path', 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5']],
  check: [['path', 'M5 12l5 5L20 7']],
};

export function icon(name, size = 22) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const [kind, ...a] of ICONS[name] || []) {
    let el;
    if (kind === 'path') { el = document.createElementNS(SVG_NS, 'path'); el.setAttribute('d', a[0]); }
    else if (kind === 'circle') { el = document.createElementNS(SVG_NS, 'circle'); el.setAttribute('cx', a[0]); el.setAttribute('cy', a[1]); el.setAttribute('r', a[2]); }
    else if (kind === 'rect') { el = document.createElementNS(SVG_NS, 'rect'); el.setAttribute('x', a[0]); el.setAttribute('y', a[1]); el.setAttribute('width', a[2]); el.setAttribute('height', a[3]); el.setAttribute('rx', a[4]); }
    else if (kind === 'poly') { el = document.createElementNS(SVG_NS, 'polygon'); el.setAttribute('points', a[0]); }
    svg.appendChild(el);
  }
  return svg;
}

export function uid() {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

export function fmtDate(ts) {
  if (!ts) return '—';
  return new Date(ts).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function daysAgo(ts) {
  if (!ts) return null;
  return Math.floor((Date.now() - ts) / 86400000);
}

export function relDays(ts) {
  const d = daysAgo(ts);
  if (d == null) return '';
  if (d === 0) return 'hôm nay';
  if (d === 1) return 'hôm qua';
  if (d < 30) return `${d} ngày trước`;
  if (d < 365) return `${Math.floor(d / 30)} tháng trước`;
  return `${Math.floor(d / 365)} năm trước`;
}
