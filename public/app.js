/* SubTrack frontend. No build step; talks to /api/v1 on the same origin. */

const BASE = (window.SUBTRACK_API_BASE || '/api/v1').replace(/\/+$/, '');
const SESSION_KEY = 'subtrack.session';
const WINDOW_DAYS = 60;
const MS_DAY = 86400000;

const CATEGORIES = [
  ['entertainment', 'Entertainment'], ['productivity', 'Productivity'],
  ['education', 'Education'], ['health', 'Health'], ['other', 'Other'],
];
const STATUSES = [['active', 'Active'], ['expired', 'Expired'], ['cancelled', 'Cancelled']];
const FREQUENCIES = [['daily', 'Daily'], ['weekly', 'Weekly'], ['monthly', 'Monthly'], ['yearly', 'Yearly']];
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP'];
const PER = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' };
const PAYMENT_SUGGESTIONS = ['UPI', 'Visa', 'Mastercard', 'Debit card', 'Net banking', 'PayPal'];
const catLabel = (v) => (CATEGORIES.find(([k]) => k === v) || [, v])[1];

const state = { token: null, user: null, subs: [], loaded: false, loadError: null, filter: 'active', flash: null };

/* ---------- tiny DOM helper (text is always inserted as text, never HTML) ---------- */

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

/* ---------- session ---------- */

function loadSession() {
  try {
    const s = JSON.parse(localStorage.getItem(SESSION_KEY));
    if (s && s.token && s.user) { state.token = s.token; state.user = s.user; }
  } catch { /* ignore corrupt storage */ }
}
function saveSession() {
  try { localStorage.setItem(SESSION_KEY, JSON.stringify({ token: state.token, user: state.user })); } catch { /* storage unavailable */ }
}
function clearSession() {
  state.token = null; state.user = null; state.subs = []; state.loaded = false; state.loadError = null;
  try { localStorage.removeItem(SESSION_KEY); } catch { /* storage unavailable */ }
}
function endSession(message) {
  clearSession();
  state.flash = message || null;
  location.hash = '#/signin';
  render({ focus: true });
}
const userId = () => state.user && (state.user._id || state.user.id);

/* ---------- API ---------- */

const SESSION_ERROR = /jwt|invalid signature|invalid token|unauthorized access/i;

function apiError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

async function api(path, { method = 'GET', body, auth = true } = {}) {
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
    throw apiError(0, `Can't reach the server at ${BASE}. Check that the backend is running.`);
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

/* ---------- dates & money (renewal dates are calendar dates, compared in UTC) ---------- */

const utcDay = (iso) => { const d = new Date(iso); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
const todayDay = () => { const n = new Date(); return Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()); };
const todayUtcIso = () => new Date().toISOString().slice(0, 10);
const daysUntil = (iso) => Math.round((utcDay(iso) - todayDay()) / MS_DAY);
const toIso = (ms) => new Date(ms).toISOString().slice(0, 10);
const parseIso = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };

function fmtDate(ms) {
  const sameYear = new Date(ms).getUTCFullYear() === new Date().getFullYear();
  return new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }), timeZone: 'UTC' });
}

function relDays(n) {
  if (n === 0) return 'today';
  if (n === 1) return 'tomorrow';
  if (n === -1) return 'yesterday';
  return n > 1 ? `in ${n} days` : `${-n} days ago`;
}

function clampDate(y, m, day) {
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(day, last));
}

// The nth billing date after the start date, anchored to the start day so months don't drift.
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

function nextRenewal(startMs, freq) {
  const today = todayDay();
  for (let n = 1; n <= 6000; n++) {
    const t = nthRenewal(startMs, freq, n);
    if (t == null) return null;
    if (t >= today) return t;
  }
  return null;
}

function money(value, currency, { round = false } = {}) {
  const digits = round ? 0 : (Number.isInteger(value) ? 0 : 2);
  try {
    return new Intl.NumberFormat('en-IN', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  } catch { return `${currency} ${value}`; }
}

function monthlyEquivalent(sub) {
  switch (sub.frequency) {
    case 'daily': return sub.price * 365 / 12;
    case 'weekly': return sub.price * 52 / 12;
    case 'monthly': return sub.price;
    case 'yearly': return sub.price / 12;
    default: return null;
  }
}

/* ---------- toasts & confirm ---------- */

function toast(message, kind = 'ok') {
  const el = h('div', { class: `toast ${kind === 'ok' ? '' : kind}`.trim() }, message);
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), kind === 'ok' ? 4500 : 9000);
}

