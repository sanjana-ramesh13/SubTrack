import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import User from '../models/user.model.js';
import { SERVER_URL } from '../config/env.js';
import { sendMail } from '../config/nodemailer.js';
import { passwordResetEmail } from '../utils/email-template.js';

const LINK_MINUTES = 30;
const RESEND_SECONDS = 60;

// Only the hash is stored, so a leaked database does not contain working reset links.
const hashToken = (token) => createHash('sha256').update(token).digest('hex');

const badRequest = (message) => Object.assign(new Error(message), { statusCode: 400 });

const sendResetLink = async (email) => {
    if (!SERVER_URL) throw new Error('SERVER_URL is not set');

    const token = randomBytes(32).toString('hex');
    const now = Date.now();
    // Matching on resetRequestedAt limits how often one inbox can be emailed, even with parallel requests.
    const user = await User.findOneAndUpdate(
        {
            email,
            $or: [
                { resetRequestedAt: { $exists: false } },
                { resetRequestedAt: { $lt: new Date(now - RESEND_SECONDS * 1000) } },
            ],
        },
        {
            resetTokenHash: hashToken(token),
            resetTokenExpires: new Date(now + LINK_MINUTES * 60 * 1000),
            resetRequestedAt: new Date(now),
        },
    );
    if (!user) return;

    // The token sits after the #, so browsers never send it to servers or in the Referer header.
    const link = `${new URL(SERVER_URL).origin}/#/reset?token=${token}`;
    await sendMail({ to: user.email, ...passwordResetEmail({ link, minutes: LINK_MINUTES }) });
};

export const forgotPassword = async (req, res, next) => {
    try {
        const { email } = req.body;
        if (typeof email !== 'string' || !email.trim()) throw badRequest('Email is required');

        // Answer first and always the same way, so neither the reply nor its timing shows who has an account.
        res.status(200).json({ success: true, message: 'If that email has an account, a reset link is on its way' });
        sendResetLink(email.trim().toLowerCase()).catch((error) => {
            console.error('Could not send password reset email:', error.message);
        });
    } catch (error) {
        next(error);
    }
};

export const resetPassword = async (req, res, next) => {
    try {
        const { token, password } = req.body;
        if (typeof token !== 'string' || typeof password !== 'string') throw badRequest('Token and password are required');
        if (password.length < 8 || password.length > 100) throw badRequest('Password must be 8 to 100 characters long');

        const valid = { resetTokenHash: hashToken(token), resetTokenExpires: { $gt: new Date() } };
        const expired = 'This reset link is invalid or has expired';
        if (!(await User.exists(valid))) throw badRequest(expired);

        // Finding and clearing the token in one step means a link can only be used once.
        const user = await User.findOneAndUpdate(valid, {
            $set: { password: await bcrypt.hash(password, 10), passwordChangedAt: new Date() },
            $unset: { resetTokenHash: 1, resetTokenExpires: 1 },
        });
        if (!user) throw badRequest(expired);

        res.status(200).json({ success: true, message: 'Password changed successfully' });
    } catch (error) {
        next(error);
    }
};
