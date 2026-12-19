// Usage: node scripts/test-email.js you@example.com
import transporter from '../config/nodemailer.js';
import { sendReminderEmail } from '../utils/send-template.js';

const to = process.argv[2];
if (!to) {
  console.error('Usage: node scripts/test-email.js you@example.com');
  process.exit(1);
}

try {
  await transporter.verify();
  console.log('1/2 Gmail login works.');
} catch (error) {
  console.error('1/2 Gmail login FAILED:', error.message);
  process.exit(1);
}

await sendReminderEmail({
  to,
  type: '7 days before reminder',
  subscription: {
    user: { name: 'Test User' },
    name: 'Netflix',
    renewalDate: new Date(Date.now() + 7 * 86400000),
    currency: 'INR',
    price: 649,
    frequency: 'monthly',
    paymentMethod: 'UPI',
  },
});
console.log('2/2 Send requested. Look for "Email sent:" below, then check the inbox (and spam).');
