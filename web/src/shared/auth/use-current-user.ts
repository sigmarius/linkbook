"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import {
  getSession,
  loadCurrentUser,
  subscribeSession,
  type SessionUser,
} from "./session";

function getClientUser(): SessionUser | null {
  return getSession();
}

function getServerUser(): SessionUser | null {
  return null;
}

/** Loads /api/users/me after hydration and exposes the current user. */
export function useCurrentUser(): {
  user: SessionUser | null;
  ready: boolean;
} {
  const user = useSyncExternalStore(
    subscribeSession,
    getClientUser,
    getServerUser,
  );
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadCurrentUser()
      .catch(() => {
        // Network errors leave the previous snapshot; pages show their own load error.
      })
      .finally(() => {
        if (!cancelled) {
          setReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { user, ready };
}
