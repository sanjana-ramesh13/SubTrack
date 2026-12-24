// Usage: node scripts/test-ai-emails.js you@example.com [language]
// Sends a sample 7-day reminder with an AI tip and a sample monthly summary, both from made-up data.
// Without GEMINI_API_KEY both emails still go out, with the plain fallback text.
import { sendReminderEmail } from '../utils/send-template.js';
import { sendMail } from '../config/nodemailer.js';
import { formatMoney, reminderTip } from '../utils/ai-emails.js';
import { monthlySummaryEmail } from '../utils/email-template.js';

const [to, language = 'en'] = process.argv.slice(2);
if (!to) {
  console.error('Usage: node scripts/test-ai-emails.js you@example.com [language]');
  process.exit(1);
}

const subscription = {
  user: { name: 'Test User' },
  name: 'Netflix',
  price: 649,
  currency: 'INR',
  frequency: 'monthly',
  paymentMethod: 'UPI',
  startDate: new Date(Date.now() - 400 * 86400000),
  renewalDate: new Date(Date.now() + 7 * 86400000),
};

try {
  const tip = await reminderTip(subscription, language);
  console.log('Tip:', tip);
  await sendReminderEmail({ to, type: '7 days before reminder', subscription, tip });

  const month = new Date().toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
  const email = monthlySummaryEmail({
    userName: 'Test User',
    monthLabel: month,
    totals: [{ monthly: formatMoney(1417, 'INR'), yearly: formatMoney(17004, 'INR'), count: 4 }],
    renewals: [{ name: 'Netflix', date: '7 Jan', price: formatMoney(649, 'INR') }, { name: 'Spotify', date: '15 Jan', price: formatMoney(119, 'INR') }],
    added: ['YouTube Premium'],
    cancelled: ['Hotstar'],
    intro: 'This is a sample summary with made-up numbers.',
    tip: 'Spotify and YouTube Premium both give you music. Keeping one saves about ₹119 a month.',
    settingsLink: null,
  });
  await sendMail({ to, subject: `[Test] ${email.subject}`, html: email.html });
  console.log('Done. Check the inbox (and spam) of', to);
} catch (error) {
  console.error('Sending FAILED:', error.message);
  process.exit(1);
}
