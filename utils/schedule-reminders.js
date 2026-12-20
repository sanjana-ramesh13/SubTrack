import Subscription from '../models/subscription.model.js';
import { client as workflowClient } from '../config/upstash.js';
import { SERVER_URL } from '../config/env.js';

// Which server a subscription's reminders run on. A local copy and the live site can share a database.
export const REMINDER_HOST = SERVER_URL && new URL(SERVER_URL).origin;

// Starts a reminder workflow run. QStash calls back to SERVER_URL, never to the host of the request.
export const scheduleReminders = async ({ id, reminderRun }) => {
    if (!REMINDER_HOST) throw new Error('SERVER_URL is not set');

    const workflowRunId = `${id}-${reminderRun}`;
    try {
        await workflowClient.trigger({
            url: `${REMINDER_HOST}/api/v1/workflows/subscriptions/reminders`,
            body: { subscriptionId: id, reminderRun },
            headers: { 'content-type': 'application/json' },
            workflowRunId,
            retries: 3,
        });
    } catch (error) {
        // A retried step may find that its first attempt did start the run.
        if (!/already exists/i.test(error.message)) throw error;
    }
    await Subscription.updateOne({ _id: id, reminderRun }, { reminderHost: REMINDER_HOST });
    return workflowRunId;
};