function confirmAction({ title, message, confirmText, danger = false }) {
  return new Promise((resolve) => {
    const dialog = h('dialog', { 'aria-labelledby': 'confirm-title' });
    const finish = (value) => { dialog.close(); dialog.remove(); resolve(value); };
    dialog.append(h('div', { class: 'body' },
      h('h2', { id: 'confirm-title' }, title),
      h('p', null, message),
      h('div', { class: 'actions' },
        h('button', { class: 'btn ghost', type: 'button', onclick: () => finish(false) }, 'Keep it'),
        h('button', { class: `btn ${danger ? 'danger' : ''}`.trim(), type: 'button', onclick: () => finish(true) }, confirmText))));
    dialog.addEventListener('cancel', (e) => { e.preventDefault(); finish(false); });
    document.body.append(dialog);
    dialog.showModal();
  });
}

/* ---------- shared view pieces ---------- */

function wordmark() {
  const mark = h('span', { 'aria-hidden': 'true' });
  mark.innerHTML = '<svg width="28" height="28" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#fff"/><path d="M6 16h20" stroke="#1F2BB0" stroke-opacity=".35" stroke-width="2"/><circle cx="21" cy="16" r="5" fill="#F2A71B"/></svg>';
  return h('span', { class: 'wordmark' }, mark, 'SubTrack');
}

function field(label, input, hint) {
  return h('div', { class: 'field' }, h('label', { for: input.id }, label), input, hint ? h('p', { class: 'hint' }, hint) : null);
}

function select(id, options, value) {
  return h('select', { id, name: id }, options.map(([v, text]) => h('option', { value: v, selected: v === value }, text)));
}

/* ---------- auth screens ---------- */

function authView(mode) {
  const signup = mode === 'signup';
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const name = h('input', { id: 'name', name: 'name', type: 'text', autocomplete: 'name', required: true, minlength: 3, maxlength: 50 });
  const email = h('input', { id: 'email', name: 'email', type: 'email', autocomplete: 'email', required: true });
  const password = h('input', {
    id: 'password', name: 'password', type: 'password', required: true,
    autocomplete: signup ? 'new-password' : 'current-password', minlength: signup ? 8 : null, maxlength: 100,
  });
  const label = signup ? 'Create account' : 'Sign in';
  const submit = h('button', { class: 'btn', type: 'submit' }, label);

  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      error.hidden = true;
      submit.disabled = true;
      submit.textContent = signup ? 'Creating account…' : 'Signing in…';
      try {
        const body = signup
          ? { name: name.value.trim(), email: email.value.trim(), password: password.value }
          : { email: email.value.trim(), password: password.value };
        const res = await api(signup ? '/auth/signup' : '/auth/signin', { method: 'POST', body, auth: false });
        const { token, user } = res.data;
        state.token = token;
        state.user = { _id: user._id, name: user.name, email: user.email };
        state.flash = null;
        saveSession();
        location.hash = '';
        render({ focus: true });
        loadSubs();
      } catch (err) {
        let msg = err.message;
        if (!signup && err.status === 404) msg = 'No account exists for that email. Check the address or create an account.';
        if (!signup && err.status === 401) msg = 'That password is wrong. Try again.';
        if (signup && /already exists/i.test(msg)) msg = 'An account with that email already exists. Sign in instead.';
        error.textContent = msg;
        error.hidden = false;
        submit.disabled = false;
        submit.textContent = label;
      }
    },
  },
  signup ? field('Name', name) : null,
  field('Email', email),
  field('Password', password, signup ? 'At least 8 characters.' : null),
  error, submit);

  return h('main', { class: 'auth' },
    h('div', { class: 'auth-brand' }, wordmark()),
    h('div', { class: 'auth-box' },
      h('h1', { tabindex: '-1' }, signup ? 'Create your account' : 'Sign in'),
      state.flash ? h('p', { class: 'flash', role: 'status', style: 'margin-bottom:16px' }, state.flash) : null,
      form,
      h('p', { class: 'switch' },
        signup ? 'Already have an account? ' : 'New to SubTrack? ',
        h('a', { class: 'link', href: signup ? '#/signin' : '#/signup' }, signup ? 'Sign in' : 'Create an account'))));
}

/* ---------- data actions ---------- */

