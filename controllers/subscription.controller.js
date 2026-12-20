import { randomUUID } from 'node:crypto';
import Subscription from '../models/subscription.model.js';
import { scheduleReminders } from '../utils/schedule-reminders.js';
import { catchUp } from '../utils/renewals.js';

export const createSubscription = async (req, res, next) => {
    try {
        const subscription = await Subscription.create({ ...req.body, user: req.user._id, reminderRun: randomUUID(), reminderHost: undefined });

        // The subscription is already saved, so a scheduling failure must not look like a failed request:
        // the client would retry and create a duplicate.
        let workflowRunId = null;
        try {
            workflowRunId = await scheduleReminders(subscription);
        } catch (error) {
            console.error('Could not schedule reminders:', error.message);
        }

        res.status(201).json({
            success: true,
            message: 'Subscription created successfully',
            data: subscription,
            workflowRunId,
            remindersScheduled: workflowRunId !== null,
        });
    } catch (error) {
        next(error);
    }
};

export const getSubscriptions = async (req, res, next) => {
    try {
        if (req.user.id !== req.params.id) {
            const error = new Error('Unauthorized access');
            error.statusCode = 401;
            throw error;
        }

        // A failed repair must not stop anyone from seeing their subscriptions.
        await catchUp({ user: req.user._id }).catch((error) => console.error('Could not catch up renewals:', error.message));
        const subscriptions = await Subscription.find({ user: req.params.id });
        res.status(200).json({ success: true, data: subscriptions });
    } catch (error) {
        next(error);
    }
};

const EDITABLE_FIELDS = ['name', 'price', 'currency', 'frequency', 'category', 'paymentMethod', 'status', 'startDate', 'renewalDate'];

const findOwnedSubscription = async (req) => {
    const subscription = await Subscription.findById(req.params.id);
    if (!subscription) {
        const error = new Error('Subscription not found');
        error.statusCode = 404;
        throw error;
    }
    if (subscription.user.toString() !== req.user.id) {
        const error = new Error('You do not have access to this subscription');
        error.statusCode = 403;
        throw error;
    }
    return subscription;
};

export const updateSubscription = async (req, res, next) => {
    try {
        const subscription = await findOwnedSubscription(req);
        const oldRenewal = subscription.renewalDate.getTime();
        const wasActive = subscription.status === 'active';

        for (const field of EDITABLE_FIELDS) {
            if (req.body[field] !== undefined) subscription.set(field, req.body[field]);
        }

        // A new renewal date or a reactivated subscription needs a fresh workflow run. Changing
        // reminderRun makes any older run stop itself, so reminders are never sent twice.
        const needsReminders = subscription.status === 'active'
            && (!wasActive || subscription.renewalDate?.getTime() !== oldRenewal);
        if (needsReminders) subscription.set({ reminderRun: randomUUID(), reminderHost: undefined });
        await subscription.save();

        let remindersRescheduled = false;
        if (needsReminders) {
            try {
                await scheduleReminders(subscription);
                remindersRescheduled = true;
            } catch (error) {
                console.error('Could not reschedule reminders:', error.message);
            }
        }

        res.status(200).json({ success: true, message: 'Subscription updated successfully', data: subscription, remindersRescheduled });
    } catch (error) {
        next(error);
    }
};

export const cancelSubscription = async (req, res, next) => {
    try {
        const subscription = await findOwnedSubscription(req);
        subscription.status = 'cancelled';
        await subscription.save();
        res.status(200).json({ success: true, message: 'Subscription cancelled successfully', data: subscription });
    } catch (error) {
        next(error);
    }
};

export const deleteSubscription = async (req, res, next) => {
    try {
        const subscription = await findOwnedSubscription(req);
        await subscription.deleteOne();
        res.status(200).json({ success: true, message: 'Subscription deleted successfully' });
    } catch (error) {
        next(error);
    }
};
