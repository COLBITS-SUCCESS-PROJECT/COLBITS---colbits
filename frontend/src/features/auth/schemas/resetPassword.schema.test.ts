/** Unit tests for the new password form schema (F-05, NF-04). */
import { describe, it, expect } from 'vitest'
import { resetPasswordSchema } from './resetPassword.schema'

const messagesOf = (password: string, confirmPassword: string) => {
  const result = resetPasswordSchema.safeParse({ password, confirmPassword })
  return result.success ? [] : result.error.issues.map((issue) => issue.message)
}

describe('resetPasswordSchema', () => {
  it('accepts a password of 8 characters repeated in the confirmation', () => {
    expect(messagesOf('12345678', '12345678')).toEqual([])
  })

  it('asks for both fields', () => {
    const messages = messagesOf('', '')
    expect(messages).toContain('resetPassword.validation.passwordRequired')
    expect(messages).toContain('resetPassword.validation.confirmRequired')
  })

  it('refuses a password shorter than 8 characters', () => {
    expect(messagesOf('1234567', '1234567')).toEqual(['resetPassword.validation.passwordTooShort'])
  })

  it('counts bytes, as bcrypt does: 72 accepted, 73 refused', () => {
    expect(messagesOf('a'.repeat(72), 'a'.repeat(72))).toEqual([])
    expect(messagesOf('a'.repeat(73), 'a'.repeat(73))).toEqual([
      'resetPassword.validation.passwordTooLong',
    ])
    // 37 "ñ" are 37 characters but 74 bytes.
    expect(messagesOf('ñ'.repeat(37), 'ñ'.repeat(37))).toEqual([
      'resetPassword.validation.passwordTooLong',
    ])
  })

  it('marks the confirmation when the passwords differ', () => {
    const result = resetPasswordSchema.safeParse({
      password: 'brand-new-pass',
      confirmPassword: 'brand-new-pas',
    })
    expect(result.success).toBe(false)
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ['confirmPassword'],
        message: 'resetPassword.validation.mismatch',
      }),
    ])
  })
})
