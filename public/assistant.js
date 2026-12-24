/* Assistant page: AI spending insights and a chat about the user's own subscriptions. Answers come from the
   server (/api/v1/ai), which asks Google Gemini. Model text is always inserted as text, never as HTML. */

import { CATEGORIES, FREQUENCIES, api, fmtDate, h, icon, labelOf, money, parseIso, state, utcDay } from './core.js';

const STARTERS = [
  'How much do I spend each month?',
  'What renews in the next 7 days?',
  'Which subscription costs the most?',
  'How much do I spend on entertainment?',
];

const ACTIONS = { cancel: 'Cancel', downgrade: 'Downgrade', 'switch to yearly': 'Switch to yearly', review: 'Review' };

let insightsLoading = false;
let insightsError = null;
let chatPending = false;

export function assistantView({ pageHead, endSession, render, actions }) {
  const handle = (e) => {
    if (e.sessionEnded) { endSession(e.message); return null; }
    return e.message;
  };

  /* ---------- insights ---------- */

  const insightsSlot = h('div', { class: 'ai-insights', 'aria-live': 'polite' });

  const drawInsights = () => {
    const button = h('button', { class: 'btn', type: 'button', disabled: insightsLoading, onclick: getInsights },
      icon('spark'), insightsLoading ? 'Reviewing…' : state.insights ? 'Review again' : 'Get insights');
    const data = state.insights;
    // Native replaceChildren prints null as the text "null", so leave out the parts that are not shown.
    insightsSlot.replaceChildren(...[
      h('div', { class: 'panel-head' }, h('h2', null, 'Spending insights'), button),
      !data && !insightsLoading && !insightsError ? h('p', { class: 'muted' }, 'The assistant reviews your active subscriptions and looks for overlaps and ways to save.') : null,
      insightsLoading ? h('p', { class: 'muted' }, 'Reviewing your subscriptions. This takes a few seconds.') : null,
      insightsError ? h('p', { class: 'ai-error', role: 'alert' }, insightsError) : null,
      data ? insightsBody(data) : null,
    ].filter(Boolean));
  };

  async function getInsights() {
    insightsLoading = true;
    insightsError = null;
    drawInsights();
    try {
      const res = await api('/ai/insights', { method: 'POST', body: { language: navigator.language } });
      state.insights = res.data;
    } catch (e) {
      insightsError = handle(e);
      if (insightsError === null) return;
    } finally {
      insightsLoading = false;
    }
    drawInsights();
  }

  /* ---------- chat ---------- */

  const log = h('ol', { class: 'ai-log', 'aria-live': 'polite', 'aria-label': 'Conversation' });
  const input = h('textarea', { id: 'ai-question', rows: '2', maxlength: '1000', placeholder: 'Ask about your subscriptions', 'aria-label': 'Your question' });
  const send = h('button', { class: 'btn', type: 'submit' }, 'Send');
  const chips = h('div', { class: 'ai-starters' }, STARTERS.map((q) => h('button', { class: 'chip', type: 'button', onclick: () => ask(q) }, q)));

  const bubble = (m) => [
    h('li', { class: `ai-msg ${m.role}${m.error ? ' error' : ''}` },
      h('span', { class: 'sr' }, m.role === 'user' ? 'You: ' : 'Assistant: '), m.content),
    m.action ? h('li', { class: 'ai-action-item' }, actionCard(m, { actions, render })) : null,
  ].filter(Boolean);

  const drawChat = () => {
    log.replaceChildren(...state.chat.flatMap(bubble), ...(chatPending ? [h('li', { class: 'ai-msg model pending' }, 'Thinking…')] : []));
    chips.hidden = state.chat.length > 0;
    send.disabled = chatPending;
    log.scrollTop = log.scrollHeight;
  };

  async function ask(text) {
    const question = text.trim();
    if (!question || chatPending) return;
    state.chat.push({ role: 'user', content: question });
    input.value = '';
    chatPending = true;
    drawChat();
    try {
      // Failed turns are shown but not sent back as history.
      const messages = state.chat.filter((m) => !m.error).map(({ role, content }) => ({ role, content }));
      const res = await api('/ai/chat', { method: 'POST', body: { messages } });
      state.chat.push({ role: 'model', content: res.data.reply, action: res.data.action || null, actionState: res.data.action ? 'pending' : null });
    } catch (e) {
      const message = handle(e);
      if (message === null) return;
      state.chat.at(-1).error = true; // leave the failed question out of later history
      state.chat.push({ role: 'model', content: message, error: true });
    } finally {
      chatPending = false;
    }
    drawChat();
    input.focus();
  }

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(input.value); }
  });

  const chatPanel = h('section', { class: 'panel ai-chat' },
    h('div', { class: 'panel-head' }, h('h2', null, 'Ask about your subscriptions'),
      h('button', { class: 'btn ghost', type: 'button', onclick: () => { if (!chatPending) { state.chat = []; drawChat(); input.focus(); } } }, 'Clear')),
    log, chips,
    h('form', { class: 'ai-ask', onsubmit: (e) => { e.preventDefault(); ask(input.value); } }, input, send));

  /* ---------- AI in emails (opt-in) ---------- */

  const emailsSlot = h('div', { class: 'ai-emails' });
  const SWITCHES = [
    ['reminderTips', 'AI tip in reminder emails', 'One friendly line in the 7-day reminder, like how much you have paid so far.'],
    ['monthlySummary', 'Monthly summary email', 'On the 1st: your totals, what renews that month, what changed, and one tip.'],
  ];
  let settingsError = null;

  const drawEmails = () => {
    const s = state.aiSettings;
    emailsSlot.replaceChildren(...[
      h('h2', null, 'Emails'),
      h('p', { class: 'muted' }, 'Off by default. Turning one on sends your subscription list to Google Gemini once for each email.'),
      ...SWITCHES.map(([key, label, hint]) => h('label', { class: 'switch-row' },
        h('input', {
          type: 'checkbox', role: 'switch', checked: Boolean(s?.[key]), disabled: !s,
          onchange: (e) => saveSetting(key, e.currentTarget.checked),
        }),
        h('span', null, h('strong', null, label), h('span', { class: 'muted' }, hint)))),
      settingsError ? h('p', { class: 'ai-error', role: 'alert' }, settingsError) : null,
    ].filter(Boolean));
  };

  async function saveSetting(key, value) {
    settingsError = null;
    try {
      const res = await api('/ai/settings', { method: 'PUT', body: { [key]: value, language: navigator.language } });
      state.aiSettings = res.data;
    } catch (e) {
      settingsError = handle(e);
      if (settingsError === null) return;
    }
    drawEmails(); // on failure this puts the switch back
  }

  async function loadSettings() {
    try {
      state.aiSettings = (await api('/ai/settings')).data;
    } catch (e) {
      settingsError = handle(e);
      if (settingsError === null) return;
    }
    drawEmails();
  }

  drawInsights();
  drawChat();
  drawEmails();
  if (!state.aiSettings) loadSettings();

  return [
    pageHead('Assistant', 'Answers come from Google Gemini. Your subscription list (names, prices, dates) is sent to Google; your email and payment methods are not.'),
    h('div', { class: 'assistant' },
      h('div', { class: 'ai-column' }, h('section', { class: 'panel' }, insightsSlot), h('section', { class: 'panel' }, emailsSlot)),
      chatPanel),
  ];
}