async function fetchSubs() {
  const res = await api(`/subscriptions/users/${userId()}`);
  state.subs = res.data || [];
  state.loaded = true;
  state.loadError = null;
}

async function loadSubs() {
  state.loaded = false;
  state.loadError = null;
  render();
  try {
    await fetchSubs();
  } catch (e) {
    if (e.sessionEnded) return endSession(e.message);
    state.loadError = e.message;
    state.loaded = true;
  }
  render();
}

async function cancelSub(sub) {
  const ok = await confirmAction({
    title: `Cancel ${sub.name}?`,
    message: 'It moves to your cancelled list and SubTrack stops sending reminders for it. This does not cancel it with the provider, so do that with them separately.',
    confirmText: 'Cancel subscription',
  });
  if (!ok) return;
  try {
    const res = await api(`/subscriptions/${sub._id}/cancel`, { method: 'PUT' });
    state.subs = state.subs.map((s) => (s._id === sub._id ? res.data : s));
    render();
    toast(`${sub.name} cancelled. No more reminder emails for it.`);
  } catch (e) {
    if (e.sessionEnded) return endSession(e.message);
    toast(e.message, 'err');
  }
}

async function deleteSub(sub) {
  const ok = await confirmAction({
    title: `Delete ${sub.name}?`,
    message: 'This removes it from SubTrack for good. If you only want to stop the reminders, cancel it instead so you keep the history.',
    confirmText: 'Delete',
    danger: true,
  });
  if (!ok) return;
  try {
    await api(`/subscriptions/${sub._id}`, { method: 'DELETE' });
    state.subs = state.subs.filter((s) => s._id !== sub._id);
    render();
    toast(`${sub.name} deleted.`);
  } catch (e) {
    if (e.sessionEnded) return endSession(e.message);
    toast(e.message, 'err');
  }
}

async function signOut() {
  api('/auth/signout', { method: 'POST', auth: false }).catch(() => {});
  clearSession();
  state.flash = null;
  location.hash = '#/signin';
  render({ focus: true });
}

/* ---------- dashboard ---------- */

const activeSubs = () => state.subs.filter((s) => s.status === 'active');

function spendBreakdown(active) {
  const counts = {};
  for (const s of active) counts[s.currency] = (counts[s.currency] || 0) + 1;
  const main = Object.keys(counts).sort((a, b) => counts[b] - counts[a] || (a === 'INR' ? -1 : 1))[0];
  const byCat = {};
  let total = 0;
  for (const s of active) {
    const m = s.currency === main ? monthlyEquivalent(s) : null;
    if (m == null) continue;
    byCat[s.category] = (byCat[s.category] || 0) + m;
    total += m;
  }
  if (!total) return null;
  const entries = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  return h('div', { class: 'spend' },
    h('div', { class: 'spendbar', role: 'img', 'aria-label': `Monthly spend by category: ${entries.map(([c, v]) => `${catLabel(c)} ${money(v, main, { round: true })}`).join(', ')}` },
      entries.map(([c, v]) => h('span', { class: `seg cat-${c}`, style: `flex:${v}`, title: `${catLabel(c)}: ${money(v, main, { round: true })} a month` }))),
    h('ul', { class: 'legend' },
      entries.map(([c, v]) => h('li', { class: `cat-${c}` }, h('span', { class: 'sw' }), catLabel(c), h('span', { class: 'num' }, money(v, main, { round: true }))))),
    Object.keys(counts).length > 1 ? h('p', { class: 'fine' }, `The breakdown covers ${main} subscriptions only.`) : null);
}

