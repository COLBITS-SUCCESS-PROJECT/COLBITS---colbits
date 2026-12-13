import { ConfigService } from '@nestjs/config';
import {
  createMailTransport,
  mailSettings,
  MailNotConfiguredError,
  MailService,
} from './mail.service';

const configOf = (values: Record<string, string>) =>
  ({ get: jest.fn((key: string) => values[key]) }) as unknown as ConfigService;

const MESSAGE = {
  to: 'paula@client.co',
  subject: 's',
  text: 't',
  html: '<p>h</p>',
};

describe('mailSettings', () => {
  it('is null without SMTP_HOST, so the API starts without email', () => {
    expect(mailSettings(configOf({}))).toBeNull();
    expect(mailSettings(configOf({ SMTP_HOST: '  ' }))).toBeNull();
    expect(createMailTransport(null)).toBeNull();
  });

  it('reads the Resend SMTP settings', () => {
    expect(
      mailSettings(
        configOf({
          SMTP_HOST: 'smtp.resend.com',
          SMTP_SECURE: 'true',
          SMTP_USER: 'resend',
          SMTP_PASSWORD: 're_key',
          MAIL_FROM: 'COLBITS <no-reply@colbits.co>',
        }),
      ),
    ).toEqual({
      host: 'smtp.resend.com',
      port: 465,
      secure: true,
      user: 'resend',
      password: 're_key',
      from: 'COLBITS <no-reply@colbits.co>',
    });
  });

  it('defaults to port 587 with STARTTLS and no login (a local test mailbox)', () => {
    expect(
      mailSettings(configOf({ SMTP_HOST: 'localhost', MAIL_FROM: 'a@b.c' })),
    ).toMatchObject({ port: 587, secure: false, user: null });
  });

  it('refuses a bad port and a missing sender', () => {
    expect(() =>
      mailSettings(
        configOf({ SMTP_HOST: 'h', SMTP_PORT: 'x', MAIL_FROM: 'a@b.c' }),
      ),
    ).toThrow(/SMTP_PORT/);
    expect(() => mailSettings(configOf({ SMTP_HOST: 'h' }))).toThrow(
      /MAIL_FROM/,
    );
  });
});

describe('MailService', () => {
  it('sends from MAIL_FROM', async () => {
    const sendMail = jest.fn().mockResolvedValue({});
    await new MailService({ sendMail }, 'no-reply@colbits.co').send(MESSAGE);
    expect(sendMail).toHaveBeenCalledWith({
      from: 'no-reply@colbits.co',
      ...MESSAGE,
    });
  });

  it('rejects with MailNotConfiguredError when there is no transport', async () => {
    await expect(
      new MailService(null, null).send(MESSAGE),
    ).rejects.toBeInstanceOf(MailNotConfiguredError);
  });
});
