/**
 * ChangePasswordDialog organism — the signed-in user replaces their password, e.g. the temporary one
 * the administrator gave them (F-05, NF-04). It floats over whatever page is open (map included).
 * The backend then ends every session of the account, so the dialog closes this one too and opens
 * the login page with a notice. Not in Figma.
 */
import { useId, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Icon } from '@/design-system/atoms'
import { ROUTES } from '@/app/router/routes'
import { useDialogFocus } from '@/hooks/useDialogFocus'
import { useLogout } from '@/hooks/useLogout'
import { SESSION_EXPIRED_PARAM } from '@/services/http/httpClient'
import { changePassword } from '../../api/auth.api'
import { toChangePasswordErrorKind } from '../../model/changePasswordError'
import { PASSWORD_CHANGED_NOTICE } from '../../model/loginNotice'
import type { ChangePasswordFormValues } from '../../schemas/changePassword.schema'
import { ChangePasswordForm } from '../ChangePasswordForm/ChangePasswordForm'

export interface ChangePasswordDialogProps {
  onClose: () => void
}

export function ChangePasswordDialog({ onClose }: ChangePasswordDialogProps) {
  const { t } = useTranslation('auth')
  const dialogRef = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const descriptionId = useId()
  const navigate = useNavigate()
  const { logout } = useLogout()
  const mutation = useMutation({
    mutationFn: (values: ChangePasswordFormValues) =>
      changePassword(values.currentPassword, values.newPassword),
    onSuccess: async () => {
      // The server already ended this session; forget it here and drop every cached response.
      await logout()
      navigate(`${ROUTES.login}?${SESSION_EXPIRED_PARAM}=${PASSWORD_CHANGED_NOTICE}`, {
        replace: true,
      })
    },
  })
  // While the request runs, Escape and the backdrop must not hide its outcome.
  const close = () => {
    if (!mutation.isPending) onClose()
  }
  useDialogFocus(dialogRef, close)

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div aria-hidden="true" className="absolute inset-0 bg-bg-overlay" onClick={close} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className="relative flex max-h-full w-full max-w-md flex-col gap-4 overflow-y-auto rounded-2xl bg-bg-surface p-6 shadow-card"
      >
        <header className="flex flex-col gap-3">
          <div className="flex items-center gap-3">
            <span className="flex rounded-full bg-bg-surface-alt p-2.5 text-action-secondary">
              <Icon name="shield" size="lg" />
            </span>
            <h2 id={titleId} className="text-lg font-bold text-text-heading">
              {t('changePassword.title')}
            </h2>
          </div>
          <p id={descriptionId} className="text-label text-text-subtle">
            {t('changePassword.subtitle')}
          </p>
        </header>
        <ChangePasswordForm
          onSubmit={(values) => mutation.mutate(values)}
          onCancel={close}
          isSubmitting={mutation.isPending}
          errorMessage={
            mutation.isError
              ? t(`changePassword.error.${toChangePasswordErrorKind(mutation.error)}`)
              : undefined
          }
        />
      </div>
    </div>
  )
}