function insightsBody(data) {
  return h('div', { class: 'ai-body' },
    data.totals.length ? h('ul', { class: 'ai-totals' }, data.totals.map((t) => h('li', null,
      h('strong', null, money(t.monthly, t.currency, { round: true })), ' a month · ',
      money(t.yearly, t.currency, { round: true }), ' a year'))) : null,
    data.summary ? h('p', null, data.summary) : null,
    data.overlaps.length ? [h('h3', null, 'Overlaps'), h('ul', { class: 'ai-list' }, data.overlaps.map((o) => h('li', null,
      h('strong', null, o.names.join(' + ')), h('span', { class: 'muted' }, o.reason))))] : null,
    data.suggestions.length ? [h('h3', null, 'Ways to save'), h('ul', { class: 'ai-list' }, data.suggestions.map((s) => h('li', null,
      h('strong', null, `${ACTIONS[s.action] || s.action} ${s.name}`,
        s.estimatedMonthlySaving > 0 ? h('span', { class: 'ai-save' }, ` save about ${money(s.estimatedMonthlySaving, s.currency, { round: true })} a month`) : null),
      h('span', { class: 'muted' }, s.reason))))] : null,
    !data.overlaps.length && !data.suggestions.length ? h('p', { class: 'muted' }, 'Nothing to change. Your subscriptions look lean.') : null);
}

