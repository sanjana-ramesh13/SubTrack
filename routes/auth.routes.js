import { Router } from 'express';
import { signup, signin, signout } from '../controllers/auth.controller.js';
import { forgotPassword, resetPassword } from '../controllers/password.controller.js';
const authRouter = Router();

authRouter.post('/signup', signup);
authRouter.post('/signin', signin);
authRouter.post('/signout', signout);
authRouter.post('/forgot-password', forgotPassword);
authRouter.post('/reset-password', resetPassword);

export default authRouter;