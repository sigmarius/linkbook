"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ApiError } from "@/shared/api";
import { getSession, subscribeSession, type Session } from "@/shared/auth";
import { BrandMark } from "@/shared/ui";
import { listLinks } from "../api/links";
import type { LinkCard } from "../model";
import { LinkCardItem } from "./LinkCardItem";
import { SaveLinkForm } from "./SaveLinkForm";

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

export function LinksPage() {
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
  const [links, setLinks] = useState<LinkCard[]>([]);
  const [loadError, setLoadError] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const deletedIdsRef = useRef(new Set<string>());
  const listEpochRef = useRef(0);

  function applyServerLinks(items: LinkCard[]) {
    setLinks(items.filter((item) => !deletedIdsRef.current.has(item.id)));
  }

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
    const epoch = listEpochRef.current;

    listLinks()
      .then((result) => {
        if (!cancelled && epoch === listEpochRef.current) {
          applyServerLinks(result.links);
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
        setLoadError("Не удалось загрузить список. Попробуй позже.");
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [hydrated, session, router]);

  const hasProcessing = links.some((card) => card.status === "processing");

  useEffect(() => {
    if (!hydrated || !session || !hasProcessing) {
      return;
    }

    let cancelled = false;
    const timer = window.setInterval(() => {
      const epoch = listEpochRef.current;
      listLinks()
        .then((result) => {
          if (!cancelled && epoch === listEpochRef.current) {
            applyServerLinks(result.links);
          }
        })
        .catch((error: unknown) => {
          if (cancelled) {
            return;
          }
          if (error instanceof ApiError && error.status === 401) {
            router.replace("/login");
          }
        });
    }, 2500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [hydrated, session, hasProcessing, router]);

  function onSaved(card: LinkCard) {
    setLinks((prev) => [card, ...prev.filter((item) => item.id !== card.id)]);
  }

  function onDeleted(id: string) {
    deletedIdsRef.current.add(id);
    listEpochRef.current += 1;
    setLinks((prev) => prev.filter((item) => item.id !== id));
  }

  if (!hydrated || !session) {
    return (
      <div className="flex min-h-full flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
          <BrandMark />
          <p className="text-sm text-muted">Личная библиотека ссылок</p>
        </header>
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 py-16">
          <p className="text-sm text-muted">Загружаю список...</p>
        </main>
      </div>
    );
  }

  const empty = !loading && !loadError && links.length === 0;

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
        <BrandMark />
        <p className="max-w-[50%] truncate text-sm text-muted">
          {session.user.email}
        </p>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-10 sm:py-14">
        <div className="flex flex-col gap-3">
          <p className="text-xs font-medium tracking-[0.18em] text-muted uppercase">
            Библиотека
          </p>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Мои ссылки
          </h1>
          {empty ? (
            <p className="max-w-xl text-base leading-7 text-muted">
              Пока пусто. Сохрани первую ссылку - карточка появится здесь.
            </p>
          ) : (
            <p className="max-w-xl text-base leading-7 text-muted">
              Сохрани новую статью или вернись к уже добавленным.
            </p>
          )}
        </div>

        <SaveLinkForm onSaved={onSaved} />

        {loadError ? (
          <p role="alert" className="text-sm text-danger">
            {loadError}
          </p>
        ) : null}

        {loading ? (
          <p className="text-sm text-muted">Загружаю список...</p>
        ) : null}

        {!loading && links.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {links.map((card) => (
              <li key={card.id}>
                <LinkCardItem
                  card={card}
                  onDeleted={onDeleted}
                  onUnauthorized={() => router.replace("/login")}
                />
              </li>
            ))}
          </ul>
        ) : null}
      </main>
    </div>
  );
}
