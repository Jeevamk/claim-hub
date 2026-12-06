import nodemailer, { type Transporter } from "nodemailer";
import { env } from "../config/env";

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** Emails "sent" in tests (with no SMTP server); tests read it to find the reset link. */
export const outbox: Mail[] = [];

let transporter: Transporter | undefined;
const smtp = () =>
  (transporter ??= nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_PORT === 465,
    auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
  }));

/**
 * Sends an email through SMTP (Mailpit in Docker, any provider in production).
 * Without SMTP_HOST, development prints the email (with its link) to the server log, so the app
 * works with no mail server; tests keep it in `outbox`.
 */
export const sendMail = async (mail: Mail) => {
  if (env.SMTP_HOST) {
    await smtp().sendMail({ from: env.MAIL_FROM, ...mail });
    return;
  }
  if (env.NODE_ENV === "test") {
    outbox.push(mail);
  } else if (env.NODE_ENV === "production") {
    // Never print reset links into production logs
    console.warn(`[mail] SMTP_HOST is not set; an email to ${mail.to} ("${mail.subject}") was not sent.`);
  } else {
    console.info(`[mail] No SMTP_HOST set; email not sent.\n  To: ${mail.to}\n  Subject: ${mail.subject}\n${mail.text}\n`);
  }
};

/** Escapes text placed into an email's HTML (names come from users). */
export const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
