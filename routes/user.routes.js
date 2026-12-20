import { Router } from 'express';
import { getUser } from '../controllers/user.controller.js';
import authorize from '../middlewares/auth.middleware.js';

const userRouter = Router();

userRouter.get('/:id', authorize, getUser);

userRouter.post('/', authorize, (req, res) => {
    res.json({ title: 'create new users' });
});
userRouter.put('/:id', authorize, (req, res) => {
    res.json({ title: 'UPDATE user' });
});
userRouter.delete('/:id', authorize, (req, res) => {
    res.json({ title: 'Delete user' });
});

export default userRouter;

