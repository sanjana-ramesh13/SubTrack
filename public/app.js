/* SubTrack frontend. No build step; talks to /api/v1 on the same origin. */

import {
  CATEGORIES, MS_DAY, PER, STATUSES, api, avatar, clearSession, confirmAction, countUp, daysUntil, field, fmt, fmtDate, h, icon,
  labelOf, listText, loadSession, money, monthlyCost, nextRenewal, payments, relDays, saveSession, select, state, toast, toIso,
  todayDay, userId, utcDay, wordmark,
} from './core.js';
import { createForm } from './form.js';
import { landingView } from './landing.js';
import { assistantView } from './assistant.js';

const PAGES = { overview: 'Overview', subscriptions: 'Subscriptions', calendar: 'Calendar', assistant: 'Assistant' };
const NAV_ICONS = { overview: 'overview', subscriptions: 'list', calendar: 'calendar', assistant: 'spark' };

/* ---------- data ---------- */

const activeSubs = () => state.subs.filter((s) => s.status === 'active');
const overdueSubs = () => activeSubs().filter((s) => daysUntil(s.renewalDate) < -1); // the server moves dates on after a day
const byRenewal = (a, b) => utcDay(a.renewalDate) - utcDay(b.renewalDate);

function sumByCurrency(pairs) {
  const totals = {};
  for (const [currency, value] of pairs) totals[currency] = (totals[currency] || 0) + value;
  return Object.entries(totals).sort((a, b) => b[1] - a[1]);
}
const totalsText = (totals) => listText(totals.map(([c, v]) => money(v, c, { round: true }))) || 'Nothing';

function endSession(message, kind = '') {
  form.close();
  clearSession();
  shownTotal = 0;
  state.flash = message || null;
  state.flashKind = kind;
  if (location.hash === '#/signin') render({ focus: true });
  else location.hash = '#/signin';
}

async function fetchSubs() {
  const res = await api(`/subscriptions/users/${userId()}`);
  state.subs = res.data || [];
  state.loaded = true;
  state.loadError = null;
  state.intro = true;
  state.insights = null; // insights describe the old list
}

let loading = false;

async function loadSubs() {
  loading = true;
  state.loaded = false;
  state.slow = false;
  state.loadError = null;
  render();
  // The free hosting plan sleeps when idle, so the first request can take a while.
  const timer = setTimeout(() => { state.slow = true; render(); }, 4000);
  try {
    await fetchSubs();
  } catch (e) {
    if (e.sessionEnded) return endSession(e.message);
    state.loadError = e.message;
    state.loaded = true;
  } finally {
    clearTimeout(timer);
    loading = false;
  }
  render();
}

async function change(sub, request, message) {
  try {
    const res = await request();
    state.subs = res?.data ? state.subs.map((s) => (s._id === sub._id ? res.data : s)) : state.subs.filter((s) => s._id !== sub._id);
    render();
    const [text, kind] = message(res);
    toast(text, kind);
    return true;
  } catch (e) {
    if (e.sessionEnded) endSession(e.message);
    else toast(e.message, 'err');
    return false;
  }
}

async function cancelSub(sub) {
  if (!(await confirmAction({
    title: `Cancel ${sub.name}?`,
    message: 'SubTrack stops its reminders and moves it to your cancelled list. This does not cancel it with the provider, so do that with them separately.',
    confirmText: 'Cancel subscription',
  }))) return false;
  return change(sub, () => api(`/subscriptions/${sub._id}/cancel`, { method: 'PUT' }), () => [`${sub.name} cancelled. Cancel it with them too and you cut ${money(monthlyCost(sub) * 12, sub.currency, { round: true })} a year.`]);
}

async function deleteSub(sub) {
  if (!(await confirmAction({
    title: `Delete ${sub.name}?`,
    message: 'This removes it from SubTrack for good. To only stop the reminders, cancel it instead so you keep the history.',
    confirmText: 'Delete', danger: true,
  }))) return false;
  return change(sub, () => api(`/subscriptions/${sub._id}`, { method: 'DELETE' }).then(() => null), () => [`${sub.name} deleted.`]);
}

const scheduleMessage = (text, name) => (res) => (res.remindersRescheduled === false
  ? [`${name} was saved, but its reminders could not be scheduled yet. SubTrack will try again.`, 'warn'] : [text(res.data)]);

