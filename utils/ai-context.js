import Subscription from '../models/subscription.model.js';
import { catchUp } from './renewals.js';

const day = (date) => (date ? new Date(date).toISOString().slice(0, 10) : null);

// Same formula as monthlyCost in public/core.js, so the assistant's totals match the Overview page.
export const monthlyCost = ({ price, frequency }) => ({ daily: price * 365 / 12, weekly: price * 52 / 12, monthly: price, yearly: price / 12 }[frequency] || 0);

const round = (value) => Math.round(value * 100) / 100;

// What the assistant may see about a user: their subscriptions only, without payment methods, ids or account details.
// withRecords also returns the full documents, for the server's own use; they are never sent to Gemini.
export const buildSubscriptionContext = async (user, { withRecords = false } = {}) => {
    // A failed repair must not stop the assistant; it then works from the stored dates.
    await catchUp({ user: user._id }).catch((error) => console.error('Could not catch up renewals:', error.message));
    const subscriptions = await Subscription.find({ user: user._id }).sort({ renewalDate: 1 }).lean();

    const totals = {};
    for (const s of subscriptions) {
        if (s.status !== 'active') continue;
        const t = totals[s.currency] ||= { currency: s.currency, monthly: 0, yearly: 0, activeCount: 0, byCategory: {} };
        const monthly = monthlyCost(s);
        t.monthly += monthly;
        t.activeCount += 1;
        t.byCategory[s.category] = (t.byCategory[s.category] || 0) + monthly;
    }
    const totalList = Object.values(totals).map((t) => ({
        currency: t.currency,
        monthly: round(t.monthly),
        yearly: round(t.monthly * 12),
        activeCount: t.activeCount,
        monthlyByCategory: Object.fromEntries(Object.entries(t.byCategory).map(([k, v]) => [k, round(v)])),
    }));

    const context = {
        today: day(new Date()),
        totals: totalList,
        subscriptions: subscriptions.map((s) => ({
            name: s.name,
            price: s.price,
            currency: s.currency,
            frequency: s.frequency,
            monthlyCost: round(monthlyCost(s)),
            category: s.category,
            status: s.status,
            startDate: day(s.startDate),
            renewalDate: day(s.renewalDate),
        })),
    };
    return withRecords ? { context, records: subscriptions } : context;
};