function heroView() {
  const active = activeSubs();
  if (!active.length) {
    return h('section', { class: 'hero' },
      h('h1', { tabindex: '-1' }, state.subs.length ? 'No active subscriptions.' : 'Nothing tracked yet.'),
      state.loaded && !state.subs.length
        ? h('button', { class: 'btn saffron', onclick: () => openForm(null) }, 'Add your first subscription') : null);
  }
  const totals = {};
  for (const s of active) {
    const m = monthlyEquivalent(s);
    if (m != null) totals[s.currency] = (totals[s.currency] || 0) + m;
  }
  const amounts = Object.entries(totals).map(([c, v]) => money(v, c, { round: true }));
  const amountText = amounts.length > 1 ? `${amounts.slice(0, -1).join(', ')} and ${amounts.at(-1)}` : amounts[0];
  const count = `${active.length} ${active.length === 1 ? 'subscription' : 'subscriptions'}`;

  const upcoming = active.filter((s) => daysUntil(s.renewalDate) >= 0)
    .sort((a, b) => utcDay(a.renewalDate) - utcDay(b.renewalDate))[0];
  const passed = active.filter((s) => daysUntil(s.renewalDate) < 0).length;

  return h('section', { class: 'hero' },
    h('h1', { tabindex: '-1' }, amountText ? `You spend about ${amountText} a month on ${count}.` : `You have ${count}.`),
    upcoming ? h('p', { class: 'next num' },
      `Next to renew: ${upcoming.name}, ${relDays(daysUntil(upcoming.renewalDate))}, ${money(upcoming.price, upcoming.currency)}.`) : null,
    passed ? h('p', { class: 'note' },
      `${passed} active ${passed === 1 ? 'subscription has a renewal date' : 'subscriptions have renewal dates'} in the past, so no reminder emails will be sent for ${passed === 1 ? 'it' : 'them'}. Edit the date to fix that.`) : null,
    spendBreakdown(active));
}

function rowView(s) {
  const active = s.status === 'active';
  const days = daysUntil(s.renewalDate);
  const whenText = `${fmtDate(utcDay(s.renewalDate))}, ${relDays(days)}`;
  const tone = !active ? '' : days < 0 ? 'late' : days <= 7 ? 'soon' : '';

  let track;
  if (!active) {
    track = h('div', { class: 'track idle' }, h('span', { class: 'idle-text' }, s.status === 'cancelled' ? 'Cancelled' : 'Expired'));
  } else {
    const pct = Math.min(Math.max(days / WINDOW_DAYS, 0), 1) * 100;
    const left = pct > 55;
    track = h('div', { class: 'track' },
      h('div', { class: ['mark', tone, days > WINDOW_DAYS ? 'far' : '', left ? 'left' : ''].filter(Boolean).join(' '), style: left ? `right:${100 - pct}%` : `left:${pct}%` },
        h('span', { class: 'dot' }), h('span', { class: 'when' }, whenText)));
  }

  const menu = h('details', { class: 'menu' },
    h('summary', { 'aria-label': `More actions for ${s.name}` }, '⋯'),
    h('div', { class: 'menu-list' },
      active ? h('button', { type: 'button', onclick: () => cancelSub(s) }, 'Cancel subscription') : null,
      h('button', { type: 'button', class: 'danger', onclick: () => deleteSub(s) }, 'Delete')));

  return h('div', { class: `row cat-${s.category}`, role: 'row' },
    h('div', null,
      h('div', { class: 'sub-name' }, s.name),
      h('div', { class: 'sub-meta' }, catLabel(s.category), !active ? [' ', h('span', { class: 'status' }, s.status === 'cancelled' ? 'Cancelled' : 'Expired')] : null)),
    h('div', { class: 'cost' }, money(s.price, s.currency), s.frequency ? h('span', { class: 'per' }, `per ${PER[s.frequency]}`) : null),
    h('div', { class: 'track-cell' }, track),
    h('div', { class: 'paid' }, s.paymentMethod),
    h('div', { class: 'actions-cell' },
      h('button', { class: 'btn ghost small', type: 'button', 'aria-label': `Edit ${s.name}`, onclick: () => openForm(s) }, 'Edit'), menu),
    active ? h('div', { class: `when-text ${tone}` }, `Renews ${whenText}. Paid with ${s.paymentMethod}.`) : null);
}

function ledgerView() {
  if (!state.loaded) return h('div', { class: 'ledger' }, h('div', { class: 'state' }, h('p', null, 'Loading your subscriptions…')));
  if (state.loadError) {
    return h('div', { class: 'ledger' }, h('div', { class: 'state' },
      h('h2', null, 'Subscriptions did not load'), h('p', null, state.loadError),
      h('button', { class: 'btn ghost', onclick: loadSubs }, 'Try again')));
  }
  if (!state.subs.length) {
    return h('div', { class: 'ledger' }, h('div', { class: 'state' },
      h('h2', null, 'No subscriptions yet'),
      h('p', null, 'Enter what you pay and when it started. SubTrack works out the next renewal and emails you ahead of it.')));
  }
  const list = (state.filter === 'active' ? activeSubs() : [...state.subs])
    .sort((a, b) => ((a.status === 'active' ? 0 : 1) - (b.status === 'active' ? 0 : 1)) || (utcDay(a.renewalDate) - utcDay(b.renewalDate)));
  if (!list.length) {
    return h('div', { class: 'ledger' }, h('div', { class: 'state' }, h('p', null, 'No active subscriptions. Switch to All to see the rest.')));
  }
  return h('div', { class: 'ledger', role: 'table', 'aria-label': 'Subscriptions' },
    h('div', { class: 'row head', role: 'row' },
      h('div', null, 'Subscription'), h('div', null, 'Cost'),
      h('div', { class: 'track-head' }, h('span', null, 'Today'), h('span', null, '30 days'), h('span', null, '60 days')),
      h('div', null, 'Paid with'), h('div', null, '')),
    list.map(rowView));
}