function followingRenewal(sub) {
  return nextRenewal(utcDay(sub.renewalDate), sub.frequency, todayDay() + MS_DAY);
}

const renewSub = (sub) => change(sub,
  () => api(`/subscriptions/${sub._id}`, { method: 'PUT', body: { renewalDate: toIso(followingRenewal(sub)) } }),
  scheduleMessage((s) => `${s.name} now renews on ${fmtDate(utcDay(s.renewalDate))}.`, sub.name));

const reactivateSub = (sub) => change(sub,
  () => api(`/subscriptions/${sub._id}`, {
    method: 'PUT', body: { status: 'active', ...(daysUntil(sub.renewalDate) <= 0 ? { renewalDate: toIso(followingRenewal(sub)) } : {}) },
  }),
  scheduleMessage((s) => `${s.name} is active again. It renews on ${fmtDate(utcDay(s.renewalDate))}.`, sub.name));

const updateSub = (sub, changes) => change(sub,
  () => api(`/subscriptions/${sub._id}`, { method: 'PUT', body: changes }),
  scheduleMessage((s) => `${s.name} updated.`, sub.name));

const SUB_ACTIONS = { cancel: cancelSub, delete: deleteSub, reactivate: reactivateSub, update: updateSub };

function signOut() {
  api('/auth/signout', { method: 'POST', auth: false }).catch(() => {});
  endSession();
}

