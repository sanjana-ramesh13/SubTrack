/* Landing page for signed-out visitors. The receipt is a calculator: nothing typed here is saved or sent. */

import { countUp, h, icon, money, wordmark } from './core.js';

// Example monthly prices. Visitors can change each one on the receipt.
const SERVICES = [
  ['Video streaming', 499], ['Music', 119], ['Gym', 1500], ['Cloud storage', 130], ['AI assistant', 1999],
  ['Online course', 799], ['Food delivery pass', 149], ['Gaming', 549], ['News', 199], ['Design software', 1200],
];
const picked = new Map([['Video streaming', 499], ['Music', 119], ['Gym', 1500]]);

function receipt() {
  const lines = h('ul', { class: 'r-lines' });
  const total = h('output', { class: 'r-total num' });
  const monthly = h('span', { class: 'num' });
  const mini = h('b', { class: 'num' }); // repeats the total next to the buttons on small screens
  const empty = h('li', { class: 'r-empty' }, 'Nothing yet. Lucky you.');
  let shown = 0;

  const update = () => {
    const sum = [...picked.values()].reduce((a, b) => a + b, 0);
    monthly.textContent = money(sum, 'INR', { round: true });
    for (const el of [total, mini]) countUp(el, shown, sum * 12, (v) => money(v, 'INR', { round: true }));
    shown = sum * 12;
    empty.remove();
    if (!picked.size) lines.append(empty);
  };

  const line = (name) => h('li', { 'data-name': name },
    h('label', { for: `price-${name}` }, name),
    h('span', { class: 'r-price' }, '₹', h('input', {
      id: `price-${name}`, type: 'number', min: 0, max: 999999, inputmode: 'numeric', value: picked.get(name), 'aria-label': `${name}, rupees a month`,
      oninput: (e) => { picked.set(name, Math.min(Math.max(Number(e.target.value) || 0, 0), 999999)); update(); },
    })));

  const chips = SERVICES.map(([name, price]) => h('button', {
    type: 'button', class: 'pick', 'aria-pressed': String(picked.has(name)),
    onclick: (e) => {
      const on = !picked.has(name);
      e.currentTarget.setAttribute('aria-pressed', String(on));
      if (on) { picked.set(name, price); lines.append(line(name)); } else { picked.delete(name); [...lines.children].find((li) => li.dataset.name === name)?.remove(); }
      update();
    },
  }, name));

  lines.append(...[...picked.keys()].map(line));
  update();
  const paper = h('div', { class: 'receipt' },
    h('p', { class: 'r-head' }, 'Your subscriptions'),
    lines,
    h('p', { class: 'r-row' }, 'Every month', monthly),
    h('p', { class: 'r-row r-sum' }, 'Every year', total),
    h('p', { class: 'r-note' }, 'Example prices. Tap one to change it.'));
  return { chips, paper, mini };
}

export function landingView() {
  const { chips, paper, mini } = receipt();
  const join = (cls) => h('a', { class: `btn ${cls}`, href: '#/signup' }, 'Start tracking');

  return h('div', { class: 'landing' },
    h('header', { class: 'l-nav' }, wordmark(), h('a', { class: 'btn ghost', href: '#/signin' }, 'Sign in')),
    h('main', null,
      h('section', { class: 'l-hero' },
        h('div', { class: 'l-copy' },
          h('h1', { tabindex: '-1' }, 'Small payments. Big yearly bill.'),
          h('p', { class: 'l-lead' }, 'Tap what you pay for and watch it add up.'),
          h('div', { class: 'picks', role: 'group', 'aria-label': 'What you pay for' }, chips),
          h('p', { class: 'l-mini', 'aria-hidden': 'true' }, mini, ' a year'),
          h('div', { class: 'l-cta' }, join('saffron'), h('span', null, 'Get an email before each one renews.'))),
        h('div', { class: 'l-paper' }, paper)),
      h('section', { class: 'l-mails' },
        h('h2', null, 'Four emails before you pay again'),
        h('ol', null, [['7', 'days before', 'Time to decide'], ['5', 'days before', 'Still want it?'], ['2', 'days before', 'Nearly due'], ['1', 'day before', 'Last call']]
          .map(([n, unit, note]) => h('li', null, h('b', null, n), h('span', null, unit), h('span', { class: 'muted' }, note))),
        h('li', { class: 'pay' }, icon('calendar'), h('span', null, 'Renewal day'), h('span', null, 'No surprises')))),
      h('section', { class: 'l-more' },
        h('div', null, h('div', { class: 'art art-cal', 'aria-hidden': 'true' }, Array.from({ length: 21 }, (_, i) => h('i', { class: { 3: 'a', 9: 'b', 12: 'c', 18: 'a' }[i] || '' }))),
          h('h3', null, 'See what is coming'), h('p', null, 'Every renewal on one calendar, months ahead.')),
        h('div', null, h('div', { class: 'art art-bars', 'aria-hidden': 'true' }, [30, 92, 38, 44, 36, 58].map((v) => h('i', { style: `height:${v}%` }))),
          h('h3', null, 'Spot the expensive month'), h('p', null, 'Yearly plans stop hiding. You see what each month will cost.')),
        h('div', null, h('div', { class: 'art art-cut', 'aria-hidden': 'true' }, h('i'), h('i', { class: 'cut' }), h('i')),
          h('h3', null, 'Cut what you do not use'), h('p', null, 'Cancel something and see how much it takes off your year.'))),
      h('section', { class: 'l-end' }, h('h2', null, 'What is renewing next?'), join(''))));
}
