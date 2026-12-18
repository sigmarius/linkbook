"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { getSession, subscribeSession, type Session } from "@/shared/auth";
import { ArrowUpRight } from "@/shared/ui";

function getClientSession(): Session | null {
  return getSession();
}

function getServerSession(): Session | null {
  return null;
}

export function HomeAuthLinks() {
  const session = useSyncExternalStore(
    subscribeSession,
    getClientSession,
    getServerSession,
  );

  if (session) {
    return (
      <div className="flex flex-wrap items-center gap-4">
        <p className="text-sm text-muted">
          Вы вошли как{" "}
          <span className="font-medium text-foreground">
            {session.user.email}
          </span>
        </p>
        <Link
          href="/links"
          className="inline-flex h-12 items-center justify-between gap-4 rounded-[var(--radius)] bg-foreground px-5 text-sm font-medium text-background transition-colors hover:bg-foreground/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          Мои ссылки
          <ArrowUpRight className="size-4" />
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Link
        href="/login"
        className="inline-flex h-12 items-center justify-between gap-4 rounded-[var(--radius)] bg-foreground px-5 text-sm font-medium text-background transition-colors hover:bg-foreground/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        Вход
        <ArrowUpRight className="size-4" />
      </Link>
      <Link
        href="/register"
        className="inline-flex h-12 items-center px-2 text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        Регистрация
      </Link>
    </div>
  );
}
