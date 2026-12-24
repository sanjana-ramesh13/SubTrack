import { tokenBucket } from '@arcjet/node';
import aj from '../config/arcjet.js';

// Every user shares the server's free Gemini quota, so each one gets a daily allowance. Runs after authorize.
const ajAi = aj.withRule(tokenBucket({
    mode: 'LIVE',
    characteristics: ['userId'],
    refillRate: 30,
    interval: 86400,
    capacity: 30,
}));

const aiLimit = async (req, res, next) => {
    try {
        const decision = await ajAi.protect(req, { userId: req.user.id, requested: 1 });
        if (decision.isDenied() && decision.reason.isRateLimit()) {
            return res.status(429).json({ success: false, error: 'You have used today\'s assistant requests. Try again tomorrow.' });
        }
        if (decision.isDenied()) return res.status(403).json({ success: false, message: 'Access denied' });
        next();
    } catch (error) {
        next(error);
    }
};

export default aiLimit;
