/**
 * Zod schema of the change password form (F-05, NF-04) — messages are i18n keys of the `auth`
 * namespace. Same limits as backend/src/auth/password-policy.ts.
 */
import { z } from 'zod'

export const NEW_PASSWORD_MIN_LENGTH = 8
/** bcrypt ignores everything after 72 bytes, so the backend refuses a longer password. */
export const NEW_PASSWORD_MAX_BYTES = 72

const byteLength = (value: string) => new TextEncoder().encode(value).length

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'changePassword.validation.currentRequired'),
    newPassword: z
      .string()
      .min(1, 'changePassword.validation.newRequired')
      .min(NEW_PASSWORD_MIN_LENGTH, 'changePassword.validation.newTooShort')
      .refine(
        (value) => byteLength(value) <= NEW_PASSWORD_MAX_BYTES,
        'changePassword.validation.newTooLong'
      ),
    confirmPassword: z.string().min(1, 'changePassword.validation.confirmRequired'),
  })
  .refine((values) => values.newPassword !== values.currentPassword, {
    path: ['newPassword'],
    message: 'changePassword.validation.newSameAsCurrent',
  })
  .refine((values) => values.confirmPassword === values.newPassword, {
    path: ['confirmPassword'],
    message: 'changePassword.validation.confirmMismatch',
  })

export type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>
