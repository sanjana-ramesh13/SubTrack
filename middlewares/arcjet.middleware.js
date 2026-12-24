import aj from '../config/arcjet.js';

const arcjetMiddleware = async (req, res, next) => {
    // QStash calls these; serve() checks its signature instead.
    if (req.path === '/api/v1/workflows/subscriptions/reminders' || req.path === '/api/v1/workflows/monthly-summary') {
        return next();
    }

    try {
        const decision = await aj.protect(req, { requested: 1 });
        if (decision.isDenied()) {
            if (decision.reason.isRateLimit()) return res.status(429).json({ success: false, message: 'Too many requests' });
            if (decision.reason.isBot()) return res.status(403).json({ success: false, message: 'Bot detected' });
            return res.status(403).json({ success: false, message: 'Access denied from your location' });
        }
        next();
    } catch (error) {
        console.error('Error in arcjetMiddleware:', error);
        next(error);
    }
};

export default arcjetMiddleware;