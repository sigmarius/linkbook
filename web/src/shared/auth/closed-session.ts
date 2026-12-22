/** Query value on `/login` that asks the form to explain an expired session. */
export const SESSION_EXPIRED_LOGIN_REASON = "session_expired";

/** Copy shown on `/login` after a closed screen saw `session_expired`. */
export const SESSION_EXPIRED_LOGIN_NOTICE = "Сессия истекла, войди снова";

/** Query value on `/login` after a successful password change. */
export const PASSWORD_CHANGED_LOGIN_REASON = "password_changed";

/** Copy shown on `/login` after the password was changed. */
export const PASSWORD_CHANGED_LOGIN_NOTICE =
  "Пароль изменен, войди с новым паролем";

/** Login URL after a successful password change. Distinct from session expiry. */
export function loginPathAfterPasswordChange(): string {
  return `/login?reason=${PASSWORD_CHANGED_LOGIN_REASON}`;
}

/**
 * Login URL for a closed screen that lost the session.
 * Only `session_expired` adds the expired-session notice; a guest stays on `/login`.
 */
export function loginPathForAuthFailure(
  code: string | null | undefined,
): string {
  if (code === SESSION_EXPIRED_LOGIN_REASON) {
    return `/login?reason=${SESSION_EXPIRED_LOGIN_REASON}`;
  }
  return "/login";
}

/** True when `/login` should show "Сессия истекла, войди снова". */
export function shouldShowSessionExpiredNotice(
  reason: string | null | undefined,
): boolean {
  return reason === SESSION_EXPIRED_LOGIN_REASON;
}

/** True when `/login` should show "Пароль изменен, войди с новым паролем". */
export function shouldShowPasswordChangedNotice(
  reason: string | null | undefined,
): boolean {
  return reason === PASSWORD_CHANGED_LOGIN_REASON;
}

type ClosedScreenLostSessionInput = {
  passwordChangeRedirectPending: boolean;
  logoutRedirectPending: boolean;
  lastAuthFailureCode: string | null;
};

/**
 * Path after a closed screen lost the in-memory user.
 * Password change and explicit logout keep their own redirects.
 * A missing or dead session still follows the 401 code rule.
 */
export function closedScreenLostSessionPath({
  passwordChangeRedirectPending,
  logoutRedirectPending,
  lastAuthFailureCode,
}: ClosedScreenLostSessionInput): string {
  if (passwordChangeRedirectPending) {
    return loginPathAfterPasswordChange();
  }
  if (logoutRedirectPending) {
    return "/";
  }
  return loginPathForAuthFailure(lastAuthFailureCode ?? "unauthorized");
}
