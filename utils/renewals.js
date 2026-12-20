import { randomUUID } from 'node:crypto';
import Subscription from '../models/subscription.model.js';
import { NODE_ENV } from '../config/env.js';
import { REMINDER_HOST, scheduleReminders } from './schedule-reminders.js';

export const DAY = 24 * 60 * 60 * 1000;

const daysInMonth = (year, month) => new Date(Date.UTC(year, month + 1, 0)).getUTCDate();

// The next billing date, skipping any periods that are already over. A date counts as over one day after it.
export const nextRenewalDate = ({ renewalDate, startDate, frequency }, now = Date.now()) => {
    const from = new Date(renewalDate);
    const month = from.getUTCMonth();
    const year = from.getUTCFullYear();

    // Billed on the 31st but renewing on the 28th: February was short, so go back to the 31st afterwards.
    const startDay = new Date(startDate).getUTCDate();
    const isMonthEnd = from.getUTCDate() === daysInMonth(year, month);
    const day = isMonthEnd && startDay > from.getUTCDate() ? startDay : from.getUTCDate();

    const at = (n) => {
        if (frequency === 'daily' || frequency === 'weekly') {
            return new Date(from.getTime() + n * (frequency === 'daily' ? 1 : 7) * DAY);
        }
        const target = new Date(from);
        target.setUTCFullYear(year, month + n * (frequency === 'yearly' ? 12 : 1), 1);
        target.setUTCDate(Math.min(day, daysInMonth(target.getUTCFullYear(), target.getUTCMonth())));
        return target;
    };

    let n = 1;
    while (at(n).getTime() + DAY <= now) n++;
    return at(n);
};

// Moves a subscription to its next date and hands it to a new reminder run. It only matches while the date and
// run are unchanged, so two callers can never both move it.
export const renew = async (subscription, reminderRun) => Subscription.findOneAndUpdate(
    {
        _id: subscription._id,
        status: 'active',
        renewalDate: subscription.renewalDate,
        reminderRun: subscription.reminderRun ?? null,
    },
    {
        $set: { renewalDate: nextRenewalDate(subscription), reminderRun },
        $unset: { reminderHost: 1 },
    },
    { returnDocument: 'after' },
);

// Repairs active subscriptions whose date has passed or whose reminders do not run on this server.
// Only the live site does this, so a local copy on the same database never takes over live reminders.
export const catchUp = async (filter = {}) => {
    if (NODE_ENV !== 'production' || !REMINDER_HOST) return;

    const over = new Date(Date.now() - DAY);
    const subscriptions = await Subscription.find({
        ...filter,
        status: 'active',
        $or: [{ renewalDate: { $lte: over } }, { reminderHost: { $ne: REMINDER_HOST } }],
    });

    const claimed = [];
    for (const subscription of subscriptions) {
        const reminderRun = randomUUID();
        const updated = subscription.renewalDate <= over
            ? await renew(subscription, reminderRun)
            : await Subscription.findOneAndUpdate(
                { _id: subscription._id, status: 'active', renewalDate: subscription.renewalDate, reminderRun: subscription.reminderRun ?? null },
                { $set: { reminderRun } },
                { returnDocument: 'after' },
            );
        if (updated) claimed.push(updated);
    }

    // QStash can be slow, so nobody waits for this part. Anything that fails is picked up by the next catch-up.
    (async () => {
        for (const subscription of claimed) {
            try {
                await scheduleReminders(subscription);
            } catch (error) {
                console.error(`Could not schedule reminders for subscription ${subscription.id}:`, error.message);
            }
        }
        if (claimed.length) console.log(`Caught up ${claimed.length} subscription(s)`);
    })();
};
