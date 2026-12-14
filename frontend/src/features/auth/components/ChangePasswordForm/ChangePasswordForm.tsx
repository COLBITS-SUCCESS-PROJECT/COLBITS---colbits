/** ChangePasswordForm organism — current password, new password and its confirmation (F-05, NF-04). Not in Figma. */
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { useTranslation } from 'react-i18next'
import { Button } from '@/design-system/atoms'
import { FormField } from '@/design-system/molecules'
import {
  changePasswordSchema,
  NEW_PASSWORD_MAX_BYTES,
  NEW_PASSWORD_MIN_LENGTH,
  type ChangePasswordFormValues,
} from '../../schemas/changePassword.schema'

export interface ChangePasswordFormProps {
  onSubmit: (values: ChangePasswordFormValues) => void
  /** Closes the form without changing anything (the dialog's Cancel button). */
  onCancel: () => void
  isSubmitting: boolean
  /** Translated message of the last failed attempt, shown above the button. */
  errorMessage?: string
}

const EMPTY_FORM: ChangePasswordFormValues = {
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
}
const LIMITS = { min: NEW_PASSWORD_MIN_LENGTH, max: NEW_PASSWORD_MAX_BYTES }

export function ChangePasswordForm({
  onSubmit,
  onCancel,
  isSubmitting,
  errorMessage,
}: ChangePasswordFormProps) {
  const { t } = useTranslation('auth')
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ChangePasswordFormValues>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: EMPTY_FORM,
  })
  const errorText = (message?: string) => message && t(message, LIMITS)

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="flex flex-col gap-4">
      <FormField
        type="password"
        label={t('changePassword.current')}
        autoComplete="current-password"
        required
        error={errorText(errors.currentPassword?.message)}
        {...register('currentPassword')}
      />
      <FormField
        type="password"
        label={t('changePassword.new')}
        autoComplete="new-password"
        required
        error={errorText(errors.newPassword?.message)}
        {...register('newPassword')}
      />
      <p className="-mt-2.5 text-xs text-text-subtle">{t('changePassword.hint', LIMITS)}</p>
      <FormField
        type="password"
        label={t('changePassword.confirm')}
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
      <div className="flex flex-wrap justify-end gap-2.5 pt-1">
        <Button
          label={t('changePassword.cancel')}
          variant="outline"
          onClick={onCancel}
          disabled={isSubmitting}
        />
        <Button type="submit" label={t('changePassword.submit')} isLoading={isSubmitting} />
      </div>
    </form>
  )
}
