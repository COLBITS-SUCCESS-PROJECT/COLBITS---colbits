import { ConfigService } from '@nestjs/config';

/**
 * Session idle timeout (NF-06) and account lockout (NF-05).
 *
 * Both live in two tables of our own security schema (03_security_schema.sql), never in Colbits'
 * tables. AuthService also creates them on start with CREATE TABLE IF NOT EXISTS, so a database
 * that was loaded before this change gets them without a manual step.
 */

/** NF-06: a session that makes no request for this many minutes is closed. */
export const DEFAULT_SESSION_IDLE_MINUTES = 15;
/** NF-05: this many wrong passwords in a row lock the account. */
export const DEFAULT_LOGIN_MAX_FAILED_ATTEMPTS = 5;
/** NF-05: how long the account stays locked. */
export const DEFAULT_LOGIN_LOCKOUT_MINUTES = 15;

/**
 * Requests the app makes on its own (the map refresh every 15 s) send this header with the value
 * `true`. They are still checked, but they do not count as activity, so an unattended open map
 * still ends its session after the idle limit.
 */
export const BACKGROUND_REQUEST_HEADER = 'x-background-request';

export interface SessionSecuritySettings {
  idleMinutes: number;
  maxFailedAttempts: number;
  lockoutMinutes: number;
}

export function positiveInteger(
  config: ConfigService,
  key: string,
  fallback: number,
): number {
  const raw = config.get<string | number>(key);
  if (raw === undefined || raw === null || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(
      `${key} must be a positive whole number, got "${String(raw)}"`,
    );
  }
  return value;
}

/** Reads SESSION_IDLE_MINUTES, LOGIN_MAX_FAILED_ATTEMPTS and LOGIN_LOCKOUT_MINUTES. */
export function sessionSecuritySettings(
  config: ConfigService,
): SessionSecuritySettings {
  return {
    idleMinutes: positiveInteger(
      config,
      'SESSION_IDLE_MINUTES',
      DEFAULT_SESSION_IDLE_MINUTES,
    ),
    maxFailedAttempts: positiveInteger(
      config,
      'LOGIN_MAX_FAILED_ATTEMPTS',
      DEFAULT_LOGIN_MAX_FAILED_ATTEMPTS,
    ),
    lockoutMinutes: positiveInteger(
      config,
      'LOGIN_LOCKOUT_MINUTES',
      DEFAULT_LOGIN_LOCKOUT_MINUTES,
    ),
  };
}

/** Same definitions as section 5 of 03_security_schema.sql. */
export const SESSION_SECURITY_TABLES_SQL = `
CREATE TABLE IF NOT EXISTS public.user_sessions (
  session_id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
  last_activity_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_sessions_user_id_idx ON public.user_sessions (user_id);
CREATE TABLE IF NOT EXISTS public.login_lockouts (
  user_id INTEGER PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMP WITH TIME ZONE
);`;

/** $1 session id, $2 user id. */
export const OPEN_SESSION_SQL = `
INSERT INTO public.user_sessions (session_id, user_id) VALUES ($1, $2)`;

/** $1 idle minutes. Sessions past the idle limit can never be used again. */
export const DELETE_IDLE_SESSIONS_SQL = `
DELETE FROM public.user_sessions
WHERE last_activity_at <= NOW() - make_interval(mins => $1::int)`;

/**
 * NF-06 and SCRUM-303 in one statement: the session must exist, belong to the token's user, have
 * had a request within the idle limit, and the account must still be active. A request that counts
 * as activity moves last_activity_at to now. $1 session id, $2 user id, $3 idle minutes,
 * $4 true when the request counts as activity. Wrapped in a CTE so the driver returns plain rows
 * (TypeORM returns [rows, count] for a bare UPDATE).
 */
export const TOUCH_SESSION_SQL = `
WITH touched AS (
UPDATE public.user_sessions s
SET last_activity_at = CASE WHEN $4::boolean THEN NOW() ELSE s.last_activity_at END
FROM public.users u
WHERE s.session_id = $1
  AND s.user_id = $2::int
  AND u.id = s.user_id
  AND u.is_active
  AND s.last_activity_at > NOW() - make_interval(mins => $3::int)
RETURNING s.session_id
)
SELECT session_id FROM touched`;

/** $1 user id. Every session of the user ends: used when the password changes. */
export const CLOSE_USER_SESSIONS_SQL = `DELETE FROM public.user_sessions WHERE user_id = $1::int`;

/** $1 session id. */
export const CLOSE_SESSION_SQL = `DELETE FROM public.user_sessions WHERE session_id = $1`;

/** $1 user id. Returns one row only while the lock lasts. */
export const ACTIVE_LOCK_SQL = `
SELECT locked_until FROM public.login_lockouts
WHERE user_id = $1::int AND locked_until > NOW()`;

/**
 * Counts one wrong password. The attempt that reaches the limit locks the account and starts the
 * count again, so the next lock needs another full series. $1 user id, $2 limit, $3 lock minutes.
 */
export const RECORD_FAILED_LOGIN_SQL = `
INSERT INTO public.login_lockouts AS l (user_id, failed_attempts, locked_until)
VALUES (
  $1::int,
  CASE WHEN 1 >= $2::int THEN 0 ELSE 1 END,
  CASE WHEN 1 >= $2::int THEN NOW() + make_interval(mins => $3::int) END
)
ON CONFLICT (user_id) DO UPDATE SET
  failed_attempts = CASE WHEN l.failed_attempts + 1 >= $2::int THEN 0 ELSE l.failed_attempts + 1 END,
  locked_until = CASE
    WHEN l.failed_attempts + 1 >= $2::int THEN NOW() + make_interval(mins => $3::int)
    ELSE l.locked_until
  END`;

/** $1 user id. A correct password ends the series of failures. */
export const RESET_FAILED_LOGINS_SQL = `DELETE FROM public.login_lockouts WHERE user_id = $1::int`;
