/**
 * Zod schema of the new password form (F-05, NF-04) — messages are i18n keys of the `auth` namespace.
 * Same limits as backend/src/password-reset/password-reset.service.ts.
 */
import { z } from 'zod'

export const NEW_PASSWORD_MIN_LENGTH = 8
/** bcrypt ignores everything after 72 bytes, so the backend refuses longer passwords. */
export const NEW_PASSWORD_MAX_BYTES = 72

const byteLength = (value: string) => new TextEncoder().encode(value).length

export const resetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(1, 'resetPassword.validation.passwordRequired')
      .min(NEW_PASSWORD_MIN_LENGTH, 'resetPassword.validation.passwordTooShort')
      .refine(
        (value) => byteLength(value) <= NEW_PASSWORD_MAX_BYTES,
        'resetPassword.validation.passwordTooLong'
      ),
    confirmPassword: z.string().min(1, 'resetPassword.validation.confirmRequired'),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'resetPassword.validation.mismatch',
    path: ['confirmPassword'],
  })

export type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>
