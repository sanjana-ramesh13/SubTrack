import arcjet, { shield, detectBot, tokenBucket } from '@arcjet/node';
import { ARCJET_KEY } from './env.js';

const aj = arcjet({
  key: ARCJET_KEY,
  rules: [
    // Shield protects against common web attacks such as SQL injection
    shield({ mode: 'LIVE' }),
    // Block all automated clients – bots inflate AI costs
    detectBot({
      mode: 'DRY_RUN', // Blocks requests. Use "DRY_RUN" to log only
      allow: [], // Block all bots. See https://arcjet.com/bot-list
    }),
    // Enforce budgets to control AI costs. Adjust rates and limits as needed.
    tokenBucket({
      mode: 'LIVE', // Blocks requests. Use "DRY_RUN" to log only
      refillRate: 5, // Refill 5 tokens per interval
      interval: 10, // Interval in seconds
      capacity: 10, // Maximum 10 tokens in the bucket
    }),
  ],
});

export default aj;