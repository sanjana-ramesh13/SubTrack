import { Client } from '@upstash/workflow';
import { QSTASH_URL, QSTASH_TOKEN } from './env.js';

export const client = new Client({
  baseUrl: QSTASH_URL,
  token: QSTASH_TOKEN,
});