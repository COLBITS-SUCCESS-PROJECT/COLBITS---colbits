/** Unit tests for the change password form schema (F-05, NF-04). */
import { describe, it, expect } from 'vitest'
import { changePasswordSchema, type ChangePasswordFormValues } from './changePassword.schema'

const VALID: ChangePasswordFormValues = {
  currentPassword: 'Temp-Pass-1234567',
  newPassword: 'my-own-password',
  confirmPassword: 'my-own-password',
}

function errorsOf(values: Partial<ChangePasswordFormValues>) {
  const result = changePasswordSchema.safeParse({ ...VALID, ...values })
  if (result.success) return {}
  // The first message of each field: the one the form shows.
  const errors: Record<string, string> = {}
  for (const issue of result.error.issues) {
    const field = String(issue.path[0])
    errors[field] ??= issue.message
  }
  return errors
}

describe('changePasswordSchema', () => {
  it('accepts a new password of at least 8 characters, confirmed and different', () => {
    expect(errorsOf({})).toEqual({})
  })

  it('asks for every field', () => {
    expect(errorsOf({ currentPassword: '', newPassword: '', confirmPassword: '' })).toMatchObject({
      currentPassword: 'changePassword.validation.currentRequired',
      newPassword: 'changePassword.validation.newRequired',
      confirmPassword: 'changePassword.validation.confirmRequired',
    })
  })

  it('refuses a new password shorter than 8 characters', () => {
    expect(errorsOf({ newPassword: 'short12', confirmPassword: 'short12' })).toEqual({
      newPassword: 'changePassword.validation.newTooShort',
    })
  })

  it('refuses a new password longer than 72 bytes, counting accents as 2 bytes', () => {
    const accented = 'é'.repeat(37) // 37 characters, 74 bytes
    expect(errorsOf({ newPassword: accented, confirmPassword: accented })).toEqual({
      newPassword: 'changePassword.validation.newTooLong',
    })
    const longest = 'a'.repeat(72)
    expect(errorsOf({ newPassword: longest, confirmPassword: longest })).toEqual({})
  })

  it('refuses a new password equal to the current one', () => {
    expect(
      errorsOf({ newPassword: VALID.currentPassword, confirmPassword: VALID.currentPassword })
    ).toEqual({ newPassword: 'changePassword.validation.newSameAsCurrent' })
  })

  it('refuses a confirmation that does not match', () => {
    expect(errorsOf({ confirmPassword: 'my-own-passwor' })).toEqual({
      confirmPassword: 'changePassword.validation.confirmMismatch',
    })
  })
})
