// Usage: node scripts/test-email.js you@example.com
import { sendReminderEmail } from '../utils/send-template.js';

const to = process.argv[2];
if (!to) {
  console.error('Usage: node scripts/test-email.js you@example.com');
  process.exit(1);
}

try {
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
  console.log('Done. Check the inbox (and spam) of', to);
} catch (error) {
  console.error('Sending FAILED:', error.message);
  process.exit(1);
}
