import Subscription from '../models/subscription.model.js';
import { scheduleReminders } from '../utils/schedule-reminders.js';

export const createSubscription = async (req, res, next) => {
    try {
        const subscription = await Subscription.create({ ...req.body, user: req.user._id });

        // The subscription is already saved, so a scheduling failure must not look like a failed request:
        // the client would retry and create a duplicate.
        let workflowRunId = null;
        try {
            workflowRunId = await scheduleReminders(subscription.id, subscription.id);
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

        for (const field of EDITABLE_FIELDS) {
            if (req.body[field] !== undefined) subscription.set(field, req.body[field]);
        }
        await subscription.save();

        // Reminders were scheduled for the old renewal date. The old workflow run stops itself
        // when it sees the date changed, so start a fresh run for the new date.
        let remindersRescheduled = false;
        if (subscription.status === 'active' && subscription.renewalDate.getTime() !== oldRenewal) {
            try {
                await scheduleReminders(subscription.id, `${subscription.id}-${Date.now()}`);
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
