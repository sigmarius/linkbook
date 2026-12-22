"use client";

import { LogoutButton, useCurrentUser } from "@/shared/auth";
import { BrandMark } from "@/shared/ui";

export function HomeHeader() {
  const { user, ready } = useCurrentUser();

  return (
    <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
      <BrandMark asLink={false} />
      {ready && user ? (
        <div className="flex min-w-0 items-center gap-3">
          <p className="max-w-[40%] truncate text-sm text-muted sm:max-w-none">
            {user.email}
          </p>
          <LogoutButton />
        </div>
      ) : (
        <p className="text-sm text-muted">Личная библиотека ссылок</p>
      )}
    </header>
  );
}
