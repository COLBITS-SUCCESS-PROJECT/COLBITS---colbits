import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport } from 'nodemailer';

/**
 * Outgoing email over SMTP. In production SMTP_* point at Resend's SMTP relay (smtp.resend.com,
 * user `resend`, password = the API key); in the e2e tests they point at a Mailpit test mailbox.
 * Without SMTP_HOST the API still starts, and sending answers MailNotConfiguredError.
 */

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

/** The part of a nodemailer transport the service uses, so tests can pass a fake one. */
export interface MailTransport {
  sendMail(message: MailMessage & { from: string }): Promise<unknown>;
}

export interface MailSettings {
  host: string;
  port: number;
  /** true: TLS from the first byte (port 465). false: STARTTLS when the server offers it. */
  secure: boolean;
  user: string | null;
  password: string | null;
  from: string;
}

/** Injection token of the transport; null when SMTP_HOST is not set. */
export const MAIL_TRANSPORT = Symbol('MAIL_TRANSPORT');
export const MAIL_FROM = Symbol('MAIL_FROM');

export class MailNotConfiguredError extends Error {
  constructor() {
    super('Email is not configured: set SMTP_HOST and MAIL_FROM');
    this.name = 'MailNotConfiguredError';
  }
}

function optional(config: ConfigService, key: string): string | null {
  const value = config.get<string>(key);
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

/** Reads SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD and MAIL_FROM. */
export function mailSettings(config: ConfigService): MailSettings | null {
  const host = optional(config, 'SMTP_HOST');
  if (!host) return null;

  const secure = optional(config, 'SMTP_SECURE') === 'true';
  const rawPort = optional(config, 'SMTP_PORT');
  const port = rawPort === null ? (secure ? 465 : 587) : Number(rawPort);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`SMTP_PORT must be a port number, got "${rawPort}"`);
  }

  const from = optional(config, 'MAIL_FROM');
  if (!from) {
    throw new Error('MAIL_FROM is required when SMTP_HOST is set');
  }

  return {
    host,
    port,
    secure,
    user: optional(config, 'SMTP_USER'),
    password: optional(config, 'SMTP_PASSWORD'),
    from,
  };
}

/** Builds the SMTP transport, or null when email is not configured. */
export function createMailTransport(
  settings: MailSettings | null,
): MailTransport | null {
  if (!settings) return null;
  return createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    auth: settings.user
      ? { user: settings.user, pass: settings.password ?? '' }
      : undefined,
  });
}

@Injectable()
export class MailService {
  constructor(
    @Inject(MAIL_TRANSPORT) private readonly transport: MailTransport | null,
    @Inject(MAIL_FROM) private readonly from: string | null,
  ) {}

  /** Rejects with MailNotConfiguredError, or with the SMTP error when the server refuses it. */
  async send(message: MailMessage): Promise<void> {
    if (!this.transport || !this.from) {
      throw new MailNotConfiguredError();
    }
    await this.transport.sendMail({ from: this.from, ...message });
  }
}
