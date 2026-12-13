/**
 * ResetPasswordPage — the page the recovery email links to (F-05, NF-04). It checks the link first,
 * then asks for the new password; an invalid, expired or used link only gets a clear message.
 * Public: it works with or without a session in this browser.
 */
import { useId, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button, Spinner } from '@/design-system/atoms'
import { ROUTES } from '@/app/router/routes'
import { confirmPasswordReset, verifyResetLink } from '../api/passwordReset.api'
import { ResetPasswordForm } from '../components/ResetPasswordForm/ResetPasswordForm'
import { isLinkProblem, toResetProblem, type ResetProblem } from '../model/resetLinkProblem'
import type { ResetPasswordFormValues } from '../schemas/resetPassword.schema'

/** Query string of the link in the email (backend RESET_PAGE_PATH + `?token=`). */
export const RESET_TOKEN_PARAM = 'token'

/** Same look as a full-width primary Button (design-system/atoms/Button.tsx), as a link. */
const LOGIN_LINK_CLASS =
  'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg bg-action-primary px-4 py-2.5 text-sm font-semibold whitespace-nowrap text-text-inverse transition hover:brightness-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-border-focus'

export function ResetPasswordPage() {
  const { t } = useTranslation('auth')
  const titleId = useId()
  const [searchParams] = useSearchParams()
  const token = searchParams.get(RESET_TOKEN_PARAM) ?? ''

  const linkQuery = useQuery({
    queryKey: ['password-reset-link', token],
    queryFn: () => verifyResetLink(token),
    enabled: token !== '',
    retry: false,
    // Checked once: after the reset the same link is "used", and a refetch must not hide the result.
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
  const resetMutation = useMutation({
    mutationFn: (values: ResetPasswordFormValues) => confirmPasswordReset(token, values.password),
  })

  const shell = (title: string, body: ReactNode) => (
    <section aria-labelledby={titleId} className="flex flex-col gap-4">
      <h1 id={titleId} className="text-3xl font-bold text-text-primary">
        {title}
      </h1>
      {body}
    </section>
  )

  const loginLink = (
    <Link to={ROUTES.login} className={LOGIN_LINK_CLASS}>
      {t('resetPassword.goToLogin')}
    </Link>
  )

  const linkProblemView = (problem: ResetProblem) =>
    shell(
      t('resetPassword.problemTitle'),
      <>
        <p
          role="alert"
          className="rounded-lg bg-feedback-danger-bg px-3 py-2.5 text-sm text-feedback-danger-text"
        >
          {t(`resetPassword.problem.${problem}`)}
        </p>
        {loginLink}
      </>
    )

  if (token === '') return linkProblemView('INVALID')

  if (resetMutation.isSuccess) {
    return shell(
      t('resetPassword.doneTitle'),
      <>
        <p
          role="status"
          className="rounded-lg bg-feedback-success-bg px-3 py-2.5 text-sm text-feedback-success-text"
        >
          {t('resetPassword.doneMessage')}
        </p>
        {loginLink}
      </>
    )
  }

  if (linkQuery.isPending) {
    return (
      <div className="flex justify-center p-10">
        <Spinner label={t('resetPassword.checking')} className="text-action-link" />
      </div>
    )
  }

  if (linkQuery.isError) {
    const problem = toResetProblem(linkQuery.error)
    if (isLinkProblem(problem)) return linkProblemView(problem)
    return shell(
      t('resetPassword.title'),
      <>
        <p
          role="alert"
          className="rounded-lg bg-feedback-danger-bg px-3 py-2.5 text-sm text-feedback-danger-text"
        >
          {t(`resetPassword.problem.${problem}`)}
        </p>
        <Button label={t('resetPassword.retry')} onClick={() => void linkQuery.refetch()} />
      </>
    )
  }

  // The link can expire or be replaced while the form is open: the confirmation says so.
  const submitProblem = resetMutation.isError ? toResetProblem(resetMutation.error) : null
  if (submitProblem && isLinkProblem(submitProblem)) return linkProblemView(submitProblem)

  return shell(
    t('resetPassword.title'),
    <>
      <p className="text-label text-text-subtle">{t('resetPassword.subtitle')}</p>
      <ResetPasswordForm
        onSubmit={(values) => resetMutation.mutate(values)}
        isSubmitting={resetMutation.isPending}
        errorMessage={submitProblem ? t(`resetPassword.problem.${submitProblem}`) : undefined}
      />
    </>
  )
}
