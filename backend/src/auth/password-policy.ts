import { BadRequestException } from '@nestjs/common';

/**
 * Rules for a password the user chooses (reset link and change password, F-05, NF-04).
 * Same limits as the frontend schema (frontend/src/features/auth/schemas/resetPassword.schema.ts).
 */
export const PASSWORD_MIN_LENGTH = 8;
/** bcrypt ignores everything after 72 bytes, so a longer password would be silently cut. */
export const PASSWORD_MAX_BYTES = 72;
/** Cost of every bcrypt hash the API stores (NF-04). */
export const BCRYPT_ROUNDS = 10;

/** Returns the password, or answers 400 naming the field. */
export function validateNewPassword(
  value: unknown,
  field = 'password',
): string {
  if (
    typeof value !== 'string' ||
    value.length < PASSWORD_MIN_LENGTH ||
    Buffer.byteLength(value, 'utf8') > PASSWORD_MAX_BYTES
  ) {
    throw new BadRequestException(
      `${field} must be a string of at least ${PASSWORD_MIN_LENGTH} characters and at most ${PASSWORD_MAX_BYTES} bytes`,
    );
  }
  return value;
}
