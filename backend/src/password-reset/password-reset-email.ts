import type { MailMessage } from '../mail/mail.service';

/**
 * The recovery email. The platform does not store each user's language, so the message carries
 * Spanish first (the client's language) and English after it; the reset page itself follows the
 * language chosen in the browser.
 */

export interface PasswordResetEmailInput {
  to: string;
  /** null for an account created before full_name existed. */
  name: string | null;
  link: string;
  validMinutes: number;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface Copy {
  greeting: (name: string | null) => string;
  intro: string;
  action: string;
  validity: (minutes: number) => string;
  ignore: string;
}

const SPANISH: Copy = {
  greeting: (name) => (name ? `Hola, ${name}:` : 'Hola:'),
  intro:
    'Un administrador de COLBITS solicitó restablecer la contraseña de tu cuenta. Usa este enlace para elegir una nueva:',
  action: 'Restablecer contraseña',
  validity: (minutes) =>
    `El enlace vence en ${minutes} minutos y solo se puede usar una vez.`,
  ignore:
    'Si no esperabas este correo, ignóralo: tu contraseña actual seguirá funcionando.',
};

const ENGLISH: Copy = {
  greeting: (name) => (name ? `Hello ${name},` : 'Hello,'),
  intro:
    'A COLBITS administrator asked to reset the password of your account. Use this link to choose a new one:',
  action: 'Reset password',
  validity: (minutes) =>
    `The link expires in ${minutes} minutes and can only be used once.`,
  ignore:
    'If you did not expect this email, ignore it: your current password will keep working.',
};

function textPart(copy: Copy, input: PasswordResetEmailInput): string {
  return [
    copy.greeting(input.name),
    '',
    copy.intro,
    input.link,
    '',
    copy.validity(input.validMinutes),
    copy.ignore,
  ].join('\n');
}

function htmlPart(
  copy: Copy,
  input: PasswordResetEmailInput,
  lang: string,
): string {
  const link = escapeHtml(input.link);
  return `<div lang="${lang}">
<p>${escapeHtml(copy.greeting(input.name))}</p>
<p>${escapeHtml(copy.intro)}</p>
<p><a href="${link}" style="display:inline-block;padding:10px 18px;background:#0b5cad;color:#ffffff;text-decoration:none;border-radius:6px">${escapeHtml(copy.action)}</a></p>
<p style="font-size:13px;color:#555555">${escapeHtml(copy.validity(input.validMinutes))}<br>${escapeHtml(copy.ignore)}</p>
</div>`;
}

export function passwordResetEmail(
  input: PasswordResetEmailInput,
): MailMessage {
  return {
    to: input.to,
    subject: 'COLBITS: restablece tu contraseña / Reset your password',
    text: `${textPart(SPANISH, input)}\n\n---\n\n${textPart(ENGLISH, input)}\n`,
    html: `<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;color:#222222">
${htmlPart(SPANISH, input, 'es')}
<hr style="border:none;border-top:1px solid #dddddd;margin:24px 0">
${htmlPart(ENGLISH, input, 'en')}
</body></html>`,
  };
}
