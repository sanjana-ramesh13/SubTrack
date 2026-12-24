// Names and payment methods are typed by users, so they must never reach the email as HTML.
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export const generateEmailTemplate = ({
  userName,
  subscriptionName,
  renewalDate,
  planName,
  price,
  paymentMethod,
  daysLeft,
  tip,
}) => `
<div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; padding: 0; background-color: #f4f7fa;">
    <table cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color: #ffffff; border-radius: 10px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
        <tr>
            <td style="background-color: #4a90e2; text-align: center;">
                <p style="font-size: 54px; line-height: 54px; font-weight: 800;">SubTrack</p>
            </td>
        </tr>
        <tr>
            <td style="padding: 40px 30px;">                
                <p style="font-size: 16px; margin-bottom: 25px;">Hello <strong style="color: #4a90e2;">${escapeHtml(userName)}</strong>,</p>
                
                <p style="font-size: 16px; margin-bottom: 25px;">Your <strong>${escapeHtml(subscriptionName)}</strong> subscription is set to renew on <strong style="color: #4a90e2;">${escapeHtml(renewalDate)}</strong> (${escapeHtml(daysLeft)} days from today).</p>
                ${tip ? `<p style="font-size: 16px; margin-bottom: 25px; padding: 14px 16px; border-left: 4px solid #4a90e2; background-color: #f0f7ff; border-radius: 6px;">${escapeHtml(tip)}</p>` : ''}
                
                <table cellpadding="15" cellspacing="0" border="0" width="100%" style="background-color: #f0f7ff; border-radius: 10px; margin-bottom: 25px;">
                    <tr>
                        <td style="font-size: 16px; border-bottom: 1px solid #d0e3ff;">
                            <strong>Plan:</strong> ${escapeHtml(planName)}
                        </td>
                    </tr>
                    <tr>
                        <td style="font-size: 16px; border-bottom: 1px solid #d0e3ff;">
                            <strong>Price:</strong> ${escapeHtml(price)}
                        </td>
                    </tr>
                    <tr>
                        <td style="font-size: 16px;">
                            <strong>Payment Method:</strong> ${escapeHtml(paymentMethod)}
                        </td>
                    </tr>
                </table>
                
                <p style="font-size: 16px; margin-bottom: 25px;">If you'd like to make changes or cancel your subscription, please do so before the renewal date.</p>
                
                <p style="font-size: 16px; margin-top: 30px;">
                    Best regards,<br>
                    <strong>The SubTrack Team</strong>
                </p>
            </td>
        </tr>
        <tr>
            <td style="background-color: #f0f7ff; padding: 20px; text-align: center; font-size: 14px;">
                <p style="margin: 0 0 10px;">
                    SubTrack Inc. | 123 Main St, Anytown, AN 12345
                </p>
                <p style="margin: 0;">
                    <a href="#" style="color: #4a90e2; text-decoration: none; margin: 0 10px;">Unsubscribe</a> | 
                    <a href="#" style="color: #4a90e2; text-decoration: none; margin: 0 10px;">Privacy Policy</a> | 
                    <a href="#" style="color: #4a90e2; text-decoration: none; margin: 0 10px;">Terms of Service</a>
                </p>
            </td>
        </tr>
    </table>
</div>
`;

export const emailTemplates = [
  {
    label: "7 days before reminder",
    generateSubject: (data) =>
      `📅 Reminder: Your ${data.subscriptionName} Subscription Renews in 7 Days!`,
    generateBody: (data) => generateEmailTemplate({ ...data, daysLeft: 7 }),
  },
  {
    label: "5 days before reminder",
    generateSubject: (data) =>
      `⏳ ${data.subscriptionName} Renews in 5 Days – Stay Subscribed!`,
    generateBody: (data) => generateEmailTemplate({ ...data, daysLeft: 5 }),
  },
  {
    label: "2 days before reminder",
    generateSubject: (data) =>
      `🚀 2 Days Left!  ${data.subscriptionName} Subscription Renewal`,
    generateBody: (data) => generateEmailTemplate({ ...data, daysLeft: 2 }),
  },
  {
    label: "1 days before reminder",
    generateSubject: (data) =>
      `⚡ Final Reminder: ${data.subscriptionName} Renews Tomorrow!`,
    generateBody: (data) => generateEmailTemplate({ ...data, daysLeft: 1 }),
  },
];

