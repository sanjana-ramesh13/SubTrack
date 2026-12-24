import {Router} from 'express';
import {sendMonthlySummaries, sendReminders} from '../controllers/workflow.controllers.js';
const workflowRouter = Router();
workflowRouter.post('/subscriptions/reminders', sendReminders);
workflowRouter.post('/monthly-summary', sendMonthlySummaries);
export default workflowRouter;