import { GoogleGenAI } from '@google/genai';
import { AI_MODEL as MODEL_FROM_ENV, GEMINI_API_KEY } from './env.js';

export const AI_MODEL = MODEL_FROM_ENV || 'gemini-helium';

// The server must still start without a key; the AI routes then answer 503.
const gemini = GEMINI_API_KEY ? new GoogleGenAI({ apiKey: GEMINI_API_KEY }) : null;

export default gemini;
