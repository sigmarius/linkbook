/** Query value on `/login` that asks the form to explain an expired session. */
export const SESSION_EXPIRED_LOGIN_REASON = "session_expired";

/** Copy shown on `/login` after a closed screen saw `session_expired`. */
export const SESSION_EXPIRED_LOGIN_NOTICE = "Сессия истекла, войди снова";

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
