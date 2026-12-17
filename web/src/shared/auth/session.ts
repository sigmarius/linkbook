const SESSION_KEY = "linkbook.session";

export type SessionUser = {
  id: string;
  email: string;
};

export type Session = {
  accessToken: string;
  tokenType: string;
  user: SessionUser;
};

/** undefined = not loaded yet; Object.is-stable for useSyncExternalStore. */
let snapshot: Session | null | undefined;
const listeners = new Set<() => void>();

function canUseStorage(): boolean {
  return (
    typeof window !== "undefined" && typeof window.localStorage !== "undefined"
  );
}

function readSessionFromStorage(): Session | null {
  if (!canUseStorage()) {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(SESSION_KEY);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw) as Session;
    if (
      !parsed?.accessToken ||
      !parsed?.tokenType ||
      !parsed?.user?.id ||
      !parsed?.user?.email
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function emit(): void {
  for (const listener of listeners) {
    listener();
  }
}

function onStorage(event: StorageEvent): void {
  if (event.key !== null && event.key !== SESSION_KEY) {
    return;
  }
  snapshot = readSessionFromStorage();
  emit();
}

/** Reads the persisted auth session, or null if missing/invalid. */
export function getSession(): Session | null {
  if (snapshot === undefined) {
    snapshot = readSessionFromStorage();
  }
  return snapshot;
}

/**
 * Subscribes to session changes (same tab via set/clear, other tabs via storage).
 * Snapshot from getSession stays referentially stable until the session changes.
 */
export function subscribeSession(onStoreChange: () => void): () => void {
  listeners.add(onStoreChange);
  if (listeners.size === 1 && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage);
  }
  return () => {
    listeners.delete(onStoreChange);
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage);
    }
  };
}

/** Persists the auth session for subsequent API calls. */
export function setSession(session: Session): void {
  if (!canUseStorage()) {
    return;
  }
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
  snapshot = session;
  emit();
}

/** Clears the auth session. */
export function clearSession(): void {
  if (!canUseStorage()) {
    return;
  }
  window.localStorage.removeItem(SESSION_KEY);
  snapshot = null;
  emit();
}

/** Returns the access token when a session exists. */
export function getAccessToken(): string | null {
  return getSession()?.accessToken ?? null;
}
