import gemini, { AI_MODEL } from '../config/gemini.js';

export const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

// Only a language tag such as en, hi or pt-BR reaches a prompt; anything else falls back to English.
export const readLanguage = (value) => (typeof value === 'string' && /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(value) ? value : 'en');

// One request to Gemini. store: false keeps Google from holding the conversation for later turns.
export const askGemini = async ({ system, input, schema, thinking = 'low' }) => {
    if (!gemini) throw httpError(503, 'The assistant is not set up on this server.');
    let interaction;
    try {
        interaction = await gemini.interactions.create({
            model: AI_MODEL,
            system_instruction: system,
            input,
            store: false,
            generation_config: { thinking_level: thinking },
            ...(schema && { response_format: { type: 'text', mime_type: 'application/json', schema } }),
        });
    } catch (error) {
        const status = error.statusCode ?? error.status;
        console.error('Gemini request failed:', status, error.message);
        if (status === 429) throw httpError(503, 'The assistant is busy right now. Try again in a minute.');
        throw httpError(502, 'The assistant is unavailable right now. Try again later.');
    }
    const text = interaction.output_text?.trim();
    if (!text) {
        console.error('Gemini returned no text. Status:', interaction.status);
        throw httpError(502, 'The assistant did not answer. Try asking in a different way.');
    }
    return text;
};

