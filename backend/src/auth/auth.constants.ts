/**
 * Absolute lifetime of an access token unless JWT_EXPIRES_IN says otherwise. The 15-minute idle
 * limit of NF-06 is enforced on the server (session-security.ts), so an active user is not logged
 * out in the middle of their work; this only caps how long one login can last.
 */
export const JWT_EXPIRES_IN_DEFAULT = '8h';

/** Same message for unknown user, wrong password, inactive and locked account: never reveal which one failed. */
export const INVALID_CREDENTIALS = 'Invalid credentials';

/** One message for a session that went idle, was closed, or belongs to a deactivated account. */
export const SESSION_NOT_VALID = 'Session expired or no longer valid';

/**
 * Change password (F-05). A wrong current password is a 400, not a 401: the frontend treats every
 * 401 as an ended session and would log the user out for a typo.
 */
export const CURRENT_PASSWORD_WRONG = 'Current password is incorrect';
export const PASSWORD_UNCHANGED =
  'new_password must be different from the current password';
/** NF-05: the lock of failed logins also stops guessing through change password. */
export const TOO_MANY_PASSWORD_ATTEMPTS =
  'Too many wrong passwords: the account is locked for a few minutes';
