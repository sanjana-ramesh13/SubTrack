/* Shared helpers: DOM, session, API, dates and money. */

const BASE = (window.SUBTRACK_API_BASE || '/api/v1').replace(/\/+$/, '');
const SESSION_KEY = 'subtrack.session';
export const MS_DAY = 86400000;

export const CATEGORIES = [
  ['entertainment', 'Entertainment'], ['productivity', 'Productivity'],
  ['health', 'Health'], ['education', 'Education'], ['other', 'Other'],
];
export const FREQUENCIES = [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly']];
export const STATUSES = [['active', 'Active'], ['cancelled', 'Cancelled'], ['expired', 'Expired']];
export const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP'];
export const PER = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };
export const labelOf = (list, value) => list.find(([k]) => k === value)?.[1] ?? value;

export const state = {
  token: null, user: null, subs: [], loaded: false, slow: false, loadError: null, flash: null, flashKind: '',
  query: '', status: 'active', category: 'all', sort: 'renewal', currency: null, month: 0, insights: null, chat: [], aiSettings: null,
};

/* ---------- DOM (text is always inserted as text, never HTML) ---------- */

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(2)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

const ICONS = {
  overview: '<path d="M4 13h6V4H4zM14 20h6V4h-6zM4 20h6v-3H4z"/>',
  list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  calendar: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  out: '<path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9"/>',
  left: '<path d="m14 6-6 6 6 6"/>',
  right: '<path d="m10 6 6 6-6 6"/>',
  alert: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4.5M12 16h.01"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>',
  spark: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m4 7 8 6 8-6"/>',
};

// Only ever called with the fixed names above, so innerHTML is safe here.
export function icon(name) {
  const el = h('span', { class: 'icon', 'aria-hidden': 'true' });
  el.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[name]}</svg>`;
  return el;
}

/* ---------- session ---------- */

export function loadSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY));
    if (s && s.token && s.user) { state.token = s.token; state.user = s.user; }
  } catch { /* ignore corrupt storage */ }
}
export function saveSession() {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify({ token: state.token, user: state.user })); } catch { /* storage unavailable */ }
}
export function clearSession() {
  Object.assign(state, {
    token: null, user: null, subs: [], loaded: false, slow: false, loadError: null,
    query: '', status: 'active', category: 'all', sort: 'renewal', currency: null, month: 0, insights: null, chat: [], aiSettings: null,
  });
  try { localStorage.removeItem(SESSION_KEY); } catch { /* storage unavailable */ }
}
export const userId = () => state.user && (state.user._id || state.user.id);

/* ---------- API ---------- */

const SESSION_ERROR = /jwt|invalid signature|invalid token|unauthorized access/i;

function apiError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

export async function api(path, { method = 'GET', body, auth = true } = {}) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(auth && state.token ? { Authorization: `Bearer ${state.token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw apiError(0, "Can't reach SubTrack. Check your connection and try again.");
  }
  let data = null;
  try { data = await res.json(); } catch { /* non-JSON body */ }
  if (res.ok) return data;

  const raw = (data && (data.error || data.message)) || '';
  if (auth && (res.status === 401 || SESSION_ERROR.test(raw))) {
    const e = apiError(401, 'Your session has ended. Sign in again.');
    e.sessionEnded = true;
    throw e;
  }
  if (res.status === 429) throw apiError(429, 'Too many requests. Wait a few seconds and try again.');
  if (res.status === 403 && !data?.error) throw apiError(403, `The server blocked this request (${raw || 'forbidden'}). Turn off any VPN or request-blocking extension and try again.`);
  throw apiError(res.status, raw || 'Something went wrong. Try again.');
}

/* ---------- dates (renewal dates are calendar dates, stored as midnight UTC) ---------- */

export const utcDay = (iso) => { const d = new Date(iso); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
export const todayDay = () => { const n = new Date(); return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()); };
export const daysUntil = (iso) => Math.round((utcDay(iso) - todayDay()) / MS_DAY);
export const toIso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const parseIso = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const fmt = (ms, options) => new Date(ms).toLocaleDateString('en-IN', { ...options, timeZone: 'UTC' });

export function fmtDate(ms) {
  const near = Math.abs(ms - todayDay()) < 180 * MS_DAY; // the year only helps for far-off dates
  return fmt(ms, { day: 'numeric', month: 'short', ...(near ? {} : { year: 'numeric' }) });
}

export function relDays(n) {
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 1 ? `in ${n} days` : `${-n} days ago`;
}

function clampDate(y, m, day) {
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(day, last));
}

// The nth billing date after a given date, anchored to its day so months don't drift.
function nthRenewal(startMs, freq, n) {
  const d = new Date(startMs);
  const y = d.getUTCFullYear(), m = d.getUTCMonth(), day = d.getUTCDate();
  switch (freq) {
    case 'daily': return startMs + n * MS_DAY;
    case 'weekly': return startMs + n * 7 * MS_DAY;
    case 'monthly': return clampDate(y, m + n, day);
    case 'yearly': return clampDate(y + n, m, day);
    default: return null;
  }
}

