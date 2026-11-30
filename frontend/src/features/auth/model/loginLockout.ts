/**
 * Login lockout shown to the user (NF-05): 5 wrong passwords in a row lock the account for 15 minutes.
 * The backend enforces it but answers with the same 401 as any wrong password, on purpose (it never reveals
 * whether an account exists or is locked). So the page counts the failures per username, mirrors the
 * backend rule, and explains the lock. The count survives a reload because the lock lasts 15 minutes.
 */

/** Same values as the backend (LOGIN_MAX_FAILED_ATTEMPTS, LOGIN_LOCKOUT_MINUTES). */
export const LOGIN_MAX_FAILED_ATTEMPTS = 5
export const LOGIN_LOCKOUT_MINUTES = 15
const MINUTE_MS = 60_000

export const LOGIN_LOCKOUT_STORAGE_KEY = 'colbits.loginLockout'

export interface AttemptState {
  failures: number
  /** Epoch ms until which the account is locked, or null. */
  lockedUntil: number | null
}

export type LockoutBook = Record<string, AttemptState>

const normalize = (username: string) => username.trim().toLowerCase()

/** Epoch ms when the lock of this username ends, or null when it is not locked at `now`. */
export function lockedUntilOf(book: LockoutBook, username: string, now: number): number | null {
  const until = book[normalize(username)]?.lockedUntil ?? null
  return until !== null && until > now ? until : null
}

/** Counts one wrong password. The failure that reaches the limit locks the account and restarts the count. */
export function recordFailure(book: LockoutBook, username: string, now: number): LockoutBook {
  const key = normalize(username)
  const current = book[key]
  // While locked a new attempt neither counts nor extends the lock (as in the backend).
  if (lockedUntilOf(book, username, now) !== null) return book
  const failures = (current?.failures ?? 0) + 1
  const reachedLimit = failures >= LOGIN_MAX_FAILED_ATTEMPTS
  return {
    ...book,
    [key]: {
      failures: reachedLimit ? 0 : failures,
      lockedUntil: reachedLimit ? now + LOGIN_LOCKOUT_MINUTES * MINUTE_MS : null,
    },
  }
}

/** A correct password ends the series of failures. */
export function clearFailures(book: LockoutBook, username: string): LockoutBook {
  const rest = { ...book }
  delete rest[normalize(username)]
  return rest
}

/** Whole minutes left of a lock, at least 1. */
export function minutesLeft(lockedUntil: number, now: number): number {
  return Math.max(1, Math.ceil((lockedUntil - now) / MINUTE_MS))
}

export function loadLockoutBook(): LockoutBook {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(LOGIN_LOCKOUT_STORAGE_KEY) ?? '{}')
    return parsed !== null && typeof parsed === 'object' ? (parsed as LockoutBook) : {}
  } catch {
    return {}
  }
}

export function saveLockoutBook(book: LockoutBook): void {
  try {
    localStorage.setItem(LOGIN_LOCKOUT_STORAGE_KEY, JSON.stringify(book))
  } catch {
    // Storage blocked: the lock still works until the page is reloaded.
  }
}
