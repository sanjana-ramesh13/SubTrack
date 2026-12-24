# SubTrack

SubTrack records your subscriptions and emails you 7, 5, 2 and 1 days before each renewal.

**Live site:** https://subtrack-ed68.onrender.com

## Features

- Create an account, sign in, and reset a forgotten password by email
- Add, edit, cancel, reactivate and delete subscriptions
- See subscriptions in an overview, a list and a calendar
- Get reminder emails before each renewal
- Renewal dates move to the next period by themselves the day after a renewal
- Ask an AI assistant (Google Gemini) for spending insights, or ask questions about your subscriptions
- Add a subscription by describing it in a sentence, in English or Hindi; the form fills itself and suggests a category
- The assistant answers in the language you write in; insights follow your browser's language
- Ask the assistant to change, cancel, reactivate or delete a subscription; nothing changes until you confirm
- Opt in to an AI tip in the 7-day reminder email and to a monthly summary email on the 1st

## Architecture

One Node.js process serves both the web pages and the API. There is no build step and no frontend framework.

```mermaid
flowchart LR
    browser["Browser<br/>Plain HTML, CSS, JS"] <--> server["Express server on Render<br/>Web pages, JSON API,<br/>reminder workflow, catch-up"]
    server --> arcjet["Arcjet<br/>Limits request rate"]
    server <--> mongo["MongoDB Atlas<br/>Users, subscriptions"]
    server <--> qstash["Upstash QStash<br/>Wakes the reminders"]
    server --> brevo["Brevo<br/>Delivers the emails"]
    server --> gemini["Google Gemini<br/>Answers the assistant"]
```

| Folder or file | What it holds |
| --- | --- |
| `app.js` | Starts the server and connects the middleware and routes |
| `routes/` | Maps each URL to a controller |
| `controllers/` | Request logic: accounts, passwords, subscriptions, reminder workflow, AI assistant |
| `models/` | Mongoose schemas for users and subscriptions |
| `middlewares/` | Sign-in check, Arcjet protection, error replies |
| `utils/` | Renewal dates, reminder scheduling, email templates, the data the assistant sees |
| `config/` | Environment variables and the Arcjet, Brevo, QStash and Gemini clients |
| `database/` | MongoDB connection |
| `public/` | The frontend |
| `scripts/test-email.js` | Sends one test reminder |
| `scripts/test-ai-emails.js` | Sends a test reminder with an AI tip and a test monthly summary |
| `scripts/create-monthly-schedule.js` | Creates the QStash schedule for the monthly summary |

## Run it locally

You need Node.js (the live site runs version 24) and a MongoDB replica set. Atlas is one by default; sign-up uses a transaction, which a standalone MongoDB does not support.

1. Download the code and install the packages:

   ```bash
   git clone https://github.com/sanjana-ramesh13/SubTrack.git
   cd SubTrack
   npm install
   ```