/* ---------- a change the assistant proposes; nothing happens until the user clicks ---------- */

const FIELD_LABELS = {
  name: 'Name', price: 'Price', currency: 'Currency', frequency: 'Billed', category: 'Category',
  paymentMethod: 'Paid with', startDate: 'Started on', renewalDate: 'Next renewal',
};
const TITLES = { cancel: 'Cancel', reactivate: 'Reactivate', delete: 'Delete', update: 'Update' };
const BUTTONS = { cancel: (n) => `Cancel ${n}…`, reactivate: () => 'Reactivate', delete: (n) => `Delete ${n}…`, update: () => 'Save changes' };
const DONE = {
  cancel: (n) => `Done: ${n} is cancelled in SubTrack. Remember to cancel it with the provider too.`,
  reactivate: (n) => `Done: ${n} is active again.`,
  delete: (n) => `Done: ${n} is deleted.`,
  update: (n) => `Done: ${n} is updated.`,
};

function show(key, value, sub, changes) {
  if (value == null || value === '') return '—';
  if (key === 'price') return money(value, changes?.currency ?? sub.currency);
  if (key === 'frequency') return labelOf(FREQUENCIES, value);
  if (key === 'category') return labelOf(CATEGORIES, value);
  if (key === 'startDate' || key === 'renewalDate') return fmtDate(typeof value === 'string' && value.length === 10 ? parseIso(value) : utcDay(value));
  return String(value);
}

function actionCard(m, { actions, render }) {
  const a = m.action;
  const sub = state.subs.find((s) => s._id === a.id);
  const title = h('p', { class: 'ai-action-title' }, `${TITLES[a.type]} ${a.name}`);
  if (m.actionState === 'done') return h('div', { class: 'ai-action done' }, title, h('p', { class: 'muted' }, 'Done'));
  if (m.actionState === 'dismissed') return h('div', { class: 'ai-action done' }, title, h('p', { class: 'muted' }, 'Not changed'));
  if (!sub) return h('div', { class: 'ai-action done' }, title, h('p', { class: 'muted' }, 'This subscription is no longer in your list.'));

  const rows = a.type === 'update' ? h('dl', { class: 'ai-changes' }, Object.entries(a.changes || {}).map(([key, value]) => [
    h('dt', null, FIELD_LABELS[key] || key),
    h('dd', null, h('s', { class: 'muted' }, show(key, sub[key], sub)), ' → ', h('strong', null, show(key, value, sub, a.changes))),
  ])) : null;

  const run = async (e) => {
    const buttons = e.currentTarget.parentElement.querySelectorAll('button');
    buttons.forEach((b) => { b.disabled = true; });
    const ok = await actions[a.type](sub, a.changes);
    if (ok) {
      m.actionState = 'done';
      state.insights = null; // they describe the list before this change
      state.chat.push({ role: 'model', content: DONE[a.type](a.name) });
      render({ focusSel: '#ai-question' });
    } else {
      buttons.forEach((b) => { b.disabled = false; }); // declined or failed: the user can try again
    }
  };
  const dismiss = () => { m.actionState = 'dismissed'; render({ focusSel: '#ai-question' }); };

  return h('div', { class: 'ai-action' }, title, rows,
    h('div', { class: 'ai-action-buttons' },
      h('button', { class: `btn small${a.type === 'delete' ? ' danger' : ''}`, type: 'button', onclick: run }, BUTTONS[a.type](a.name)),
      h('button', { class: 'btn small ghost', type: 'button', onclick: dismiss }, 'Not now')));
}