function exportCsv(list) {
  const cell = (v) => {
    let text = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`; // stops spreadsheets running it as a formula
    return `"${text.replaceAll('"', '""')}"`;
  };
  const rows = [['Name', 'Price', 'Currency', 'Billed', 'Category', 'Paid with', 'Status', 'Started on', 'Next renewal'],
    ...list.map((s) => [s.name, s.price, s.currency, s.frequency, s.category, s.paymentMethod, s.status, toIso(utcDay(s.startDate)), toIso(utcDay(s.renewalDate))])];
  const url = URL.createObjectURL(new Blob(['\ufeff', rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv' }));
  h('a', { href: url, download: `subtrack-${toIso(todayDay())}.csv` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Exported ${list.length} ${list.length === 1 ? 'subscription' : 'subscriptions'}.`);
}

/* ---------- sign in / sign up ---------- */

const AUTH = {
  signin: { page: 'Sign in', title: 'Sign in', lead: 'See what renews next and what it costs.', button: 'Sign in', busy: 'Signing in…', path: '/auth/signin' },
  signup: { page: 'Create account', title: 'Create your account', lead: 'Add what you pay for and get an email before each renewal.', button: 'Create account', busy: 'Creating account…', path: '/auth/signup' },
  forgot: { page: 'Forgot password', title: 'Forgot your password?', lead: "Enter your email and we'll send you a link to choose a new one.", button: 'Send reset link', busy: 'Sending…', path: '/auth/forgot-password' },
  reset: { page: 'New password', title: 'Choose a new password', lead: 'This signs you out on all your devices.', button: 'Change password', busy: 'Changing password…', path: '/auth/reset-password' },
};

function authMode() {
  const [route, query] = location.hash.replace('#/', '').split('?');
  return { mode: Object.hasOwn(AUTH, route) ? route : 'signin', resetToken: new URLSearchParams(query).get('token') || '' };
}

function authView({ mode, resetToken }) {
  const text = AUTH[mode];
  const newPassword = mode === 'signup' || mode === 'reset';
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const name = h('input', { id: 'name', name: 'name', type: 'text', autocomplete: 'name', required: true, minlength: 3, maxlength: 50 });
  const email = h('input', { id: 'email', name: 'email', type: 'email', autocomplete: 'email', required: true });
  const password = h('input', {
    id: 'password', name: 'password', type: 'password', required: true,
    autocomplete: newPassword ? 'new-password' : 'current-password', minlength: newPassword ? 8 : null, maxlength: 100,
  });
  const reveal = h('button', {
    type: 'button', class: 'reveal', 'aria-pressed': 'false', 'aria-controls': 'password', 'aria-label': 'Show password',
    onclick: () => {
      const show = password.type === 'password';
      password.type = show ? 'text' : 'password';
      reveal.textContent = show ? 'Hide' : 'Show';
      reveal.setAttribute('aria-pressed', String(show));
    },
  }, 'Show');
  const submit = h('button', { class: 'btn', type: 'submit' }, text.button);
  const slow = h('p', { class: 'hint', role: 'status', hidden: true }, 'The server is waking up. This can take up to a minute.');
  const box = h('div', { class: 'auth-box' });

  const succeed = (res, body) => {
    if (mode === 'forgot') {
      box.replaceChildren(
        h('h1', { tabindex: '-1' }, 'Check your email'),
        h('p', { class: 'lead' }, `If ${body.email} has an account, a reset link is on its way. It works for 30 minutes. Check your spam folder too.`),
        h('a', { class: 'btn ghost', href: '#/signin' }, 'Back to sign in'));
      box.querySelector('h1').focus();
      return;
    }
    if (mode === 'reset') return endSession('Password changed. Sign in with your new password.', 'ok');
    const { token, user } = res.data;
    Object.assign(state, { token, user: { _id: user._id, name: user.name, email: user.email }, flash: null });
    saveSession();
    history.replaceState(null, '', '#/overview');
    loadSubs();
  };

  const onsubmit = async (e) => {
    e.preventDefault();
    error.hidden = true;
    submit.disabled = true;
    submit.textContent = text.busy;
    const timer = setTimeout(() => { slow.hidden = false; }, 4000);
    try {
      const body = {
        ...(mode === 'signup' ? { name: name.value.trim() } : {}),
        ...(mode === 'reset' ? { token: resetToken } : { email: email.value.trim() }),
        ...(mode === 'forgot' ? {} : { password: password.value }),
      };
      succeed(await api(text.path, { method: 'POST', body, auth: false }), body);
    } catch (err) {
      let msg = err.message;
      if (mode === 'signin' && err.status === 401) msg = 'That email or password is wrong. Try again.';
      if (mode === 'signup' && /already exists/i.test(msg)) msg = 'An account with that email already exists. Sign in instead.';
      const expired = mode === 'reset' && /reset link/i.test(msg);
      error.replaceChildren(msg, expired ? '. ' : '', expired ? h('a', { href: '#/forgot' }, 'Request a new link') : '');
      error.hidden = false;
      submit.disabled = false;
      submit.textContent = text.button;
    } finally {
      clearTimeout(timer);
      slow.hidden = true;
    }
  };

  box.append(
    h('h1', { tabindex: '-1' }, text.title),
    h('p', { class: 'lead' }, text.lead),
    state.flash ? h('p', { class: `flash ${state.flashKind}`, role: 'status' }, state.flash) : '',
    h('form', { onsubmit },
      mode === 'signup' ? field('Name', name) : null,
      mode !== 'reset' ? field('Email', email) : null,
      mode !== 'forgot' ? field(mode === 'reset' ? 'New password' : 'Password', h('div', { class: 'with-button' }, password, reveal), newPassword ? 'At least 8 characters.' : null, 'password') : null,
      mode === 'signin' ? h('a', { class: 'forgot', href: '#/forgot' }, 'Forgot password?') : null,
      error, submit, slow),
    h('p', { class: 'switch' },
      { signin: 'New to SubTrack? ', signup: 'Already have an account? ' }[mode] || '',
      h('a', { href: mode === 'signin' ? '#/signup' : '#/signin' }, { signin: 'Create an account', signup: 'Sign in' }[mode] || 'Back to sign in')));

  return h('main', { class: 'auth' },
    h('section', { class: 'auth-main' },
      h('div', { class: 'auth-top' },
        h('a', { class: 'home', href: '#/', 'aria-label': 'SubTrack home' }, wordmark()),
        h('a', { class: 'btn ghost small back', href: mode === 'forgot' || mode === 'reset' ? '#/signin' : '#/' }, icon('left'), 'Back')),
      box),
    h('aside', { class: 'auth-side' },
      h('div', { class: 'auth-pitch' },
        h('h2', null, 'Know before you pay'),
        h('p', null, 'SubTrack emails you four times before each renewal, so you have time to cancel.'),
        h('ol', null,
          ['7 days before', '5 days before', '2 days before', '1 day before'].map((when) => h('li', null, icon('mail'), when)),
          h('li', { class: 'last' }, icon('calendar'), 'Renewal day')))));
}

/* ---------- shared page pieces ---------- */

const addButton = () => h('button', { class: 'btn', type: 'button', onclick: () => form.open() }, icon('plus'), 'Add', h('span', { class: 'wide tail' }, 'subscription'));

const pageHead = (title, sub, ...actions) => h('header', { class: 'page-head' },
  h('div', null, h('h1', { tabindex: '-1' }, title), sub ? h('p', { class: 'muted' }, sub) : null),
  h('div', { class: 'head-actions' }, actions));

const emptyState = (title, text, ...actions) => h('div', { class: 'panel empty' }, h('h2', null, title), h('p', null, text), actions);

function dueText(sub) {
  const days = daysUntil(sub.renewalDate);
  const tone = days < 0 ? 'late' : days <= 7 ? 'soon' : '';
  return h('span', { class: `due ${tone}` }, days < 0 ? `was due ${relDays(days)}` : relDays(days));
}

function overdueNotice() {
  const late = overdueSubs().sort(byRenewal);
  if (!late.length) return null;
  return h('section', { class: 'notice', 'aria-label': 'Needs attention' },
    h('div', { class: 'notice-head' }, icon('alert'), h('p', null,
      h('strong', null, late.length === 1 ? 'One renewal date has passed. ' : `${late.length} renewal dates have passed. `),
      'Confirm the next date to keep getting reminders.')),
    h('ul', null, late.map((s) => h('li', null,
      h('span', { class: 'grow' }, s.name, ' ', h('span', { class: 'muted' }, `was due ${fmtDate(utcDay(s.renewalDate))}`)),
      h('button', { class: 'btn small', type: 'button', onclick: (e) => { e.currentTarget.disabled = true; renewSub(s).finally(render); } }, `Renewed, next is ${fmtDate(followingRenewal(s))}`),
      h('button', { class: 'btn small ghost', type: 'button', 'aria-label': `Edit ${s.name}`, onclick: () => form.open(s) }, 'Edit')))));
}

/* ---------- overview ---------- */

let shownTotal = 0;

function bigTotal(total, currency) {
  const format = (v) => money(v, currency, { round: true });
  const number = h('span', { 'aria-hidden': 'true' });
  countUp(number, shownTotal, total, format);
  shownTotal = total;
  return h('p', { class: 'big' }, number, h('span', { class: 'sr' }, format(total)));
}

function cutNote(currency) {
  const gone = state.subs.filter((s) => s.status === 'cancelled' && s.currency === currency);
  const yearly = gone.reduce((sum, s) => sum + monthlyCost(s) * 12, 0);
  return yearly ? h('p', { class: 'cut-note' }, h('strong', null, `${money(yearly, currency, { round: true })} a year cut`),
    ` by cancelling ${gone.length === 1 ? gone[0].name : `${gone.length} subscriptions`}.`) : null;
}

function spendPanel(active, currency, currencies) {
  const list = active.filter((s) => s.currency === currency);
  const total = list.reduce((sum, s) => sum + monthlyCost(s), 0);
  const cats = CATEGORIES.map(([key, label]) => [key, label, list.filter((s) => s.category === key).reduce((sum, s) => sum + monthlyCost(s), 0)]).filter(([, , v]) => v > 0);
  return h('section', { class: 'panel spend' },
    h('div', { class: 'panel-head' }, h('h2', null, 'Monthly cost'),
      currencies.length > 1 ? h('div', { class: 'segmented', role: 'group', 'aria-label': 'Currency' }, currencies.map((c) => h('button', {
        type: 'button', 'data-currency': c, 'aria-pressed': String(c === currency),
        onclick: () => { state.currency = c; render({ focusSel: `[data-currency="${c}"]` }); },
      }, c))) : null),
    bigTotal(total, currency),
    h('p', { class: 'muted' }, `${money(total * 12, currency, { round: true })} a year across ${list.length} ${list.length === 1 ? 'subscription' : 'subscriptions'}`),
    total ? h('div', { class: 'stack', 'aria-hidden': 'true' }, cats.map(([key, label, v]) => h('span', { class: `cat-${key}`, style: `flex-grow:${v / total}`, title: `${label}: ${money(v, currency, { round: true })} a month` }))) : null,
    h('ul', { class: 'cats' }, cats.map(([key, label, v]) => h('li', { class: `cat-${key}` },
      h('a', { href: '#/subscriptions', onclick: () => { state.category = key; state.status = 'active'; state.query = ''; } }, h('i', { class: 'swatch' }), label),
      h('span', { class: 'muted num' }, `${Math.round(v / total * 100) || '<1'}%`),
      h('span', { class: 'num' }, money(v, currency, { round: true }))))),
    cutNote(currency));
}

function upcomingPanel(active) {
  const today = todayDay(), end = today + 30 * MS_DAY;
  const next = active.map((s) => ({ s, date: payments(s, today, end)[0] })).filter((x) => x.date != null).sort((a, b) => a.date - b.date);
  const due = sumByCurrency(active.flatMap((s) => { const n = payments(s, today, end).length; return n ? [[s.currency, n * s.price]] : []; }));
  return h('section', { class: 'panel upcoming' },
    h('div', { class: 'panel-head' }, h('h2', null, 'Next 30 days'), h('a', { href: '#/calendar' }, 'Calendar')),
    h('p', { class: 'muted' }, `${totalsText(due)} due`),
    next.length ? h('ul', { class: 'agenda' }, next.slice(0, 7).map(({ s, date }) => agendaRow(s, date)))
      : h('p', { class: 'muted pad' }, 'No renewals in this period.'),
    next.length > 7 ? h('a', { class: 'more', href: '#/subscriptions' }, `${next.length - 7} more`) : null);
}

function agendaRow(s, date, note) {
  const days = Math.round((date - todayDay()) / MS_DAY);
  return h('li', null, h('button', { type: 'button', onclick: () => form.open(s) },
    h('span', { class: 'date' }, h('b', null, fmt(date, { day: 'numeric' })), fmt(date, { month: 'short' })),
    h('span', { class: 'grow' }, h('span', { class: 'name' }, s.name), h('span', { class: `due ${days >= 0 && days <= 7 ? 'soon' : ''}` }, note || relDays(days))),
    h('span', { class: 'num' }, money(s.price, s.currency))));
}

function monthsPanel(active, currency) {
  const list = active.filter((s) => s.currency === currency);
  const now = new Date(todayDay());
  const months = Array.from({ length: 6 }, (_, i) => {
    const first = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 1);
    const last = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i + 1, 0);
    const due = list.map((s) => [s, payments(s, Math.max(first, todayDay()), last).length * s.price]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    return { first, i, due, total: due.reduce((sum, [, v]) => sum + v, 0) };
  });
  const max = Math.max(...months.map((m) => m.total), 1);
  const barText = (v) => (max < 100000 ? money(v, currency, { round: true })
    : new Intl.NumberFormat('en-IN', { style: 'currency', currency, notation: 'compact', maximumFractionDigits: 1 }).format(v));
  const peak = months.reduce((a, b) => (b.total > a.total ? b : a));
  const tied = months.filter((m) => m.total === peak.total).length > 1;
  const summary = !peak.total ? 'Nothing due.' : tied ? `Up to ${money(peak.total, currency, { round: true })} a month.`
    : `${fmt(peak.first, { month: 'long' })} is the highest, mostly ${peak.due[0][0].name}.`;
  return h('section', { class: 'panel months' },
    h('div', { class: 'panel-head' }, h('h2', null, 'What each month will cost'), h('span', { class: 'muted' }, currency)),
    h('p', { class: 'muted' }, summary),
    h('ul', { class: 'bars' }, months.map((m) => {
      const name = m.i === 0 ? `Rest of ${fmt(m.first, { month: 'short' })}` : fmt(m.first, { month: 'short' });
      const top = m.due.slice(0, 4).map(([s, v]) => `${s.name} ${money(v, currency, { round: true })}`);
      return h('li', { tabindex: '0', 'aria-label': `${name}: ${money(m.total, currency, { round: true })}. ${top.join(', ')}` },
        h('span', { class: 'val num' }, barText(m.total)),
        h('span', { class: 'bar', style: `height:${m.total / max * 100}%` }),
        h('span', { class: 'lab' }, name),
        m.due.length ? h('span', { class: 'tip', 'aria-hidden': 'true' }, top.map((t) => h('span', null, t)), m.due.length > 4 ? h('span', null, `and ${m.due.length - 4} more`) : null) : null);
    })));
}

function overviewView() {
  const active = activeSubs();
  const head = pageHead('Overview', fmt(todayDay(), { weekday: 'long', day: 'numeric', month: 'long' }), addButton());
  if (!state.subs.length) {
    return [head, emptyState('Add your first subscription', 'Enter what you pay and when it started. SubTrack works out the next renewal and emails you 7, 5, 2 and 1 days before it.', addButton())];
  }
  if (!active.length) return [head, emptyState('No active subscriptions', 'Everything you track is cancelled or expired. Reactivate one, or add another.', h('a', { class: 'btn ghost', href: '#/subscriptions', onclick: () => { state.status = 'all'; } }, 'See all subscriptions'))];
  const counts = sumByCurrency(active.map((s) => [s.currency, 1]));
  const currencies = counts.map(([c]) => c);
  const currency = currencies.includes(state.currency) ? state.currency : currencies[0];
  const intro = state.intro;
  state.intro = false; // charts grow once after loading, not on every redraw
  return [head, overdueNotice(), h('div', { class: `overview ${intro ? 'intro' : ''}` }, spendPanel(active, currency, currencies), upcomingPanel(active), monthsPanel(active, currency))];
}

/* ---------- subscriptions ---------- */

const SORTS = {
  renewal: ['Next renewal', byRenewal],
  cost: ['Highest cost', (a, b) => a.currency.localeCompare(b.currency) || monthlyCost(b) - monthlyCost(a)],
  name: ['Name', (a, b) => a.name.localeCompare(b.name)],
};

function visibleSubs() {
  const q = state.query.trim().toLowerCase();
  return state.subs.filter((s) => (state.status === 'all' || s.status === state.status)
    && (state.category === 'all' || s.category === state.category)
    && (!q || `${s.name} ${s.paymentMethod} ${s.category}`.toLowerCase().includes(q)))
    .sort((a, b) => (a.status !== 'active') - (b.status !== 'active') || SORTS[state.sort][1](a, b));
}

function rowView(s) {
  const active = s.status === 'active';
  const act = (label, run, cls) => h('button', { type: 'button', class: cls, onclick: (e) => { e.currentTarget.closest('details').open = false; run(s); } }, label);
  return h('tr', { class: active ? '' : 'off' },
    h('td', { class: 'c-name' }, h('div', { class: 'who-cell' }, avatar(s), h('div', null,
      h('button', { type: 'button', class: 'name', onclick: () => form.open(s) }, s.name),
      h('div', { class: 'muted' }, labelOf(CATEGORIES, s.category))))),
    h('td', { class: 'c-due' }, active ? [h('span', null, fmtDate(utcDay(s.renewalDate))), dueText(s)] : h('span', { class: 'badge' }, labelOf(STATUSES, s.status))),
    h('td', { class: 'c-pay muted' }, s.paymentMethod),
    h('td', { class: 'c-cost num' }, h('span', null, money(s.price, s.currency)), h('span', { class: 'muted' }, `per ${PER[s.frequency]}`)),
    h('td', { class: 'c-menu' }, h('details', { class: 'menu' },
      h('summary', { class: 'icon-btn', 'aria-label': `Actions for ${s.name}` }, icon('more')),
      h('div', { class: 'menu-list' },
        act('Edit', form.open),
        active && daysUntil(s.renewalDate) <= 0 ? act('Mark as renewed', renewSub) : null,
        active ? act('Cancel subscription', cancelSub) : act('Reactivate', reactivateSub),
        act('Delete', deleteSub, 'danger')))));
}

function listView() {
  const list = visibleSubs();
  if (!list.length) {
    return emptyState('No matches', 'No subscriptions fit this search and these filters.',
      h('button', { class: 'btn ghost', type: 'button', onclick: () => { Object.assign(state, { query: '', status: 'all', category: 'all' }); render(); } }, 'Clear filters'));
  }
  const monthly = sumByCurrency(list.filter((s) => s.status === 'active').map((s) => [s.currency, monthlyCost(s)]));
  return h('div', { class: 'panel table-panel' },
    h('table', null,
      h('thead', null, h('tr', null, ['Subscription', 'Next renewal', 'Paid with', 'Price'].map((t, i) => h('th', { scope: 'col', class: i === 3 ? 'c-cost' : '' }, t)), h('th', null, h('span', { class: 'sr' }, 'Actions')))),
      h('tbody', null, list.map(rowView))),
    h('p', { class: 'table-foot muted', role: 'status' }, `${list.length} ${list.length === 1 ? 'subscription' : 'subscriptions'}${monthly.length ? `, ${totalsText(monthly)} a month` : ''}`));
}

function subscriptionsView() {
  if (!state.subs.length) return [pageHead('Subscriptions', null, addButton()), emptyState('Nothing here yet', 'Add a subscription to start tracking its renewals.', addButton())];
  const slot = h('div', null, listView());
  const refresh = () => slot.replaceChildren(listView());
  const count = (key) => state.subs.filter((s) => key === 'all' || s.status === key).length;
  return [
    pageHead('Subscriptions', null,
      h('button', { class: 'btn ghost', type: 'button', onclick: () => exportCsv(visibleSubs()) }, icon('download'), h('span', { class: 'wide' }, 'Export')), addButton()),
    overdueNotice(),
    h('div', { class: 'toolbar' },
      h('div', { class: 'segmented', role: 'group', 'aria-label': 'Status' }, [['active', 'Active'], ['cancelled', 'Cancelled'], ['expired', 'Expired'], ['all', 'All']]
        .filter(([key]) => key === 'active' || key === 'all' || count(key))
        .map(([key, label]) => h('button', {
          type: 'button', 'data-status': key, 'aria-pressed': String(state.status === key),
          onclick: () => { state.status = key; render({ focusSel: `[data-status="${key}"]` }); },
        }, label, h('span', { class: 'count' }, count(key))))),
      h('div', { class: 'search' }, icon('search'), h('input', { id: 'search', type: 'search', placeholder: 'Search', 'aria-label': 'Search subscriptions', value: state.query, oninput: (e) => { state.query = e.target.value; refresh(); } })),
      select('category', [['all', 'All categories'], ...CATEGORIES], state.category, { 'aria-label': 'Category', onchange: (e) => { state.category = e.target.value; refresh(); } }),
      select('sort', Object.entries(SORTS).map(([k, [label]]) => [k, `Sort: ${label}`]), state.sort, { 'aria-label': 'Sort by', onchange: (e) => { state.sort = e.target.value; refresh(); } })),
    slot];
}

/* ---------- calendar ---------- */

function calendarView() {
  const now = new Date(todayDay());
  const first = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + state.month, 1);
  const last = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + state.month + 1, 0);
  const from = Math.max(first, todayDay());
  const active = activeSubs();
  const daily = active.filter((s) => s.frequency === 'daily');
  const events = active.filter((s) => s.frequency !== 'daily').flatMap((s) => payments(s, first, last).map((date) => ({ s, date }))).sort((a, b) => a.date - b.date);
  const due = sumByCurrency(active.flatMap((s) => { const n = payments(s, from, last).length; return n ? [[s.currency, n * s.price]] : []; }));
  const move = (by, sel) => { state.month = by === 0 ? 0 : state.month + by; render({ focusSel: sel }); };
  const lead = (new Date(first).getUTCDay() + 6) % 7;
  const cells = Array.from({ length: Math.ceil((lead + new Date(last).getUTCDate()) / 7) * 7 }, (_, i) => first + (i - lead) * MS_DAY);

  return [
    pageHead('Calendar', null, addButton()),
    h('section', { class: 'panel calendar' },
      h('div', { class: 'panel-head' },
        h('div', null, h('h2', { 'aria-live': 'polite' }, fmt(first, { month: 'long', year: 'numeric' })),
          h('p', { class: 'muted' }, last < todayDay() ? 'This month has passed.' : `${totalsText(due)} ${state.month ? 'due' : 'still due'}`)),
        h('div', { class: 'cal-nav' },
          h('button', { class: 'icon-btn', type: 'button', id: 'cal-prev', 'aria-label': 'Previous month', onclick: () => move(-1, '#cal-prev') }, icon('left')),
          h('button', { class: 'btn small ghost', type: 'button', id: 'cal-today', onclick: () => move(0, '#cal-today') }, 'Today'),
          h('button', { class: 'icon-btn', type: 'button', id: 'cal-next', 'aria-label': 'Next month', onclick: () => move(1, '#cal-next') }, icon('right')))),
      h('div', { class: 'cal-grid', 'aria-hidden': 'true' },
        ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => h('span', { class: 'dow' }, d)),
        cells.map((day) => {
          const inMonth = day >= first && day <= last;
          const here = inMonth ? events.filter((e) => e.date === day) : [];
          return h('div', { class: ['day', inMonth ? '' : 'out', day === todayDay() ? 'today' : ''].join(' ').trim() },
            h('span', { class: 'n' }, new Date(day).getUTCDate()),
            here.slice(0, 2).map(({ s }) => h('button', { type: 'button', tabindex: '-1', class: `event cat-${s.category}`, title: `${s.name}, ${money(s.price, s.currency)}`, onclick: () => form.open(s) }, s.name)),
            here.length > 2 ? h('span', { class: 'event-more' }, `+${here.length - 2}`) : null);
        }))),
    h('section', { class: 'panel' }, h('h2', null, 'Renewals this month'),
      events.length ? h('ul', { class: 'agenda' }, events.map(({ s, date }) => agendaRow(s, date, date < todayDay() ? 'passed' : null))) : h('p', { class: 'muted pad' }, 'No renewals in this month.'),
      daily.length ? h('p', { class: 'muted pad' }, `Not shown: ${listText(daily.map((s) => s.name))}, billed every day.`) : null)];
}

/* ---------- app frame ---------- */

function skeleton() {
  return [h('div', { class: 'page-head' }, h('h1', { tabindex: '-1' }, PAGES[currentPage()])),
    h('div', { class: 'skeleton', role: 'status', 'aria-label': 'Loading your subscriptions' }, h('span'), h('span'), h('span')),
    state.slow ? h('p', { class: 'muted center' }, 'The server is waking up. This can take up to a minute.') : null];
}

function pageBody(page) {
  if (!state.loaded) return skeleton();
  if (state.loadError) return [pageHead(PAGES[page]), emptyState('Your subscriptions did not load', state.loadError, h('button', { class: 'btn', type: 'button', onclick: loadSubs }, 'Try again'))];
  return { overview: overviewView, subscriptions: subscriptionsView, calendar: calendarView, assistant: () => assistantView({ pageHead, endSession, render, actions: SUB_ACTIONS }) }[page]();
}

function appView(page) {
  const nav = h('nav', { 'aria-label': 'Main' }, Object.entries(PAGES).map(([key, label]) => h('a', { href: `#/${key}`, 'aria-current': key === page ? 'page' : null }, icon(NAV_ICONS[key]), label)));
  return h('div', { class: 'frame' },
    h('aside', { class: 'side' }, wordmark(), nav,
      h('div', { class: 'me' },
        h('div', { class: 'who' }, h('span', null, state.user.name), h('span', { class: 'muted' }, state.user.email)),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Sign out', title: 'Sign out', onclick: signOut }, icon('out')))),
    h('main', { class: 'page' }, pageBody(page)));
}

const currentPage = () => { const key = location.hash.replace('#/', ''); return Object.hasOwn(PAGES, key) ? key : 'overview'; };

function render({ focus = false, focusSel = null } = {}) {
  const root = document.getElementById('app');
  const auth = authMode();
  const page = currentPage();
  const inApp = state.token && auth.mode !== 'reset'; // a reset link must open even when signed in
  const landing = !state.token && /^(#\/?)?$/.test(location.hash);
  root.replaceChildren(inApp ? appView(page) : landing ? landingView() : authView(auth));
  document.title = landing ? 'SubTrack - Know before you pay' : `${inApp ? PAGES[page] : AUTH[auth.mode].page} - SubTrack`;
  if (focusSel) root.querySelector(focusSel)?.focus();
  else if (focus) root.querySelector('h1')?.focus({ preventScroll: true });
}

const form = createForm({ render, reload: fetchSubs, endSession });

// Close an open row menu when clicking elsewhere or pressing Escape.
const closeMenus = (except) => document.querySelectorAll('details.menu[open]').forEach((d) => { if (!except || !d.contains(except)) d.open = false; });
document.addEventListener('click', (e) => closeMenus(e.target));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    const open = document.querySelector('details.menu[open]');
    if (open) { closeMenus(); open.querySelector('summary').focus(); }
  }
  if (e.key === '/' && state.token && !e.target.closest('input, select, textarea, dialog')) {
    const search = document.getElementById('search');
    if (search) { e.preventDefault(); search.focus(); }
  }
});
window.addEventListener('hashchange', () => {
  if (authMode().mode !== 'signin') state.flash = null;
  render({ focus: true });
  window.scrollTo(0, 0);
  if (state.token && !state.loaded && !loading && authMode().mode !== 'reset') loadSubs();
});

loadSession();
render();
if (state.token && authMode().mode !== 'reset') loadSubs();
