import { randomUUID } from 'node:crypto';
import dayjs from 'dayjs';
import Subscription from '../models/subscription.model.js';
import { serve } from '@upstash/workflow/express';
import { sendReminderEmail } from '../utils/send-template.js';
import { DAY, renew } from '../utils/renewals.js';
import { REMINDER_HOST, scheduleReminders } from '../utils/schedule-reminders.js';

const REMINDERS = [7, 5, 2, 1];
// QStash's free plan allows sleeps of up to 7 days, so longer waits are split into shorter ones.
const MAX_SLEEP_DAYS = 6;

export const sendReminders = serve(async (context) => {
    const { subscriptionId, reminderRun } = context.requestPayload;
    const subscription = await fetchSubscription(context, subscriptionId);

    if (!subscription || subscription.status !== 'active') {
        return;
    }

    // QStash re-runs this function from the top after every step, and the steps must come out the same
    // each time. So compare dates with this saved start time, never with the current time.
    const startedAt = dayjs(await context.run('get-start-time', async () => Date.now()));
    let wakeTime = startedAt;

    const renewalDate = dayjs(subscription.renewalDate);
    for (const daysBefore of REMINDERS) {
        const reminderDate = renewalDate.subtract(daysBefore, 'day');

        if (reminderDate.isAfter(startedAt)) {
            await sleepUntilReminder(context, `${daysBefore}-day`, wakeTime, reminderDate);
            wakeTime = reminderDate;

            // The subscription may have been cancelled, deleted, re-dated or given a newer run while this run was asleep.
            const current = await context.run(`recheck-${daysBefore}-day`, async () => {
                const latest = await Subscription.findById(subscriptionId).select('status renewalDate reminderRun');
                return latest ? { status: latest.status, renewalDate: latest.renewalDate, reminderRun: latest.reminderRun } : null;
            });
            if (!current || current.status !== 'active' || current.reminderRun !== reminderRun || dayjs(current.renewalDate).valueOf() !== renewalDate.valueOf()) {
                console.log(`Subscription ${subscriptionId} was changed or removed, stopping workflow`);
                return;
            }

            await triggerReminder(context, `${daysBefore}-day`, subscription);
        }
    }

    // Once the renewal day is over, move on to the next period with a fresh run.
    const renewalOver = renewalDate.add(DAY, 'millisecond');
    if (renewalOver.isAfter(startedAt)) {
        await context.sleepUntil('renewal-over', renewalOver.toDate());
    }
    const nextRun = await context.run('get-next-run', async () => randomUUID());
    const renewed = await context.run('renew', async () => {
        const latest = await Subscription.findOne({ _id: subscriptionId, reminderRun, renewalDate: subscription.renewalDate });
        if (latest && await renew(latest, nextRun)) return true;
        // If this step is being retried, its first attempt may already have moved the date.
        return Boolean(await Subscription.exists({ _id: subscriptionId, reminderRun: nextRun }));
    });
    if (renewed) {
        await context.run('start-next-run', async () => {
            await scheduleReminders({ id: subscriptionId, reminderRun: nextRun });
        });
    }
}, { baseUrl: REMINDER_HOST });

const fetchSubscription = async (context, subscriptionId) => {
    return context.run('get-subscription', async () => {
        return Subscription.findById(subscriptionId).populate('user', 'name email');
    });
};

const sleepUntilReminder = async (context, label, from, date) => {
    console.log(`Sleeping until ${label} reminder for subscription ${context.requestPayload.subscriptionId}`);
    let next = from.add(MAX_SLEEP_DAYS, 'day');
    for (let part = 1; next.isBefore(date); part++) {
        await context.sleepUntil(`${label}-wait-${part}`, next.toDate());
        next = next.add(MAX_SLEEP_DAYS, 'day');
    }
    await context.sleepUntil(`${label}-reminder`, date.toDate());
};

const triggerReminder = async (context, label, subscription) => {
    return context.run(`trigger-${label}-reminder`, async () => {
        await sendReminderEmail({
            to: subscription.user.email,
            type: `${label.replace('-day', '')} days before reminder`.replace('1 days', '1 days'),
            subscription,
        });
    });
};