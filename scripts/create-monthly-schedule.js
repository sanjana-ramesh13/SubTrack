// Usage: NODE_ENV=production node scripts/create-monthly-schedule.js
// Creates (or updates) the QStash schedule that starts the monthly summary emails at 09:00 IST on the 1st.
// Run it once after deploying; running it again updates the same schedule.
import { Client } from '@upstash/qstash';
import { QSTASH_TOKEN, QSTASH_URL, SERVER_URL } from '../config/env.js';

if (!SERVER_URL || !QSTASH_TOKEN) {
  console.error('SERVER_URL and QSTASH_TOKEN must be set.');
  process.exit(1);
}

const client = new Client({ baseUrl: QSTASH_URL, token: QSTASH_TOKEN });
const destination = `${new URL(SERVER_URL).origin}/api/v1/workflows/monthly-summary`;

try {
  const { scheduleId } = await client.schedules.create({
    scheduleId: 'subtrack-monthly-summary',
    destination,
    cron: '30 3 1 * *', // 03:30 UTC = 09:00 IST, on the 1st of each month
    method: 'POST',
  });
  console.log(`Schedule ${scheduleId} calls ${destination} at 09:00 IST on the 1st of each month.`);
} catch (error) {
  console.error('Could not create the schedule:', error.message);
  process.exit(1);
}
