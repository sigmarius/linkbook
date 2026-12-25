"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect } from "react";
import {
  SignedInAccountLinks,
  pathAfterClosedScreenLostSession,
  useCurrentUser,
} from "@/shared/auth";
import { BrandMark } from "@/shared/ui";
import { PasswordChangeForm } from "@/_pages/password";
import { MCPTokensPanel } from "./MCPTokensPanel";

export function ProfilePage() {
  const router = useRouter();
  const { user: session, ready: hydrated } = useCurrentUser();

  const leaveClosedScreen = useCallback(() => {
    router.replace(pathAfterClosedScreenLostSession());
  }, [router]);

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    if (!session) {
      leaveClosedScreen();
    }
  }, [hydrated, session, leaveClosedScreen]);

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
          <SignedInAccountLinks />
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-10 px-6 py-10 sm:py-14">
        <div className="flex flex-col gap-3">
          <Link
            href="/links"
            className="text-sm text-muted underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            ← В библиотеку
          </Link>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Профиль
          </h1>
          <p className="text-sm text-muted">{session.email}</p>
        </div>

        <MCPTokensPanel onAuthLost={leaveClosedScreen} />

        <div className="max-w-md">
          <PasswordChangeForm />
        </div>
      </main>
    </div>
  );
}
