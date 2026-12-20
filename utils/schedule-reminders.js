import { client as workflowClient } from '../config/upstash.js';
import { SERVER_URL } from '../config/env.js';

// Starts a reminder workflow run. QStash calls back to SERVER_URL, never to the host of the request.
export const scheduleReminders = async (subscription) => {
    if (!SERVER_URL) throw new Error('SERVER_URL is not set');

    const run = await workflowClient.trigger({
        url: new URL('/api/v1/workflows/subscriptions/reminders', SERVER_URL).href,
        body: { subscriptionId: subscription.id, reminderRun: subscription.reminderRun },
        headers: { 'content-type': 'application/json' },
        workflowRunId: `${subscription.id}-${subscription.reminderRun}`,
        retries: 3,
    });
    return run.workflowRunId;
};
