"use client";

import { useCurrentUser } from "@/shared/auth";
import { ArrowUpRight, ButtonLink, TextLink } from "@/shared/ui";

export function HomeAuthLinks() {
  const { user, ready } = useCurrentUser();

  if (ready && user) {
    return (
      <div className="flex flex-wrap items-center gap-4">
        <p className="text-sm text-text-muted">
          Вы вошли как{" "}
          <span className="font-medium text-text">{user.email}</span>
        </p>
        <ButtonLink href="/links" className="justify-between gap-4">
          Мои ссылки
          <ArrowUpRight className="size-4" />
        </ButtonLink>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <ButtonLink href="/login" className="justify-between gap-4">
        Вход
        <ArrowUpRight className="size-4" />
      </ButtonLink>
      <TextLink href="/register" className="inline-flex h-12 items-center px-2">
        Регистрация
      </TextLink>
    </div>
  );
}
