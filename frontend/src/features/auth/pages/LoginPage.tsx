/**
 * LoginPage — signs the user in and opens the map (F-01, SCRUM-61); explains an expired session
 * (F-02, SCRUM-145) or a session ended by a password change (F-05).
 */
import { useId, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ROUTES } from '@/app/router/routes'
import { SESSION_EXPIRED_PARAM, SESSION_EXPIRED_VALUE } from '@/services/http/httpClient'
import { LoginForm } from '../components/LoginForm/LoginForm'
import { useLoginMutation } from '../hooks/useLoginMutation'
import { toLoginErrorKind } from '../model/loginError'
import { PASSWORD_CHANGED_NOTICE } from '../model/loginNotice'
import {
  clearFailures,
  loadLockoutBook,
  lockedUntilOf,
  minutesLeft,
  recordFailure,
  saveLockoutBook,
} from '../model/loginLockout'
import type { LoginFormValues } from '../schemas/login.schema'

/** Notice shown for each `?session=` value. */
const NOTICE_KEYS: Partial<Record<string, string>> = {
  [SESSION_EXPIRED_VALUE]: 'login.sessionExpired',
  [PASSWORD_CHANGED_NOTICE]: 'login.passwordChanged',
}

export function LoginPage() {
  const { t } = useTranslation('auth')
  const titleId = useId()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const noticeKey = NOTICE_KEYS[searchParams.get(SESSION_EXPIRED_PARAM) ?? '']
  const loginMutation = useLoginMutation()
  // NF-05: end of the lock (epoch ms) of the account that was just tried, while it lasts.
  const [lockedUntil, setLockedUntil] = useState<number | null>(null)

  function handleSubmit(values: LoginFormValues) {
    const now = Date.now()
    const alreadyLockedUntil = lockedUntilOf(loadLockoutBook(), values.username, now)
    if (alreadyLockedUntil !== null) {
      // Even the right password is refused while the account is locked, so no request is sent.
      setLockedUntil(alreadyLockedUntil)
      return
    }
    setLockedUntil(null)
    loginMutation.mutate(values, {
      onSuccess: () => {
        saveLockoutBook(clearFailures(loadLockoutBook(), values.username))
        navigate(ROUTES.dashboard, { replace: true })
      },
      onError: (error) => {
        // Only a rejected password counts; a network failure says nothing about the account.
        if (toLoginErrorKind(error) !== 'INVALID_CREDENTIALS') return
        const book = recordFailure(loadLockoutBook(), values.username, Date.now())
        saveLockoutBook(book)
        setLockedUntil(lockedUntilOf(book, values.username, Date.now()))
      },
    })
  }

  const errorMessage =
    lockedUntil !== null
      ? t('login.error.ACCOUNT_LOCKED', { count: minutesLeft(lockedUntil, Date.now()) })
      : loginMutation.isError
        ? t(`login.error.${toLoginErrorKind(loginMutation.error)}`)
        : undefined

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-4">
      <header className="flex flex-col gap-4">
        <h1 id={titleId} className="text-3xl font-bold text-text-primary">
          {t('login.title')}
        </h1>
        <p className="text-label text-text-subtle">{t('login.subtitle')}</p>
      </header>
      {noticeKey && !loginMutation.isError && (
        <p
          role="status"
          className="rounded-lg bg-feedback-info-bg px-3 py-2.5 text-sm text-feedback-info-text"
        >
          {t(noticeKey)}
        </p>
      )}
      <LoginForm
        onSubmit={handleSubmit}
        isSubmitting={loginMutation.isPending}
        errorMessage={errorMessage}
      />
    </section>
  )
}
