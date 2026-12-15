/** Tests for chatbot availability in development and deployed builds. */
import { afterEach, describe, expect, it, vi } from 'vitest'

describe('Chatbot build configuration', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it.each([
    [true, undefined, true],
    [false, undefined, false],
    [false, 'false', false],
    [false, 'true', true],
  ] as const)(
    'with DEV=%s and an explicit flag of %s, enables the chatbot=%s',
    async (dev, flag, enabled) => {
      vi.stubEnv('DEV', dev)
      vi.stubEnv('VITE_ENABLE_CHATBOT', flag)
      vi.stubEnv('VITE_API_BASE_URL', 'http://localhost:3000')

      const { ENV } = await import('./env')

      expect(ENV.ENABLE_CHATBOT).toBe(enabled)
      if (!dev) {
        expect(ENV.ENABLE_MSW).toBe(false)
        expect(ENV.DEV_MOCK_SESSION).toBe(false)
      }
    }
  )
})
