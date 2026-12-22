"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";
import {
  LogoutButton,
  dropBrowserSessionAfterAuthFailure,
  getLastAuthFailureCode,
  isPasswordChangeRedirectPending,
  loginPathAfterPasswordChange,
  useCurrentUser,
} from "@/shared/auth";
import { BrandMark } from "@/shared/ui";
import { PasswordChangeForm } from "./PasswordChangeForm";

export function PasswordChangePage() {
  const router = useRouter();
  const { user: session, ready: hydrated } = useCurrentUser();

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    if (!session) {
      // Successful change clears the in-memory user on purpose; keep the login notice.
      if (isPasswordChangeRedirectPending()) {
        router.replace(loginPathAfterPasswordChange());
        return;
      }
      router.replace(
        dropBrowserSessionAfterAuthFailure(getLastAuthFailureCode()),
      );
    }
  }, [hydrated, session, router]);

  if (!hydrated || !session) {
    return (
      <div className="flex min-h-full flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
          <BrandMark />
          <p className="text-sm text-muted">Личная библиотека ссылок</p>
        </header>
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 py-16">
          <p className="text-sm text-muted">Загружаю страницу...</p>
        </main>
      </div>
    );
  }

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
        <BrandMark />
        <div className="flex min-w-0 items-center gap-3">
          <p className="max-w-[40%] truncate text-sm text-muted sm:max-w-none">
            {session.email}
          </p>
          <Link
            href="/password"
            className="text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            Смена пароля
          </Link>
          <LogoutButton />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-6 py-10 sm:py-14">
        <PasswordChangeForm />
      </main>
    </div>
  );
}
