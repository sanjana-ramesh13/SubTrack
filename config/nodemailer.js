// Sends email through Brevo's HTTPS API (port 443), which works on hosts that block SMTP.
// This file keeps its old name so existing imports keep working.
import './env.js'; // loads the .env file, if there is one

const API_URL = process.env.BREVO_API_URL || 'https://api.brevo.com/v3/smtp/email';

export const accountEmail = process.env.EMAIL_FROM;

export const sendMail = async ({ to, subject, html }) => {
  const apiKey = process.env.BREVO_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!apiKey || !from) {
    throw new Error('BREVO_API_KEY and EMAIL_FROM must both be set');
  }

  const res = await fetch(API_URL, {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: { name: 'SubTrack', email: from },
      to: [{ email: to }],
      subject,
      htmlContent: html,
    }),
    signal: AbortSignal.timeout(15000),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`Brevo API error ${res.status}: ${data.message || 'request failed'}`);
  }
  return data; // { messageId: '...' }
};
