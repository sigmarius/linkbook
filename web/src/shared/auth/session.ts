import { ApiError, apiFetch } from "@/shared/api";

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
  emit();
}

/** Clears the in-memory user. Does not call the API. */
export function clearSession(): void {
  dropLegacySessionKey();
  snapshot = null;
  emit();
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
  clearSession();
  pingOtherTabsAfterLogout();
}

async function fetchCurrentUser(): Promise<SessionUser | null> {
  try {
    const user = await apiFetch<SessionUser>("/api/users/me");
    snapshot = user;
    emit();
    return user;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      snapshot = null;
      emit();
      return null;
    }
    throw error;
  }
}

/**
 * Loads the current user from GET /api/users/me once per page lifetime,
 * unless login already filled the in-memory snapshot.
 */
export function loadCurrentUser(): Promise<SessionUser | null> {
  dropLegacySessionKey();
  ensureLogoutSync();
  if (snapshot !== undefined) {
    return Promise.resolve(snapshot);
  }
  if (!loadPromise) {
    loadPromise = fetchCurrentUser().finally(() => {
      loadPromise = null;
    });
  }
  return loadPromise;
}
