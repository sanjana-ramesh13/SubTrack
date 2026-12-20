import Subscription from '../models/subscription.model.js';
import { client as workflowClient } from '../config/upstash.js';

export const createSubscription = async (req, res, next) => {
    try {
        const subscription = await Subscription.create({ ...req.body, user: req.user._id });

        const baseUrl = `${req.protocol}://${req.get('host')}`;
        const { workflowRunId } = await workflowClient.trigger({
            url: `${baseUrl}/api/v1/workflows/subscriptions/reminders`,
            body: {
                subscriptionId: subscription.id,
            },
            headers: {
                'content-type': 'application/json',
            },
            workflowRunId: subscription.id,
            retries: 3,
        });

        res.status(201).json({
            success: true,
            message: 'Subscription created successfully',
            data: subscription,
            workflowRunId,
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
                const baseUrl = `${req.protocol}://${req.get('host')}`;
                await workflowClient.trigger({
                    url: `${baseUrl}/api/v1/workflows/subscriptions/reminders`,
                    body: { subscriptionId: subscription.id },
                    headers: { 'content-type': 'application/json' },
                    workflowRunId: `${subscription.id}-${Date.now()}`,
                    retries: 3,
                });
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
