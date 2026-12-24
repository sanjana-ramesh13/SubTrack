import { Router } from 'express';
import authorize from '../middlewares/auth.middleware.js';
import aiLimit from '../middlewares/ai-limit.middleware.js';
import { chat, getInsights, getSettings, parseSubscription, updateSettings } from '../controllers/ai.controller.js';

const aiRouter = Router();

aiRouter.post('/insights', authorize, aiLimit, getInsights);
aiRouter.post('/chat', authorize, aiLimit, chat);
aiRouter.post('/parse', authorize, aiLimit, parseSubscription);
aiRouter.get('/settings', authorize, getSettings);
aiRouter.put('/settings', authorize, updateSettings);

export default aiRouter;
