"use client";

import { useEffect } from "react";
import {
  SignedInAccountLinks,
  clearLogoutRedirectPending,
  useCurrentUser,
} from "@/shared/auth";
import { PageHeader } from "@/shared/ui";

export function HomeHeader() {
  const { user, ready } = useCurrentUser();

  useEffect(() => {
    // Guest chrome is already on `/` before `/me` returns. Clear immediately so
    // leaving home during that probe does not keep sending `/links` back here.
    if (!user) {
      clearLogoutRedirectPending();
    }
  }, [user]);

  return (
    <PageHeader
      brandAsLink={false}
      aside={
        ready && user ? (
          <div className="flex min-w-0 items-center gap-3">
            <p className="max-w-[40%] truncate text-sm text-text-muted sm:max-w-none">
              {user.email}
            </p>
            <SignedInAccountLinks />
          </div>
        ) : undefined
      }
    />
  );
}