export const passwordResetEmail = ({ link, minutes }) => ({
  subject: 'Reset your SubTrack password',
  html: `
<div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; font-size: 16px; line-height: 1.6; color: #333; max-width: 560px; margin: 0 auto; padding: 32px 24px;">
    <p style="font-size: 24px; font-weight: 700; margin: 0 0 24px;">SubTrack</p>
    <p>Someone asked to reset the password for your SubTrack account. If that was you, choose a new one here:</p>
    <p style="margin: 28px 0;"><a href="${link}" style="display: inline-block; padding: 12px 24px; border-radius: 8px; background-color: #4f5ff0; color: #ffffff; font-weight: 600; text-decoration: none;">Choose a new password</a></p>
    <p>The link works once and expires in ${minutes} minutes.</p>
    <p>If you did not ask for this, ignore this email. Your password stays the same.</p>
    <p style="font-size: 14px; color: #666; word-break: break-all;">Button not working? Copy this address into your browser:<br>${link}</p>
</div>
`,
});

// Monthly summary. Every value comes from the user or the AI, so all of it is escaped.
export const monthlySummaryEmail = ({ userName, monthLabel, totals, renewals, added, cancelled, intro, tip, settingsLink }) => {
  const p = (text, style = '') => `<p style="margin: 0 0 16px; ${style}">${escapeHtml(text)}</p>`;
  const list = (title, items) => (items.length ? `
    <p style="margin: 24px 0 8px; font-weight: 600;">${escapeHtml(title)}</p>
    <ul style="margin: 0 0 16px; padding-left: 20px;">${items.map((i) => `<li style="margin-bottom: 4px;">${escapeHtml(i)}</li>`).join('')}</ul>` : '');
  return {
    subject: `Your subscriptions in ${monthLabel}`,
    html: `
<div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; font-size: 16px; line-height: 1.6; color: #333; max-width: 560px; margin: 0 auto; padding: 32px 24px;">
    <p style="font-size: 24px; font-weight: 700; margin: 0 0 24px;">SubTrack</p>
    ${p(`Hello ${userName},`)}
    ${intro ? p(intro) : ''}
    ${totals.length ? `<table cellpadding="12" cellspacing="0" border="0" width="100%" style="background-color: #f0f7ff; border-radius: 10px; margin: 8px 0 16px;">
      ${totals.map((t) => `<tr><td style="font-size: 16px;"><strong>${escapeHtml(t.monthly)}</strong> a month · ${escapeHtml(t.yearly)} a year · ${escapeHtml(t.count)} active</td></tr>`).join('')}
    </table>` : p('You have no active subscriptions right now.')}
    ${list(`Renewing in ${monthLabel}`, renewals.map((r) => `${r.name}: ${r.price} on ${r.date}`))}
    ${list('Added last month', added)}
    ${list('Cancelled last month', cancelled)}
    ${tip ? p(tip, 'padding: 14px 16px; border-left: 4px solid #4a90e2; background-color: #f0f7ff; border-radius: 6px;') : ''}
    <p style="font-size: 14px; color: #666; margin-top: 32px;">You get this email because you turned on the monthly summary. The text is written with Google Gemini.
    ${settingsLink ? `<a href="${escapeHtml(settingsLink)}" style="color: #4f5ff0;">Turn this off</a>` : 'You can turn it off on the Assistant page in SubTrack.'}</p>
</div>
`,
  };
};
