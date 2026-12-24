import { emailTemplates } from './email-template.js'
import dayjs from 'dayjs'
import { sendMail } from '../config/nodemailer.js'

export const sendReminderEmail = async ({ to, type, subscription, tip = null }) => {
  if(!to || !type) throw new Error('Missing required parameters');

  const template = emailTemplates.find((t) => t.label === type);

  if(!template) throw new Error('Invalid email type');

  const mailInfo = {
    userName: subscription.user.name,
    subscriptionName: subscription.name,
    renewalDate: dayjs(subscription.renewalDate).format('MMM D, YYYY'),
    planName: subscription.name,
    price: `${subscription.currency} ${subscription.price} (${subscription.frequency})`,
    paymentMethod: subscription.paymentMethod,
    tip,
  }

  const message = template.generateBody(mailInfo);
  const subject = template.generateSubject(mailInfo);

  // Errors are thrown on purpose: inside the QStash workflow a failed send is retried and shows up in the logs.
  const info = await sendMail({ to, subject, html: message });
  console.log('Email sent via Brevo, messageId:', info.messageId);
}
