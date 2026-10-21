import nodemailer, { type Transporter } from "nodemailer";
import type { Env } from "../../config/env.js";
import type { Logger } from "../../lib/logger.js";

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Where replies go (e.g. the customer who wrote through a shop's contact form). */
  replyTo?: string | null;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/** Development driver: prints the email instead of sending it. */
export class ConsoleMailer implements Mailer {
  constructor(private readonly logger: Logger) {}

  async send(message: MailMessage): Promise<void> {
    this.logger.info({ to: message.to, subject: message.subject, text: message.text }, "Email (console driver)");
  }
}

export class SmtpMailer implements Mailer {
  private readonly transport: Transporter;

  constructor(
    private readonly from: string,
    options: { host: string; port: number; user: string; password: string },
  ) {
    this.transport = nodemailer.createTransport({
      host: options.host,
      port: options.port,
      secure: options.port === 465,
      auth: { user: options.user, pass: options.password },
    });
  }

  async send(message: MailMessage): Promise<void> {
    const { replyTo, ...rest } = message;
    await this.transport.sendMail({ from: this.from, ...rest, ...(replyTo ? { replyTo } : {}) });
  }
}

export function createMailer(env: Env, logger: Logger): Mailer {
  if (env.MAIL_DRIVER === "console") return new ConsoleMailer(logger);
  // loadEnv guarantees these are present for the smtp driver.
  return new SmtpMailer(env.MAIL_FROM, {
    host: env.SMTP_HOST!,
    port: env.SMTP_PORT,
    user: env.SMTP_USER!,
    password: env.SMTP_PASSWORD!,
  });
}
