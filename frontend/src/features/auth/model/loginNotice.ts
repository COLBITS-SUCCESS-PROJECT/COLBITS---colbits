/**
 * Value of the login page's `?session=` query (SESSION_EXPIRED_PARAM) after the user changed their
 * password (F-05): the backend ended every session, so the login page asks to sign in with the new one.
 * The other value, `expired`, comes from the HTTP client (F-02).
 */
export const PASSWORD_CHANGED_NOTICE = 'password-changed'
