import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORT } from './config/env.js';
import authRouter from './routes/auth.routes.js';
import userRouter from './routes/user.routes.js';
import subscriptionRouter from './routes/subscription.routes.js';
import connectToDatabase from './database/mongodb.js';
import cookieParser from 'cookie-parser';
import errorMiddleware from './middlewares/error.middleware.js';
import arcjetMiddleware from './middlewares/arcjet.middleware.js';
import workflowRouter from './routes/workflow.routes.js';

const app = express();
app.set('trust proxy', 1);
app.set('trust proxy', 1);
app.set('trust proxy', 1);
const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Serve the frontend before Arcjet so page assets don't use up the API rate limit.
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());
app.use(express.json());
app.use(arcjetMiddleware);

app.get('/', (req, res) => {
  res.send('Welcome to the subscription tracker API');
});

app.use('/api/v1/auth', authRouter);
app.use('/api/v1/users', userRouter);
app.use('/api/v1/subscriptions', subscriptionRouter);
app.use('/api/v1/workflows', workflowRouter);
app.use(errorMiddleware);

const port = PORT || 3000;

app.listen(port, async () => {
  console.log(`Server running at http://localhost:${port}`);
  await connectToDatabase();
});

export default app;