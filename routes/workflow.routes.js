import {Router} from 'express';
import {sendReminders} from '../controllers/workflow.controllers.js';
const workflowRouter = Router();
workflowRouter.post('/subscriptions/reminders', sendReminders);
export default workflowRouter;