2. Create `.env.development.local` in the project folder with the variables below. Use a separate test database, not the live one.
3. In a second terminal, start the local QStash server with `npx @upstash/qstash-cli dev` and keep it running. Without it, new subscriptions save but their reminders cannot be scheduled (see [Test reminders and email](#test-reminders-and-email)).
4. Start the server with `npm run dev`, then open `http://localhost:<PORT>`.

### Environment variables

The server reads `.env.<NODE_ENV>.local`, or `.env.development.local` when `NODE_ENV` is not set. On Render, set the values on the Environment page instead. Never commit env files.

| Variable | Purpose |
| --- | --- |
| `PORT` | Port to listen on; 3000 if not set |
| `NODE_ENV` | `development` locally, `production` on the live site |
| `SERVER_URL` | Public address of this server, used for reminder callbacks and password reset links |
| `DB_URI` | MongoDB connection string |
| `JWT_SECRET` | Secret that signs sign-in tokens |
| `JWT_EXPIRES_IN` | How long a sign-in lasts, for example `1d` |
| `ARCJET_KEY` | Arcjet site key |
| `ARCJET_ENV` | Set to `development` on a local machine only |
| `QSTASH_URL` | QStash address |
| `QSTASH_TOKEN` | Allows the server to start reminder runs |
| `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | Prove that a callback really comes from QStash |
| `BREVO_API_KEY` | Brevo API key |
| `EMAIL_FROM` | Sender address, verified in Brevo |
| `GEMINI_API_KEY` | Google Gemini API key, from Google AI Studio (Get API key). Without it the app runs but the assistant is off |
| `AI_MODEL` | Gemini model for the assistant; `gemini-helium` if not set. On the free tier, set it to `gemini-3.5-flash-lite`: `gemini-helium` allows only 20 requests a day for the whole app |

### The AI assistant

The Assistant page sends the signed-in user's subscriptions (names, prices, currencies, categories, statuses and dates) to Google Gemini; it never sends email addresses, names or payment methods. Quick add sends the sentence you type, and auto category sends the name of a service it does not already know. The server works out the totals itself, so the assistant does not do the arithmetic. Each user can make 30 assistant requests a day, shared by insights, chat, quick add and auto category.

The two AI email features are off for every user until they turn them on under Emails on the Assistant page. The server works out every amount and date in those emails; Gemini only writes the wording, and if it fails the email goes out with plain text instead.

On Gemini's free tier, Google may use what is sent to improve its products, and the request limits are low. A paid key removes both; no code change is needed.

### Monthly summary schedule

The monthly summary runs at 09:00 IST on the 1st of each month, started by a QStash schedule. After deploying, create it once with the production env (running it again updates the same schedule):

```bash
NODE_ENV=production node scripts/create-monthly-schedule.js
```

### Test reminders and email

The hosted QStash cannot reach `localhost`. Run `npx @upstash/qstash-cli dev` and copy the URL, token and signing keys it prints into the local env file.

To send one sample reminder, run `node scripts/test-email.js you@example.com`. To send a sample reminder with an AI tip and a sample monthly summary, run `node scripts/test-ai-emails.js you@example.com` (add a language code such as `hi` to try another language). Before committing backend changes, run `npx eslint` on the changed files.

## API

All paths start with `/api/v1`, and requests and replies are JSON. Endpoints marked "Yes" need the header `Authorization: Bearer <token>`, with the token returned by sign-up or sign-in.

| Endpoint | Sign-in needed | What it does |
| --- | --- | --- |
| `GET /health` | No | 200 when the database is connected, otherwise 503 |
| `POST /auth/signup` | No | Creates an account from `name`, `email`, `password`; returns `user` and `token` |
| `POST /auth/signin` | No | Checks `email` and `password`; returns `user` and `token` |
| `POST /auth/signout` | No | Confirms sign-out; the browser deletes its token |
| `POST /auth/forgot-password` | No | Emails a reset link; the reply is the same whether or not the account exists |
| `POST /auth/reset-password` | No | Sets a new `password` using the `token` from the link |
| `GET /users/:id` | Yes | Returns your own profile |
| `GET /subscriptions/users/:id` | Yes | Lists your own subscriptions |
| `POST /subscriptions` | Yes | Creates a subscription and schedules its reminders |
| `PUT /subscriptions/:id` | Yes | Changes the fields sent; reschedules reminders if needed |
| `PUT /subscriptions/:id/cancel` | Yes | Sets the status to `cancelled` |
| `DELETE /subscriptions/:id` | Yes | Deletes the subscription |
| `POST /ai/insights` | Yes | Spending summary, overlaps and ways to save; body may send `language` |
| `POST /ai/chat` | Yes | Answers `messages` (`role` `user` or `model`, `content`); may return a proposed `action` that the app saves only after the user confirms |
| `POST /ai/parse` | Yes | Reads subscription details from `text`; `mode` `full` (quick add) or `name` (category only). Saves nothing |
| `GET /ai/settings` | Yes | Your AI email switches: `reminderTips`, `monthlySummary` |
| `PUT /ai/settings` | Yes | Turns the AI email switches on or off |
| `POST /workflows/subscriptions/reminders` | QStash only | Runs the reminder workflow |
| `POST /workflows/monthly-summary` | QStash only | Sends the monthly summaries |

Example body for `POST /subscriptions`:

```json
{
  "name": "Netflix",
  "price": 649,
  "currency": "INR",
  "frequency": "monthly",
  "category": "entertainment",
  "paymentMethod": "UPI",
  "startDate": "2026-12-20",
  "renewalDate": "2027-01-20"
}
```

The `/ai` endpoints share a limit of 30 requests per user per day.

If `remindersScheduled` is `false` in the reply, the subscription was still saved, so do not send it again.

Allowed values:

- `currency`: `INR` (default), `USD`, `EUR`, `GBP`
- `frequency`: `daily`, `weekly`, `monthly`, `yearly`
- `category`: `entertainment`, `productivity`, `education`, `health`, `other`
- `status`: `active` (default), `cancelled`, `expired`

Failed requests return `"success": false` with the reason in `error` or `message`.

## Reminders and renewals

Each active subscription has one reminder run in QStash. It sends up to four emails, then moves the renewal date forward and starts the next run.

```mermaid
flowchart TD
    start["Run starts"] --> sleep["Sleep until the next reminder"]
    sleep --> check{"Unchanged?"}
    check -- no --> stop["Stop"]
    check -- yes --> email["Send email through Brevo"]
    email -- more reminders left --> sleep
    email -- after the last one --> over["Wait until the renewal day is over"]
    over --> renew["Move the date to the next period"]
    renew --> fresh["Start a new run"]
    fresh --> sleep
```

- "Unchanged" means still active, with the same renewal date and run ID. Cancelling, deleting, re-dating or reactivating a subscription stops its old run.
- Dates are stored as midnight UTC.
- QStash's free plan allows waits of up to 7 days, so longer ones are split into parts of at most 6 days.
- A subscription billed on the 31st renews on 28 February, then returns to 31 March.
- In production, the server repairs passed dates and missing reminders when it starts and when a user opens their list.

## Deployment

Pushing to `main` redeploys the site on Render, which runs `npm install` and then `npm run start`. Set `NODE_ENV` to `production` and `SERVER_URL` to the site's public address, and leave out `ARCJET_ENV`. For the assistant, also set `GEMINI_API_KEY`, and on the free tier `AI_MODEL=gemini-3.5-flash-lite`. After the first deploy with the assistant, run `NODE_ENV=production node scripts/create-monthly-schedule.js` once (see [Monthly summary schedule](#monthly-summary-schedule)).

After a deploy, `/api/v1/health` should report `"database":"connected"`.

## Troubleshooting

| Problem | Likely cause and fix |
| --- | --- |
| A password reset link does not open | It was requested from a local copy, so it points to `localhost`. Request it from the live site. |
| Reminders could not be scheduled | `SERVER_URL` or a QStash value is missing or wrong. Once fixed, the live site schedules them by itself. |
| No emails arrive | Check the spam folder, then the server log for `Brevo API error`. Brevo may also need the server's IP address authorised. |
| The health check returns 503 | Just after a deploy, wait a few seconds. Otherwise check `DB_URI` and Atlas network access. |
| "Too many requests" | The rate limit was reached. Wait 10 seconds. |
| Local log: `POST http://127.0.0.1:8080/... ECONNREFUSED` | The local QStash server is not running. Start `npx @upstash/qstash-cli dev`, then delete and add the subscription again, or change its renewal date: locally nothing reschedules it by itself. |
| "The assistant is busy right now" | Gemini's free daily limit is used up for the whole app (the server log shows `Gemini request failed: 429`). Wait until it resets, or set `AI_MODEL=gemini-3.5-flash-lite`, which has a higher free limit. |
| "The assistant is not set up on this server" | `GEMINI_API_KEY` is missing. |
| "You have used today's assistant requests" | That user reached the limit of 30 AI requests a day. |
