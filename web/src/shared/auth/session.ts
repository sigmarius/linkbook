import { ApiError, apiFetch } from "@/shared/api";
import {
  closedScreenLostSessionPath,
  loginPathForAuthFailure,
} from "./closed-session";

const LEGACY_SESSION_KEY = "linkbook.session";
/** Other tabs listen for this key; HttpOnly cookie itself is not visible to JS. */
const LOGOUT_SYNC_KEY = "linkbook.logout";

export type SessionUser = {
  id: string;
  email: string;
};

/** undefined = not loaded yet; Object.is-stable for useSyncExternalStore. */
let snapshot: SessionUser | null | undefined;
let loadPromise: Promise<SessionUser | null> | null = null;
let logoutSyncReady = false;
/** Last `/api/users/me` 401 code; closed screens read it after a guest snapshot. */
let lastAuthFailureCode: string | null = null;
/**
 * Set before clearing the in-memory user after a successful password change.
 * Closed `/password` must not treat that local clear as a guest `/login` redirect.
 */
let passwordChangeRedirectPending = false;
/**
 * Set before clearing the in-memory user after "Выйти".
 * Closed screens must go to guest `/`, not `/login`.
 */
let logoutRedirectPending = false;
const listeners = new Set<() => void>();

function canUseStorage(): boolean {
  return (
    typeof window !== "undefined" && typeof window.localStorage !== "undefined"
  );
}

/** Drops the pre-cookie key so a leftover JWT cannot look like a live session. */
export function dropLegacySessionKey(): void {
  if (!canUseStorage()) {
    return;
  }
  window.localStorage.removeItem(LEGACY_SESSION_KEY);
}

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function ensureLogoutSync(): void {
  if (!canUseStorage() || logoutSyncReady) {
    return;
  }
  logoutSyncReady = true;
  window.addEventListener("storage", (event) => {
    if (event.key !== LOGOUT_SYNC_KEY) {
      return;
    }
    snapshot = null;
    emit();
  });
}

function pingOtherTabsAfterLogout(): void {
  if (!canUseStorage()) {
    return;
  }
  window.localStorage.setItem(LOGOUT_SYNC_KEY, String(Date.now()));
}

/** Reads the in-memory current user, or null if missing or not loaded yet. */
export function getSession(): SessionUser | null {
  dropLegacySessionKey();
  if (snapshot === undefined) {
    return null;
  }
  return snapshot;
}

export function isSessionLoaded(): boolean {
  return snapshot !== undefined;
}

/**
 * Subscribes to current-user changes in this tab.
 * Snapshot from getSession stays referentially stable until the user changes.
 */
export function subscribeSession(onStoreChange: () => void): () => void {
  ensureLogoutSync();
  listeners.add(onStoreChange);
  return () => {
    listeners.delete(onStoreChange);
  };
}

/** Remembers the user after login. The session secret stays in the HttpOnly cookie. */
export function rememberUser(user: SessionUser): void {
  dropLegacySessionKey();
  snapshot = user;
  lastAuthFailureCode = null;
  passwordChangeRedirectPending = false;
  logoutRedirectPending = false;
  emit();
}

/**
 * 401 code from the latest `/api/users/me` probe.
 * Closed screens use it because a dead cookie is cleared on that first 401.
 */
export function getLastAuthFailureCode(): string | null {
  return lastAuthFailureCode;
}

function rememberAuthFailure(code: string): void {
  lastAuthFailureCode =
    code === "session_expired" ? "session_expired" : "unauthorized";
}

/** Clears the in-memory user. Does not call the API. */
export function clearSession(): void {
  dropLegacySessionKey();
  snapshot = null;
  emit();
}

/**
 * Drops the in-memory user after a closed-screen 401 and returns the login path.
 * Stores the code so a follow-up guest redirect keeps `session_expired` if needed.
 */
export function dropBrowserSessionAfterAuthFailure(
  code: string | null | undefined,
): string {
  rememberAuthFailure(code ?? "unauthorized");
  clearSession();
  return loginPathForAuthFailure(lastAuthFailureCode);
}

/**
 * True after this tab finished a password change and before the next login.
 * `/password` uses it so a local session clear does not replace `reason=password_changed`.
 */
export function isPasswordChangeRedirectPending(): boolean {
  return passwordChangeRedirectPending;
}

/**
 * Guest home is mounted after logout, so a later closed screen can send
 * the guest to `/login` again. Call as soon as `/` is on screen, without
 * waiting for `/api/users/me`.
 */
export function clearLogoutRedirectPending(): void {
  logoutRedirectPending = false;
}

/**
 * Where a closed screen goes after the in-memory user disappears.
 * Password change keeps `reason=password_changed`. Explicit logout goes home.
 * A missing or dead session still follows the 401 code rule.
 */
export function pathAfterClosedScreenLostSession(): string {
  if (passwordChangeRedirectPending || logoutRedirectPending) {
    return closedScreenLostSessionPath({
      passwordChangeRedirectPending,
      logoutRedirectPending,
      lastAuthFailureCode,
    });
  }
  return dropBrowserSessionAfterAuthFailure(lastAuthFailureCode);
}

/**
 * Drops the in-memory user after a successful password change.
 * The API already deleted every server session and cleared the cookie.
 * Marks the redirect first so `/password` does not send a guest `/login`.
 */
export function finishPasswordChange(): void {
  passwordChangeRedirectPending = true;
  clearSession();
  pingOtherTabsAfterLogout();
}

/**
 * Ends the current server session, clears the in-memory user and notifies other tabs.
 * A 401 means the session is already gone, so the browser still becomes a guest.
 */
export async function logoutCurrentSession(): Promise<void> {
  try {
    await apiFetch<void>("/api/users/logout", { method: "POST" });
  } catch (error) {
    if (!(error instanceof ApiError && error.status === 401)) {
      throw error;
    }
  }
  // Mark logout before clearing the user: closed screens react to session=null
  // and must not treat this as a guest /login redirect.
  logoutRedirectPending = true;
  clearSession();
  pingOtherTabsAfterLogout();
}

async function fetchCurrentUser(): Promise<SessionUser | null> {
  try {
    const user = await apiFetch<SessionUser>("/api/users/me");
    snapshot = user;
    lastAuthFailureCode = null;
    emit();
    return user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      rememberAuthFailure(error.code);
      snapshot = null;
      emit();
      return null;
    }
    throw error;
  }
}

/**
 * Loads the current user from GET /api/users/me.
 * A live in-memory user is reused; a guest snapshot is probed again so a later
 * closed screen sees `unauthorized` after the dead cookie was already cleared.
 */
export function loadCurrentUser(): Promise<SessionUser | null> {
  dropLegacySessionKey();
  ensureLogoutSync();
  if (snapshot) {
    return Promise.resolve(snapshot);
  }
  if (!loadPromise) {
    loadPromise = fetchCurrentUser().finally(() => {
      loadPromise = null;
    });
  }
  return loadPromise;
}
