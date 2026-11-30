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
