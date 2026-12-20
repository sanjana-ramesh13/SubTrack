import jwt from 'jsonwebtoken';
import { JWT_SECRET } from '../config/env.js';
import User from '../models/user.model.js';

const authorize = async (req, res, next) => {
    try {
        let token;
        if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
            token = req.headers.authorization.split(' ')[1];
        }
        if (!token) return res.status(401).json({ success: false, message: 'Unauthorized access' });

        const decoded = jwt.verify(token, JWT_SECRET);
        const user = await User.findById(decoded.userId).select('-password +passwordChangedAt');
        if (!user) return res.status(401).json({ success: false, message: 'Unauthorized access' });

        // A password change signs out every session that started before it. JWT times are whole seconds.
        if (user.passwordChangedAt && decoded.iat < Math.floor(user.passwordChangedAt.getTime() / 1000)) {
            return res.status(401).json({ success: false, message: 'Unauthorized access' });
        }

        req.user = user;
        next();
    } catch (error) {
        next(error);
    }
};

export default authorize;