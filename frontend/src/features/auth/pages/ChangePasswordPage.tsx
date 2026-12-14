/**
 * ChangePasswordPage — the signed-in user replaces their password, e.g. the temporary one the
 * administrator gave them (F-05, NF-04). The backend then ends every session of the account, so the
 * page closes this one too and opens the login page with a notice. Not in Figma.
 */
import { useId } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ROUTES } from '@/app/router/routes'
import { useLogout } from '@/hooks/useLogout'
import { SESSION_EXPIRED_PARAM } from '@/services/http/httpClient'
import { changePassword } from '../api/auth.api'
import { ChangePasswordForm } from '../components/ChangePasswordForm/ChangePasswordForm'
import { toChangePasswordErrorKind } from '../model/changePasswordError'
import { PASSWORD_CHANGED_NOTICE } from '../model/loginNotice'
import type { ChangePasswordFormValues } from '../schemas/changePassword.schema'

export function ChangePasswordPage() {
  const { t } = useTranslation('auth')
  const titleId = useId()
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

  return (
    <div className="flex justify-center p-4 md:p-6">
      <section
        aria-labelledby={titleId}
        className="flex w-full max-w-md flex-col gap-4 rounded-2xl bg-bg-surface p-6 shadow-card"
      >
        <header className="flex flex-col gap-1">
          <h2 id={titleId} className="text-xl font-bold text-text-heading">
            {t('changePassword.title')}
          </h2>
          <p className="text-label text-text-subtle">{t('changePassword.subtitle')}</p>
        </header>
        <ChangePasswordForm
          onSubmit={(values) => mutation.mutate(values)}
          isSubmitting={mutation.isPending}
          errorMessage={
            mutation.isError
              ? t(`changePassword.error.${toChangePasswordErrorKind(mutation.error)}`)
              : undefined
          }
        />
      </section>
    </div>
  )
}
