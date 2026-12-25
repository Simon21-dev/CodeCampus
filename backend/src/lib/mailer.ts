import nodemailer from "nodemailer";
import { env } from "../config/env";

export const mailEnabled = () => !!env.SMTP_URL;

export async function sendMail(to: string, subject: string, text: string) {
  if (!env.SMTP_URL) throw new Error("SMTP_URL is not configured");
  await nodemailer.createTransport(env.SMTP_URL).sendMail({ from: env.MAIL_FROM, to, subject, text });
}
