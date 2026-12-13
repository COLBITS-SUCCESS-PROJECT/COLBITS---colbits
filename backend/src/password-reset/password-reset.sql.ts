/**
 * Password reset links (F-05, NF-04). Only the SHA-256 of each token is stored, so reading the
 * table does not give a usable link. A user has at most one row: a new link replaces the previous
 * one, used or not. Same definition as section 6 of 03_security_schema.sql; PasswordResetService
 * also runs it on start, so a database loaded before this change needs no manual step.
 */
export const PASSWORD_RESET_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS public.password_reset_tokens (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMP WITH TIME ZONE NOT NULL,
  used_at TIMESTAMP WITH TIME ZONE
);
CREATE INDEX IF NOT EXISTS password_reset_tokens_user_id_idx
  ON public.password_reset_tokens (user_id);`;

/** $1 user id. Every earlier link of the user stops working. */
export const DELETE_USER_TOKENS_SQL = `
DELETE FROM public.password_reset_tokens WHERE user_id = $1::int`;

/** $1 user id, $2 token hash, $3 minutes the link stays valid. */
export const CREATE_TOKEN_SQL = `
INSERT INTO public.password_reset_tokens (user_id, token_hash, expires_at)
VALUES ($1::int, $2, NOW() + make_interval(mins => $3::int))
RETURNING id, expires_at`;

/** $1 token id. Used when the email could not be sent, so no unsent link stays valid. */
export const DELETE_TOKEN_SQL = `
DELETE FROM public.password_reset_tokens WHERE id = $1::int`;

/** $1 token hash. The token with its owner's state; expiry is decided by the database clock. */
export const FIND_TOKEN_SQL = `
SELECT t.id, t.user_id, t.expires_at, t.used_at IS NOT NULL AS used,
       t.expires_at <= NOW() AS expired, u.is_active
FROM public.password_reset_tokens t
JOIN public.users u ON u.id = t.user_id
WHERE t.token_hash = $1`;

/** Same as FIND_TOKEN_SQL, locking the row so two requests cannot both use one link. */
export const FIND_TOKEN_FOR_UPDATE_SQL = `${FIND_TOKEN_SQL}
FOR UPDATE OF t`;

/** $1 user id, $2 bcrypt hash. */
export const SET_PASSWORD_SQL = `
UPDATE public.users SET password_hash = $2 WHERE id = $1::int`;

/** $1 token id. */
export const MARK_TOKEN_USED_SQL = `
UPDATE public.password_reset_tokens SET used_at = NOW() WHERE id = $1::int`;

/** $1 user id. Sessions opened with the old password end with it. */
export const CLOSE_USER_SESSIONS_SQL = `
DELETE FROM public.user_sessions WHERE user_id = $1::int`;
