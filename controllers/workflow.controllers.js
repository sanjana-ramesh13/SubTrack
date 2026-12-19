import dayjs from 'dayjs';
import Subscription from '../models/subscription.model.js';
import { serve } from '@upstash/workflow/express';
import { sendReminderEmail } from '../utils/send-template.js';

const REMINDERS = [7, 5, 2, 1];

export const sendReminders = serve(async (context) => {
    const { subscriptionId } = context.requestPayload;
    const subscription = await fetchSubscription(context, subscriptionId);

    if (!subscription || subscription.status !== 'active') {
        return;
    }

    const renewalDate = dayjs(subscription.renewalDate);
    if (renewalDate.isBefore(dayjs())) {
        console.log(`Renewal date has passed for subscription ${subscriptionId}, stopping workflow`);
        return;
    }

    for (const daysBefore of REMINDERS) {
        const reminderDate = renewalDate.subtract(daysBefore, 'day');

        if (reminderDate.isAfter(dayjs())) {
            await sleepUntilReminder(context, `${daysBefore}-day`, reminderDate);

            // The subscription may have been cancelled, deleted or re-dated while this run was asleep.
            const current = await context.run(`recheck-${daysBefore}-day`, async () => {
                const latest = await Subscription.findById(subscriptionId).select('status renewalDate');
                return latest ? { status: latest.status, renewalDate: latest.renewalDate } : null;
            });
            if (!current || current.status !== 'active' || dayjs(current.renewalDate).valueOf() !== renewalDate.valueOf()) {
                console.log(`Subscription ${subscriptionId} was changed or removed, stopping workflow`);
                return;
            }

            await triggerReminder(context, `${daysBefore}-day`, subscription);
        }
    }
});

const fetchSubscription = async (context, subscriptionId) => {
    return context.run('get-subscription', async () => {
        return Subscription.findById(subscriptionId).populate('user', 'name email');
    });
};

const sleepUntilReminder = async (context, label, date) => {
    console.log(`Sleeping until ${label} reminder for subscription ${context.requestPayload.subscriptionId}`);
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