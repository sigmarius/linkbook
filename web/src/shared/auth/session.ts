import { ApiError, apiFetch } from "@/shared/api";

const LEGACY_SESSION_KEY = "linkbook.session";

export type SessionUser = {
  id: string;
  email: string;
};

/** undefined = not loaded yet; Object.is-stable for useSyncExternalStore. */
let snapshot: SessionUser | null | undefined;
let loadPromise: Promise<SessionUser | null> | null = null;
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
