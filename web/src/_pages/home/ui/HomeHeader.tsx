"use client";

import { useCurrentUser } from "@/shared/auth";
import { BrandMark } from "@/shared/ui";

export function HomeHeader() {
  const { user, ready } = useCurrentUser();

  return (
    <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
      <BrandMark asLink={false} />
      {ready && user ? (
        <p className="max-w-[50%] truncate text-sm text-muted">{user.email}</p>
      ) : (
        <p className="text-sm text-muted">Личная библиотека ссылок</p>
      )}
    </header>
  );
}
