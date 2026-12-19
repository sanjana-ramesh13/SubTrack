import {Router} from 'express';
import authorize from '../middlewares/auth.middleware.js';
import { getSubscriptions } from '../controllers/subscription.controller.js';
import { createSubscription, updateSubscription, cancelSubscription, deleteSubscription } from '../controllers/subscription.controller.js';
const subscriptionRouter = Router();

subscriptionRouter.get('/users/:id', authorize, getSubscriptions);
subscriptionRouter.get('/upcoming-renewals', (req, res) => {
    res.json({ title: 'Get all upcoming renewals' });
});
subscriptionRouter.get('/', (req, res) => {
    res.json({ title: 'Get all subscriptions' });
});
subscriptionRouter.get('/:id', (req, res) => {
    res.json({ title: 'Get all subscriptions' });
});
subscriptionRouter.post('/', authorize, createSubscription);

subscriptionRouter.put('/:id', authorize, updateSubscription);
subscriptionRouter.delete('/:id', authorize, deleteSubscription);
subscriptionRouter.put('/:id/cancel', authorize, cancelSubscription);

export default subscriptionRouter;