function dashboardView() {
  const filterBtn = (key, label, count) => h('button', {
    type: 'button', 'data-filter': key, 'aria-pressed': String(state.filter === key),
    onclick: () => { state.filter = key; render({ focusSel: `[data-filter="${key}"]` }); },
  }, `${label} (${count})`);

  return h('div', null,
    h('header', { class: 'band' },
      h('div', { class: 'shell' },
        h('div', { class: 'topbar' },
          wordmark(),
          h('div', { class: 'who' },
            h('span', { class: 'name' }, state.user.name),
            h('button', { class: 'btn ghost small on-blue', onclick: signOut }, 'Sign out'))),
        heroView())),
    h('main', { class: 'shell content' },
      h('div', { class: 'toolbar' },
        h('div', { class: 'seg-ctl', role: 'group', 'aria-label': 'Filter by status' },
          filterBtn('active', 'Active', activeSubs().length), filterBtn('all', 'All', state.subs.length)),
        h('button', { class: 'btn', onclick: () => openForm(null) }, 'Add subscription')),
      ledgerView()),
    formDialog());
}

/* ---------- add / edit dialog ---------- */

let openForm = () => {};

function formDialog() {
  const todayIso = todayUtcIso();
  let renewalTouched = false;
  let editing = null;

  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const title = h('h2', { id: 'form-title' }, 'Add a subscription');
  const name = h('input', { id: 'f-name', name: 'name', type: 'text', required: true, minlength: 3, maxlength: 50, placeholder: 'Netflix' });
  const price = h('input', { id: 'f-price', name: 'price', type: 'number', required: true, min: 0, step: '0.01', inputmode: 'decimal' });
  const currency = select('f-currency', CURRENCIES.map((c) => [c, c]), 'INR');
  const frequency = select('f-frequency', FREQUENCIES, 'monthly');
  const category = select('f-category', CATEGORIES, 'entertainment');
  const status = select('f-status', STATUSES, 'active');
  const payment = h('input', { id: 'f-payment', name: 'paymentMethod', type: 'text', required: true, list: 'payment-list', autocomplete: 'off' });
  const start = h('input', { id: 'f-start', name: 'startDate', type: 'date', required: true, max: todayIso, value: todayIso });
  const renewal = h('input', { id: 'f-renewal', name: 'renewalDate', type: 'date', required: true });
  const submit = h('button', { class: 'btn', type: 'submit' }, 'Add subscription');
  const statusField = field('Status', status);
  const dialog = h('dialog', { id: 'form-dialog', 'aria-labelledby': 'form-title' });

  const recompute = () => {
    if (renewalTouched || !start.value) return;
    const next = nextRenewal(parseIso(start.value), frequency.value);
    if (next) renewal.value = toIso(next);
  };
  start.addEventListener('input', recompute);
  frequency.addEventListener('change', recompute);
  renewal.addEventListener('input', () => { renewalTouched = true; });

  openForm = (sub) => {
    editing = sub;
    error.hidden = true;
    submit.disabled = false;
    statusField.hidden = !sub;
    title.textContent = sub ? `Edit ${sub.name}` : 'Add a subscription';
    submit.textContent = sub ? 'Save changes' : 'Add subscription';
    if (sub) {
      name.value = sub.name; price.value = sub.price; currency.value = sub.currency || 'INR';
      frequency.value = sub.frequency || 'monthly'; category.value = sub.category; status.value = sub.status;
      payment.value = sub.paymentMethod;
      start.value = toIso(utcDay(sub.startDate)); renewal.value = toIso(utcDay(sub.renewalDate));
      renewalTouched = true;
    } else {
      name.value = ''; price.value = ''; payment.value = '';
      currency.value = 'INR'; frequency.value = 'monthly'; category.value = 'entertainment'; status.value = 'active';
      start.value = todayIso; renewalTouched = false; recompute();
    }
    dialog.showModal();
  };

  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      error.hidden = true;
      const fail = (m) => { error.textContent = m; error.hidden = false; };
      if (start.value > todayIso) return fail('The start date cannot be in the future.');
      if (renewal.value <= start.value) return fail('The renewal date must be after the start date.');

      const idle = editing ? 'Save changes' : 'Add subscription';
      submit.disabled = true; submit.textContent = editing ? 'Saving…' : 'Adding…';
      const payload = {
        name: name.value.trim(), price: Number(price.value), currency: currency.value,
        frequency: frequency.value, category: category.value, paymentMethod: payment.value.trim(),
        startDate: start.value, renewalDate: renewal.value,
        ...(editing ? { status: status.value } : {}),
      };

      try {
        if (editing) {
          const renewalChanged = payload.renewalDate !== toIso(utcDay(editing.renewalDate));
          const res = await api(`/subscriptions/${editing._id}`, { method: 'PUT', body: payload });
          state.subs = state.subs.map((s) => (s._id === editing._id ? res.data : s));
          dialog.close(); render();
          if (renewalChanged && res.data.status === 'active' && res.remindersRescheduled === false) {
            toast(`${res.data.name} was saved, but its reminders could not be rescheduled for the new date.`, 'warn');
          } else {
            toast(`${res.data.name} updated.`);
          }
        } else {
          const before = new Set(state.subs.map((s) => s._id));
          try {
            const res = await api('/subscriptions', { method: 'POST', body: payload });
            state.subs.push(res.data);
            dialog.close(); render();
            if (res.remindersScheduled === false) {
              toast(`${res.data.name} was saved, but its reminder emails could not be scheduled. Don't add it again.`, 'warn');
            } else {
              toast(`${res.data.name} added. Reminder emails are scheduled.`);
            }
          } catch (err) {
            if (err.sessionEnded || !(err.status >= 500)) throw err;
            // The server may have saved the subscription before failing to schedule reminders.
            await fetchSubs();
            const saved = state.subs.find((s) => !before.has(s._id));
            if (!saved) throw err;
            dialog.close(); render();
            toast(`${saved.name} was saved, but its reminder emails could not be scheduled. Don't add it again.`, 'warn');
          }
        }
      } catch (err) {
        if (err.sessionEnded) { dialog.close(); return endSession(err.message); }
        fail(err.message);
        submit.disabled = false; submit.textContent = idle;
      }
    },
  },
  title,
  field('Name', name),
  h('div', { class: 'grid2 money' }, field('Price', price), field('Currency', currency)),
  h('div', { class: 'grid2' }, field('Billed', frequency), field('Category', category)),
  field('Paid with', payment),
  h('datalist', { id: 'payment-list' }, PAYMENT_SUGGESTIONS.map((p) => h('option', { value: p }))),
  h('div', { class: 'grid2' },
    field('Started on', start),
    field('Next renewal', renewal, 'Worked out from the start date and billing period. Change it if your billing date differs.')),
  statusField,
  error,
  h('div', { class: 'actions' },
    h('button', { class: 'btn ghost', type: 'button', onclick: () => dialog.close() }, 'Cancel'), submit));

  dialog.append(form);
  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  return dialog;
}

/* ---------- routing & boot ---------- */

function currentRoute() {
  if (state.token) return 'app';
  return location.hash === '#/signup' ? 'signup' : 'signin';
}

function render({ focus = false, focusSel = null } = {}) {
  const root = document.getElementById('app');
  const route = currentRoute();
  root.replaceChildren(route === 'app' ? dashboardView() : authView(route));
  document.title = route === 'app' ? 'Subscriptions - SubTrack' : route === 'signup' ? 'Create account - SubTrack' : 'Sign in - SubTrack';
  if (focusSel) root.querySelector(focusSel)?.focus();
  else if (focus) root.querySelector('h1')?.focus();
}

// Close an open row menu when clicking elsewhere or pressing Escape.
document.addEventListener('click', (e) => {
  document.querySelectorAll('details.menu[open]').forEach((d) => { if (!d.contains(e.target)) d.removeAttribute('open'); });
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') document.querySelectorAll('details.menu[open]').forEach((d) => d.removeAttribute('open'));
});
window.addEventListener('hashchange', () => { if (!state.token) render({ focus: true }); });

loadSession();
render();
if (state.token) loadSubs();
