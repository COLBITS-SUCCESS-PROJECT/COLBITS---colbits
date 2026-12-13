import { passwordResetEmail } from './password-reset-email';

const LINK = 'https://app.colbits.co/reset-password?token=abc_DEF-123';

describe('passwordResetEmail', () => {
  it('is in Spanish and English, with the link and its lifetime in both', () => {
    const message = passwordResetEmail({
      to: 'paula@client.co',
      name: 'Paula Ríos',
      link: LINK,
      validMinutes: 60,
    });

    expect(message.to).toBe('paula@client.co');
    expect(message.subject).toBe(
      'COLBITS: restablece tu contraseña / Reset your password',
    );
    expect(message.text).toContain('Hola, Paula Ríos:');
    expect(message.text).toContain('Hello Paula Ríos,');
    expect(message.text).toContain('El enlace vence en 60 minutos');
    expect(message.text).toContain('The link expires in 60 minutes');
    expect(message.text.split(LINK)).toHaveLength(3);
    expect(message.html).toContain(`href="${LINK}"`);
    expect(message.html).toContain('Restablecer contraseña');
    expect(message.html).toContain('Reset password');
  });

  it('greets without a name when the account has none', () => {
    const { text } = passwordResetEmail({
      to: 'x@client.co',
      name: null,
      link: LINK,
      validMinutes: 60,
    });
    expect(text.startsWith('Hola:\n')).toBe(true);
    expect(text).toContain('\nHello,\n');
  });

  it('escapes the name in the HTML part', () => {
    const { html } = passwordResetEmail({
      to: 'x@client.co',
      name: '<script>alert(1)</script>',
      link: LINK,
      validMinutes: 60,
    });
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;');
  });
});
