/** ResetPasswordForm organism — new password and its confirmation, with validation (F-05, NF-04). */
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { Button } from '@/design-system/atoms'
import { FormField } from '@/design-system/molecules'
import {
  NEW_PASSWORD_MAX_BYTES,
  NEW_PASSWORD_MIN_LENGTH,
  resetPasswordSchema,
  type ResetPasswordFormValues,
} from '../../schemas/resetPassword.schema'

export interface ResetPasswordFormProps {
  onSubmit: (values: ResetPasswordFormValues) => void
  isSubmitting: boolean
  /** Translated message of the last failed attempt, shown above the button. */
  errorMessage?: string
}

const EMPTY_FORM: ResetPasswordFormValues = { password: '', confirmPassword: '' }
const LIMITS = { min: NEW_PASSWORD_MIN_LENGTH, max: NEW_PASSWORD_MAX_BYTES }

export function ResetPasswordForm({
  onSubmit,
  isSubmitting,
  errorMessage,
}: ResetPasswordFormProps) {
  const { t } = useTranslation('auth')
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetPasswordFormValues>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: EMPTY_FORM,
  })

  const errorText = (message?: string) => message && t(message, LIMITS)

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <FormField
        type="password"
        label={t('resetPassword.password')}
        autoComplete="new-password"
        required
        autoFocus
        error={errorText(errors.password?.message)}
        {...register('password')}
      />
      <p className="-mt-2.5 text-xs text-text-subtle">{t('resetPassword.passwordHint', LIMITS)}</p>
      <FormField
        type="password"
        label={t('resetPassword.confirmPassword')}
        autoComplete="new-password"
        required
        error={errorText(errors.confirmPassword?.message)}
        {...register('confirmPassword')}
      />
      {errorMessage && (
        <p
          role="alert"
          className="rounded-lg bg-feedback-danger-bg px-3 py-2.5 text-sm text-feedback-danger-text"
        >
          {errorMessage}
        </p>
      )}
      <Button
        type="submit"
        label={t('resetPassword.submit')}
        isLoading={isSubmitting}
        isFullWidth
      />
    </form>
  )
}
