import { escapeHtml } from '../mail/html';
import type { MailMessage } from '../mail/mail.service';

/**
 * The email a new consultation user gets with their temporary password (F-07). Spanish first (the
 * client's language) and English after it, like the password reset email: the platform does not
 * store each user's language.
 */

export interface WelcomeEmailInput {
  to: string;
  name: string | null;
  temporaryPassword: string;
  loginUrl: string;
}

interface Copy {
  greeting: (name: string | null) => string;
  intro: string;
  usernameLabel: string;
  passwordLabel: string;
  action: string;
  change: string;
  ignore: string;
}

const SPANISH: Copy = {
  greeting: (name) => (name ? `Hola, ${name}:` : 'Hola:'),
  intro:
    'Un administrador de COLBITS creó tu cuenta. Inicia sesión con estos datos:',
  usernameLabel: 'Usuario',
  passwordLabel: 'Contraseña temporal',
  action: 'Iniciar sesión',
  change:
    'Por seguridad, cámbiala después de entrar: abre el menú de tu perfil (arriba a la derecha) y elige «Cambiar contraseña».',
  ignore: 'Si no esperabas este correo, avisa al administrador de COLBITS.',
};

const ENGLISH: Copy = {
  greeting: (name) => (name ? `Hello ${name},` : 'Hello,'),
  intro:
    'A COLBITS administrator created your account. Log in with these details:',
  usernameLabel: 'Username',
  passwordLabel: 'Temporary password',
  action: 'Log in',
  change:
    'For your security, change it after you log in: open your profile menu (top right) and choose "Change password".',
  ignore: 'If you did not expect this email, tell the COLBITS administrator.',
};

function textPart(copy: Copy, input: WelcomeEmailInput): string {
  return [
    copy.greeting(input.name),
    '',
    copy.intro,
    `${copy.usernameLabel}: ${input.to}`,
    `${copy.passwordLabel}: ${input.temporaryPassword}`,
    input.loginUrl,
    '',
    copy.change,
    copy.ignore,
  ].join('\n');
}

function htmlPart(copy: Copy, input: WelcomeEmailInput, lang: string): string {
  const cell = 'padding:4px 12px 4px 0';
  return `<div lang="${lang}">
<p>${escapeHtml(copy.greeting(input.name))}</p>
<p>${escapeHtml(copy.intro)}</p>
<table style="border-collapse:collapse;margin:0 0 12px">
<tr><td style="${cell};color:#555555">${escapeHtml(copy.usernameLabel)}</td><td style="${cell}"><strong>${escapeHtml(input.to)}</strong></td></tr>
<tr><td style="${cell};color:#555555">${escapeHtml(copy.passwordLabel)}</td><td style="${cell}"><code style="font-size:15px">${escapeHtml(input.temporaryPassword)}</code></td></tr>
</table>
<p><a href="${escapeHtml(input.loginUrl)}" style="display:inline-block;padding:10px 18px;background:#0b5cad;color:#ffffff;text-decoration:none;border-radius:6px">${escapeHtml(copy.action)}</a></p>
<p style="font-size:13px;color:#555555">${escapeHtml(copy.change)}<br>${escapeHtml(copy.ignore)}</p>
</div>`;
}

export function welcomeEmail(input: WelcomeEmailInput): MailMessage {
  return {
    to: input.to,
    subject: 'COLBITS: tu cuenta fue creada / Your account was created',
    text: `${textPart(SPANISH, input)}\n\n---\n\n${textPart(ENGLISH, input)}\n`,
    html: `<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;color:#222222">
${htmlPart(SPANISH, input, 'es')}
<hr style="border:none;border-top:1px solid #dddddd;margin:24px 0">
${htmlPart(ENGLISH, input, 'en')}
</body></html>`,
  };
}