// The first billing date on or after `min`, counting forward from a start or renewal date.
export function nextRenewal(startMs, freq, min = todayDay()) {
  for (let n = 1; n <= 20000; n++) {
    const t = nthRenewal(startMs, freq, n);
    if (t == null) return null;
    if (t >= min) return t;
  }
  return null;
}

// Every payment date of a subscription between two days, both included.
export function payments(sub, from, to) {
  const anchor = utcDay(sub.renewalDate);
  const dates = [];
  for (let n = 0; n <= 20000; n++) {
    const t = nthRenewal(anchor, sub.frequency, n);
    if (t == null || t > to) break;
    if (t >= from) dates.push(t);
  }
  return dates;
}

// Matches the schedule in controllers/workflow.controllers.js.
export const reminderDates = (renewalMs) => [7, 5, 2, 1].map((d) => renewalMs - d * MS_DAY).filter((t) => t > Date.now());

/* ---------- money ---------- */

export function money(value, currency, { round = false } = {}) {
  const digits = round || Number.isInteger(value) ? 0 : 2;
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  } catch { return `${currency} ${value}`; }
}

export function monthlyCost({ price, frequency }) {
  return { daily: price * 365 / 12, weekly: price * 52 / 12, monthly: price, yearly: price / 12 }[frequency] || 0;
}

export function listText(items) {
  return items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0] || '';
}

/* ---------- toasts & confirm ---------- */

export function toast(message, kind = 'ok') {
  const el = h('div', { class: `toast ${kind}` }, h('span', null, message),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Dismiss', onclick: () => el.remove() }, icon('close')));
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), kind === 'ok' ? 4500 : 9000);
}

export function confirmAction({ title, message, confirmText, keepText = 'Keep it', danger = false }) {
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'confirm', 'aria-labelledby': 'confirm-title' });
    const finish = (value) => { dialog.close(); dialog.remove(); resolve(value); };
    dialog.append(
      h('h2', { id: 'confirm-title' }, title),
      h('p', null, message),
      h('div', { class: 'actions' },
        h('button', { class: 'btn ghost', type: 'button', onclick: () => finish(false) }, keepText),
        h('button', { class: `btn ${danger ? 'danger' : ''}`.trim(), type: 'button', onclick: () => finish(true) }, confirmText)));
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

/* ---------- motion (all skipped when the visitor prefers reduced motion) ---------- */

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// Rolls a number from one value to another. The last frame is always the exact final text.
export function countUp(el, from, to, format) {
  const run = {};
  el.countRun = run; // a newer call on the same element stops this one
  if (calm() || from === to) { el.textContent = format(to); return; }
  const start = performance.now();
  const step = (now) => {
    if (el.countRun !== run) return;
    const t = Math.min(Math.max((now - start) / 600, 0), 1);
    el.textContent = format(t === 1 ? to : from + (to - from) * (1 - (1 - t) ** 3));
    if (t < 1) requestAnimationFrame(step);
  };
  el.textContent = format(from);
  requestAnimationFrame(step);
}

export function celebrate() {
  if (calm()) return;
  const colors = ['#f2a71b', '#4f5ff0', '#d95926', '#199e70', '#9085e9'];
  const box = h('div', { class: 'confetti', 'aria-hidden': 'true' }, Array.from({ length: 44 }, (_, i) => h('i', {
    style: `left:${Math.random() * 100}%;background:${colors[i % colors.length]};animation-delay:${Math.random() * 0.4}s;--x:${Math.random() * 160 - 80}px;--r:${Math.random() * 900}deg`,
  })));
  document.body.append(box);
  setTimeout(() => box.remove(), 2600);
}

/* ---------- small shared pieces ---------- */

export function wordmark() {
  const mark = h('span', { class: 'mark', 'aria-hidden': 'true' });
  mark.innerHTML = '<svg viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#fff"/><path d="M6 16h20" stroke="#1F2BB0" stroke-opacity=".35" stroke-width="2"/><circle cx="21" cy="16" r="5" fill="#F2A71B"/></svg>';
  return h('span', { class: 'wordmark' }, mark, 'SubTrack');
}

export function field(label, control, hint, id = control.id) {
  return h('div', { class: 'field' }, h('label', { for: id }, label), control,
    hint ? h('p', { class: 'hint' }, hint) : null);
}

export function select(id, options, value, attrs = {}) {
  return h('select', { id, name: id, ...attrs }, options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
}

export const avatar = (sub) => h('span', { class: `avatar cat-${sub.category}`, 'aria-hidden': 'true' }, (sub.name.trim()[0] || '?').toUpperCase());
