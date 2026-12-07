import nodemailer from 'nodemailer';

export const mailConfigured = () => Boolean(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD);

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const toHtml = (text) =>
  esc(text).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1">$1</a>').replace(/\n/g, '<br>');

// Gmail SMTP using an App Password (not your normal Google password). Server-only.
export async function sendMail({ to, subject, text, replyTo }) {
  const transport = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: process.env.GMAIL_USER, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s+/g, '') },
  });
  const name = process.env.MAIL_FROM_NAME;
  await transport.sendMail({
    from: name ? `"${name}" <${process.env.GMAIL_USER}>` : process.env.GMAIL_USER,
    to, subject, text, html: toHtml(text), replyTo,
  });
}
