import { randomUUID } from 'node:crypto';
import dayjs from 'dayjs';
import Subscription from '../models/subscription.model.js';
import { serve } from '@upstash/workflow/express';
import { sendReminderEmail } from '../utils/send-template.js';
import { DAY, renew } from '../utils/renewals.js';
import { REMINDER_HOST, scheduleReminders } from '../utils/schedule-reminders.js';
import User from '../models/user.model.js';
import { sendMail } from '../config/nodemailer.js';
import { monthlySummary, reminderTipFor } from '../utils/ai-emails.js';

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
        // The AI tip is made inside this step, not in a step of its own: runs that are already asleep replay their
        // steps in order, and a new step name would no longer match theirs.
        const tip = label === '7-day' ? await reminderTipFor(subscription) : null;
        await sendReminderEmail({
            to: subscription.user.email,
            type: `${label.replace('-day', '')} days before reminder`.replace('1 days', '1 days'),
            subscription,
            tip,
        });
    });
};

// Started by a QStash schedule on the 1st of each month (scripts/create-monthly-schedule.js).
export const sendMonthlySummaries = serve(async (context) => {
    const month = await context.run('get-month', async () => new Date().toISOString().slice(0, 7));
    const userIds = await context.run('list-users', async () => {
        const users = await User.find({ 'aiPrefs.monthlySummary': true, summarySentFor: { $ne: month } }).select('_id');
        return users.map((u) => u._id.toString());
    });

    for (const userId of userIds) {
        await context.run(`summary-${userId}`, async () => {
            // One user's failure is logged and skipped, so it can't hold up or repeat everyone else's email.
            try {
                const user = await User.findById(userId).select('name email aiPrefs summarySentFor');
                if (!user?.aiPrefs?.monthlySummary || user.summarySentFor === month) return 'skipped';
                const email = await monthlySummary(user, month);
                if (email) await sendMail({ to: user.email, subject: email.subject, html: email.html });
                await User.updateOne({ _id: userId }, { summarySentFor: month });
                return email ? 'sent' : 'nothing to report';
            } catch (error) {
                console.error(`Monthly summary for user ${userId} failed:`, error.message);
                return 'failed';
            }
        });
    }
}, { baseUrl: REMINDER_HOST });