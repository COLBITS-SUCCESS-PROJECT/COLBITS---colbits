/**
 * Password reset links of the mock service (dev and tests only). In dev, open
 * `/reset-password?token=<one of these>` to see each case. Lives in memory: a reload (dev) or
 * `resetMockResetLinks()` (tests) restores it.
 */
import type { ResetLinkReasonDto } from '@/features/auth/api/passwordReset.api'

/** 43 base64url characters, like the tokens the backend generates. */
export const MOCK_RESET_TOKENS = {
  VALID: 'validvalidvalidvalidvalidvalidvalidvalid123',
  EXPIRED: 'expiredexpiredexpiredexpiredexpiredexpired1',
  USED: 'usedusedusedusedusedusedusedusedusedusedabc',
} as const

const INITIAL_STATE: Record<string, ResetLinkReasonDto | 'valid'> = {
  [MOCK_RESET_TOKENS.VALID]: 'valid',
  [MOCK_RESET_TOKENS.EXPIRED]: 'expired',
  [MOCK_RESET_TOKENS.USED]: 'used',
}

let links = { ...INITIAL_STATE }

/** 'valid', or why the link cannot be used. */
export function mockResetLinkState(token: unknown): ResetLinkReasonDto | 'valid' {
  return (typeof token === 'string' && links[token]) || 'invalid'
}

export function markMockResetLinkUsed(token: string): void {
  links = { ...links, [token]: 'used' }
}

export function resetMockResetLinks(): void {
  links = { ...INITIAL_STATE }
}
