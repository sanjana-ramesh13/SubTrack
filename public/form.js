/* Add / edit panel. It lives outside #app, so redrawing a page never closes it. */

import {
  CATEGORIES, CURRENCIES, FREQUENCIES, STATUSES, api, celebrate, confirmAction, daysUntil, field, fmtDate, h, icon, listText,
  money, monthlyCost, nextRenewal, parseIso, reminderDates, select, state, toast, toIso, todayDay, utcDay,
} from './core.js';

const PAYMENTS = ['UPI', 'Visa', 'Mastercard', 'Debit card', 'Net banking', 'PayPal'];
const PRESETS = [
  ['Netflix', 'entertainment'], ['Spotify', 'entertainment'], ['YouTube Premium', 'entertainment'],
  ['Amazon Prime', 'entertainment'], ['iCloud+', 'productivity'], ['Notion', 'productivity'], ['Gym', 'health'],
];

export function createForm({ render, reload, endSession }) {
  let editing = null;
  let renewalTouched = false;
  let dirty = false;

  const title = h('h2', { id: 'form-title' });
  const error = h('p', { class: 'form-error', role: 'alert', hidden: true });
  const name = h('input', { id: 'f-name', type: 'text', required: true, minlength: 3, maxlength: 50, autocomplete: 'off', placeholder: 'Netflix' });
  const price = h('input', { id: 'f-price', type: 'number', required: true, min: 0, step: '0.01', inputmode: 'decimal', placeholder: '0' });
  const currency = select('f-currency', CURRENCIES.map((c) => [c, c]), 'INR');
  const frequency = select('f-frequency', FREQUENCIES, 'monthly');
  const category = select('f-category', CATEGORIES, 'entertainment');
  const status = select('f-status', STATUSES, 'active');
  const payment = h('input', { id: 'f-payment', type: 'text', required: true, list: 'payment-list', autocomplete: 'off', placeholder: 'UPI' });
  const start = h('input', { id: 'f-start', type: 'date', required: true });
  const renewal = h('input', { id: 'f-renewal', type: 'date', required: true });
  const submit = h('button', { class: 'btn', type: 'submit' });
  const statusField = field('Status', status);
  const summary = h('div', { class: 'form-summary', 'aria-live': 'polite' });
  const presets = h('div', { class: 'presets', role: 'group', 'aria-label': 'Quick start' },
    PRESETS.map(([label, cat]) => h('button', {
      type: 'button', class: 'chip', onclick: () => { name.value = label; category.value = cat; dirty = true; price.focus(); },
    }, label)));
  const dialog = h('dialog', { class: 'drawer', 'aria-labelledby': 'form-title' });

  const recompute = () => {
    if (renewalTouched || !start.value) return;
    const next = nextRenewal(parseIso(start.value), frequency.value, todayDay() + 86400000);
    if (next) renewal.value = toIso(next);
  };

  const summarise = () => {
    const amount = Number(price.value);
    const lines = [];
    if (amount > 0) {
      const monthly = monthlyCost({ price: amount, frequency: frequency.value });
      lines.push(`${money(monthly, currency.value, { round: true })} a month, ${money(monthly * 12, currency.value, { round: true })} a year.`);
    }
    if (status.value !== 'active') lines.push('No reminder emails while this is not active.');
    else if (renewal.value) {
      const dates = reminderDates(parseIso(renewal.value)).map(fmtDate);
      lines.push(`After ${fmtDate(parseIso(renewal.value))} it moves to the next date by itself.`);
      lines.push(dates.length ? `Reminder ${dates.length === 1 ? 'email' : 'emails'} on ${listText(dates)}.` : 'This renewal is too close for a reminder email.');
    }
    summary.replaceChildren(icon('mail'), h('div', null, lines.map((l) => h('p', null, l))));
  };

  const close = async () => {
    if (dirty && !(await confirmAction({
      title: 'Discard your changes?', message: 'What you typed here has not been saved.', confirmText: 'Discard', keepText: 'Keep editing', danger: true,
    }))) return;
    dialog.close();
  };

  const form = h('form', {
    oninput: (e) => {
      dirty = true;
      if (e.target === renewal) renewalTouched = true;
      if (e.target === start || e.target === frequency) recompute();
      summarise();
    },
    onsubmit: async (e) => {
      e.preventDefault();
      error.hidden = true;
      const fail = (m) => { error.textContent = m; error.hidden = false; error.scrollIntoView({ block: 'nearest' }); };
      if (name.value.trim().length < 3) return fail('The name needs at least 3 characters.');
      if (!payment.value.trim()) return fail('Enter how you pay for it.');
      if (parseIso(start.value) > todayDay()) return fail('The start date cannot be in the future.');
      if (renewal.value <= start.value) return fail('The renewal date must be after the start date.');

      const idle = submit.textContent;
      submit.disabled = true;
      submit.textContent = 'Saving…';
      const payload = {
        name: name.value.trim(), price: Number(price.value), currency: currency.value,
        frequency: frequency.value, category: category.value, paymentMethod: payment.value.trim(),
        startDate: start.value, renewalDate: renewal.value,
        ...(editing ? { status: status.value } : {}),
      };
      const done = (message, kind) => { dirty = false; dialog.close(); render(); toast(message, kind); };

      try {
        if (editing) {
          const needsReminders = payload.status === 'active'
            && (editing.status !== 'active' || payload.renewalDate !== toIso(utcDay(editing.renewalDate)));
          const res = await api(`/subscriptions/${editing._id}`, { method: 'PUT', body: payload });
          state.subs = state.subs.map((s) => (s._id === editing._id ? res.data : s));
          if (needsReminders && res.remindersRescheduled === false) done(`${res.data.name} was saved, but its reminders could not be scheduled yet. SubTrack will try again.`, 'warn');
          else done(`${res.data.name} updated.`);
        } else {
          const before = new Set(state.subs.map((s) => s._id));
          const notScheduled = (n) => `${n} was saved, but its reminders could not be scheduled yet. SubTrack will try again, so don't add it twice.`;
          try {
            const res = await api('/subscriptions', { method: 'POST', body: payload });
            state.subs = [...state.subs, res.data];
            if (res.remindersScheduled === false) done(notScheduled(res.data.name), 'warn');
            else done(before.size ? `${res.data.name} added.` : `${res.data.name} added. Your first one!`);
            if (!before.size) celebrate();
          } catch (err) {
            // A 5xx can arrive after the subscription was saved, so look before letting anyone retry.
            if (err.sessionEnded || !(err.status >= 500)) throw err;
            await reload();
            const saved = state.subs.find((s) => !before.has(s._id));
            if (!saved) throw err;
            done(notScheduled(saved.name), 'warn');
          }
        }
      } catch (err) {
        if (err.sessionEnded) { dialog.close(); return endSession(err.message); }
        fail(err.message);
      } finally {
        submit.disabled = false;
        submit.textContent = idle;
      }
    },
  },
  h('header', null, title, h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onclick: close }, icon('close'))),
  h('div', { class: 'drawer-body' },
    presets,
    field('Name', name),
    h('div', { class: 'grid2 money' }, field('Price', price), field('Currency', currency)),
    h('div', { class: 'grid2' }, field('Billed', frequency), field('Category', category)),
    field('Paid with', payment),
    h('datalist', { id: 'payment-list' }, PAYMENTS.map((p) => h('option', { value: p }))),
    h('div', { class: 'grid2' }, field('Started on', start), field('Next renewal', renewal)),
    statusField,
    summary,
    error),
  h('footer', null, h('button', { class: 'btn ghost', type: 'button', onclick: close }, 'Cancel'), submit));

  dialog.append(form);
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); close(); });
  dialog.addEventListener('mousedown', (e) => { if (e.target === dialog) close(); });
  document.body.append(dialog);

  const open = (sub = null) => {
    editing = sub;
    error.hidden = true;
    dirty = false;
    renewalTouched = !!sub;
    statusField.hidden = presets.hidden = false;
    if (sub) presets.hidden = true; else statusField.hidden = true;
    title.textContent = sub ? `Edit ${sub.name}` : 'Add a subscription';
    submit.textContent = sub ? 'Save changes' : 'Add subscription';
    start.max = toIso(todayDay());
    name.value = sub?.name ?? '';
    price.value = sub?.price ?? '';
    payment.value = sub?.paymentMethod ?? '';
    currency.value = sub?.currency ?? state.currency ?? 'INR';
    frequency.value = sub?.frequency ?? 'monthly';
    category.value = sub?.category ?? 'entertainment';
    status.value = sub?.status ?? 'active';
    start.value = toIso(sub ? utcDay(sub.startDate) : todayDay());
    if (sub) renewal.value = toIso(utcDay(sub.renewalDate)); else recompute();
    summarise();
    dialog.showModal();
    if (!sub || daysUntil(sub.renewalDate) >= 0) name.focus(); else renewal.focus();
  };
  return { open, close: () => { dirty = false; if (dialog.open) dialog.close(); }, isOpen: () => dialog.open };
}
