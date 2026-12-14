import { ConfigService } from '@nestjs/config';
import { MailMessage, MailService } from '../mail/mail.service';
import { welcomeEmail } from './welcome-email';
import { WelcomeEmailService } from './welcome-email.service';

const INPUT = {
  to: 'paula@client.co',
  name: 'Paula Ríos',
  temporaryPassword: 'Tmp-7Qx!2pLm',
  loginUrl: 'https://app.colbits.co/login',
};

describe('welcomeEmail', () => {
  it('carries the username, the temporary password and the login link, in Spanish and English', () => {
    const message = welcomeEmail(INPUT);

    expect(message.to).toBe('paula@client.co');
    expect(message.subject).toBe(
      'COLBITS: tu cuenta fue creada / Your account was created',
    );
    expect(message.text).toContain('Hola, Paula Ríos:');
    expect(message.text).toContain('Hello Paula Ríos,');
    expect(message.text).toContain('Usuario: paula@client.co');
    expect(message.text).toContain('Contraseña temporal: Tmp-7Qx!2pLm');
    expect(message.text).toContain('Temporary password: Tmp-7Qx!2pLm');
    expect(message.text).toContain('«Cambiar contraseña»');
    expect(message.text).toContain('"Change password"');
    expect(message.text.split(INPUT.loginUrl)).toHaveLength(3);
    expect(message.html).toContain(`href="${INPUT.loginUrl}"`);
  });

  it('escapes the name and the password in the HTML part', () => {
    const { html } = welcomeEmail({
      ...INPUT,
      name: '<b>x</b>',
      temporaryPassword: 'a<&>"b',
    });
    expect(html).not.toContain('<b>x</b>');
    expect(html).toContain('a&lt;&amp;&gt;&quot;b');
  });
});

describe('WelcomeEmailService', () => {
  const user = { id: 3, username: 'paula@client.co', full_name: 'Paula Ríos' };
  const build = (send: jest.Mock) =>
    new WelcomeEmailService(
      { send } as unknown as MailService,
      {
        get: jest.fn((key: string) =>
          key === 'FRONTEND_URL' ? 'https://app.colbits.co/' : undefined,
        ),
      } as unknown as ConfigService,
    );

  it('sends the email with the login page of FRONTEND_URL', async () => {
    const send = jest.fn<Promise<void>, [MailMessage]>().mockResolvedValue();
    await expect(build(send).send(user, 'Tmp-7Qx!2pLm')).resolves.toBe(true);
    expect(send.mock.calls[0][0].text).toContain(
      'https://app.colbits.co/login',
    );
  });

  it('answers false instead of throwing when the email fails', async () => {
    const send = jest.fn().mockRejectedValue(new Error('SMTP 550'));
    await expect(build(send).send(user, 'Tmp-7Qx!2pLm')).resolves.toBe(false);
  });
});
