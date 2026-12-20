import User from '../models/user.model.js';

export const getUser = async (req, res, next) => {
    try {
        if (req.user.id !== req.params.id) {
            const error = new Error('You do not have access to this user');
            error.statusCode = 403;
            throw error;
        }

        const foundUser = await User.findById(req.params.id).select('-password');
        if (!foundUser) {
            const error = new Error('User not found');
            error.statusCode = 404;
            throw error;
        }
        res.status(200).json({ success: true, data: foundUser });
    } catch (error) {
        next(error);
    }
}
