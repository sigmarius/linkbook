"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ApiError } from "@/shared/api";
import { getSession, subscribeSession, type Session } from "@/shared/auth";
import { BrandMark } from "@/shared/ui";
import { getLink } from "../api/links";
import {
  articleHTMLForReading,
  sanitizeArticleHTML,
  type LinkRead,
} from "../model";
import { DeleteLinkButton } from "./DeleteLinkButton";

type LinkReadPageProps = {
  id: string;
};

function getClientSession(): Session | null {
  return getSession();
}

function getServerSession(): Session | null {
  return null;
}

function subscribeHydration(): () => void {
  return () => {};
}

function getClientHydrated(): boolean {
  return true;
}

function getServerHydrated(): boolean {
  return false;
}

export function LinkReadPage({ id }: LinkReadPageProps) {
  const router = useRouter();
  const session = useSyncExternalStore(
    subscribeSession,
    getClientSession,
    getServerSession,
  );
  const hydrated = useSyncExternalStore(
    subscribeHydration,
    getClientHydrated,
    getServerHydrated,
  );
  const [card, setCard] = useState<LinkRead | null>(null);
  const [loadError, setLoadError] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const deletingRef = useRef(false);

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    if (!session) {
      router.replace("/login");
    }
  }, [hydrated, session, router]);

  useEffect(() => {
    if (!hydrated || !session) {
      return;
    }

    let cancelled = false;
    let timer: number | undefined;

    const load = (isPoll: boolean) => {
      getLink(id)
        .then((result) => {
          if (cancelled) {
            return;
          }
          setCard(result);
          setLoadError(undefined);
          if (result.status === "processing") {
            timer = window.setTimeout(() => load(true), 2500);
          }
        })
        .catch((error: unknown) => {
          if (cancelled) {
            return;
          }
          if (error instanceof ApiError && error.status === 401) {
            router.replace("/login");
            return;
          }
          if (error instanceof ApiError && error.status === 404) {
            if (deletingRef.current) {
              return;
            }
            setLoadError("Карточка недоступна.");
            return;
          }
          if (!isPoll) {
            setLoadError("Не удалось открыть статью. Попробуй позже.");
            return;
          }
          timer = window.setTimeout(() => load(true), 2500);
        })
        .finally(() => {
          if (!cancelled && !isPoll) {
            setLoading(false);
          }
        });
    };

    load(false);

    return () => {
      cancelled = true;
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [hydrated, session, id, router]);

  if (!hydrated || !session) {
    return (
      <div className="flex min-h-full flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
          <BrandMark />
          <p className="text-sm text-muted">Личная библиотека ссылок</p>
        </header>
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 py-16">
          <p className="text-sm text-muted">Загружаю статью...</p>
        </main>
      </div>
    );
  }

  const title = card?.title?.trim() ? card.title : "Статья";
  const html = card
    ? sanitizeArticleHTML(articleHTMLForReading(card), card.url)
    : "";
  const readingReady = card?.status === "ready";
  const unavailableLabel =
    card?.status === "error"
      ? "Не удалось обработать ссылку"
      : "Обрабатываем ссылку...";
  const deleteLabel = card
    ? `Удалить ${card.title?.trim() || card.url}`
    : "Удалить";

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
        <BrandMark href="/links" />
        <p className="max-w-[50%] truncate text-sm text-muted">
          {session.user.email}
        </p>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-10 sm:py-14">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/links"
            className="text-sm text-muted underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            К списку
          </Link>
          {card ? (
            <DeleteLinkButton
              id={card.id}
              label={deleteLabel}
              onDeleted={() => router.replace("/links")}
              onUnauthorized={() => router.replace("/login")}
              onDeletingChange={(deleting) => {
                deletingRef.current = deleting;
              }}
            />
          ) : null}
        </div>

        {loadError ? (
          <p role="alert" className="text-sm text-danger">
            {loadError}
          </p>
        ) : null}

        {loading ? (
          <p className="text-sm text-muted">Загружаю статью...</p>
        ) : null}

        {card && readingReady ? (
          <article className="flex flex-col gap-6">
            <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
              {title}
            </h1>
            {html ? (
              <div
                className="article-body"
                dangerouslySetInnerHTML={{ __html: html }}
              />
            ) : (
              <p className="text-sm text-muted">
                Текст статьи пока недоступен.
              </p>
            )}
          </article>
        ) : null}

        {card && !readingReady ? (
          <section className="flex flex-col gap-4">
            <p
              className="text-xs font-medium tracking-[0.14em] text-muted uppercase"
              role={card.status === "error" ? "alert" : undefined}
            >
              {unavailableLabel}
            </p>
            <p className="break-all text-sm leading-6 text-foreground">
              {card.url}
            </p>
            <p className="text-sm text-muted">
              Чистый текст статьи пока недоступен.
            </p>
          </section>
        ) : null}
      </main>
    </div>
  );
}
