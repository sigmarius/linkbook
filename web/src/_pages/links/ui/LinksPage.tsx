"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/shared/api";
import {
  SignedInAccountLinks,
  dropBrowserSessionAfterAuthFailure,
  pathAfterClosedScreenLostSession,
  useCurrentUser,
} from "@/shared/auth";
import { Button, Eyebrow, FieldMessage, PageHeader } from "@/shared/ui";
import {
  listLinks,
  pollPendingSummaryLinks,
  pollProcessingLinks,
} from "../api/links";
import {
  linksListHref,
  listCardAfterSummaryStart,
  parseListPage,
  parseListStatus,
  parseListUnread,
  rememberLinksListHref,
  shouldContinueListPoll,
  unreadAllowedForStatus,
  type LinkCard,
  type ListStatusFilter,
} from "../model";
import { LinkCardItem } from "./LinkCardItem";
import { SaveLinkForm } from "./SaveLinkForm";

type LinksPageProps = {
  pageParam?: string;
  statusParam?: string;
  unreadParam?: string;
};

const statusFilters: Array<{
  label: string;
  status?: ListStatusFilter;
}> = [
  { label: "все" },
  { label: "готово", status: "ready" },
  { label: "ошибка", status: "error" },
  { label: "обрабатывается", status: "processing" },
];

export function LinksPage({
  pageParam,
  statusParam,
  unreadParam,
}: LinksPageProps) {
  const router = useRouter();
  const { user: session, ready: hydrated } = useCurrentUser();
  const parsedPage = parseListPage(pageParam);
  const parsedStatus = parseListStatus(statusParam);
  const parsedUnread = parseListUnread(unreadParam);
  const statusFilter = parsedStatus.ok ? parsedStatus.status : undefined;
  const unreadFilter = parsedUnread.ok ? parsedUnread.unread : false;
  const listAddressValid =
    parsedPage !== undefined &&
    parsedStatus.ok &&
    parsedUnread.ok &&
    (!unreadFilter || unreadAllowedForStatus(statusFilter));
  const page = parsedPage ?? 1;
  const requestedPage = parsedPage ?? 1;
  const requestedStatus = parsedStatus.ok ? parsedStatus.status : undefined;
  const requestedUnread = parsedUnread.ok ? parsedUnread.unread : false;
  const [links, setLinks] = useState<LinkCard[]>([]);
  const [total, setTotal] = useState(0);
  const [pageSize, setPageSize] = useState(10);
  const [ownerHasProcessing, setOwnerHasProcessing] = useState(false);
  const [ownerHasPendingSummary, setOwnerHasPendingSummary] = useState(false);
  const [loadError, setLoadError] = useState<string | undefined>();
  const [highlight, setHighlight] = useState<
    | {
        id: string;
        page: number;
        status?: ListStatusFilter;
        unread: boolean;
      }
    | undefined
  >();
  const [reloadToken, setReloadToken] = useState(0);
  const listRequestKey = `${page}:${statusFilter ?? ""}:${unreadFilter ? "1" : ""}:${reloadToken}`;
  const highlightedId =
    highlight &&
    highlight.page === page &&
    highlight.status === statusFilter &&
    highlight.unread === unreadFilter
      ? highlight.id
      : undefined;
  const [settledKey, setSettledKey] = useState<string | undefined>();
  const loading = settledKey !== listRequestKey;
  const deletedIdsRef = useRef(new Set<string>());
  const listEpochRef = useRef(0);
  const processingByIdRef = useRef(new Map<string, LinkCard>());
  const pendingSummaryByIdRef = useRef(new Map<string, LinkCard>());

  const mergeProcessingFields = useCallback((cards: LinkCard[]): LinkCard[] => {
    return cards.map((card) => {
      const fresh = processingByIdRef.current.get(card.id);
      // Page data wins once the card left processing: a slower poll must not revive it.
      if (!fresh || card.status !== "processing") {
        return card;
      }
      return {
        ...card,
        status: fresh.status,
        title: fresh.title ?? card.title,
        domain: fresh.domain ?? card.domain,
      };
    });
  }, []);

  const mergePendingSummaryFields = useCallback(
    (cards: LinkCard[]): LinkCard[] => {
      return cards.map((card) => {
        const fresh = pendingSummaryByIdRef.current.get(card.id);
        // Page data wins once the summary left pending: a slower poll must not revive it.
        if (!fresh || card.summary_status !== "pending") {
          return card;
        }
        return {
          ...card,
          summary_status: fresh.summary_status,
          summary_text: fresh.summary_text,
          summary_error_code: fresh.summary_error_code,
        };
      });
    },
    [],
  );

  const mergePolledFields = useCallback(
    (cards: LinkCard[]): LinkCard[] => {
      return mergePendingSummaryFields(mergeProcessingFields(cards));
    },
    [mergePendingSummaryFields, mergeProcessingFields],
  );

  const applyProcessingPoll = useCallback(
    (result: { links: LinkCard[] }) => {
      const next = new Map<string, LinkCard>();
      for (const card of result.links) {
        if (
          card.status === "processing" &&
          !deletedIdsRef.current.has(card.id)
        ) {
          next.set(card.id, card);
        }
      }
      processingByIdRef.current = next;
      setOwnerHasProcessing(next.size > 0);
      setLinks((prev) => mergePolledFields(prev));
    },
    [mergePolledFields],
  );

  const applyPendingSummaryPoll = useCallback(
    (result: { links: LinkCard[] }) => {
      const next = new Map<string, LinkCard>();
      for (const card of result.links) {
        if (
          card.summary_status === "pending" &&
          !deletedIdsRef.current.has(card.id)
        ) {
          next.set(card.id, card);
        }
      }
      pendingSummaryByIdRef.current = next;
      setOwnerHasPendingSummary(next.size > 0);
      setLinks((prev) => mergePolledFields(prev));
    },
    [mergePolledFields],
  );

  const applyServerPage = useCallback(
    (result: {
      links: LinkCard[];
      total: number;
      page_size: number;
      page: number;
    }) => {
      setLinks(
        mergePolledFields(
          result.links.filter((item) => !deletedIdsRef.current.has(item.id)),
        ),
      );
      setTotal(result.total);
      setPageSize(result.page_size);
      if (result.links.length === 0 && result.total > 0 && result.page > 1) {
        const lastPage = Math.max(
          1,
          Math.ceil(result.total / result.page_size),
        );
        if (result.page > lastPage) {
          router.replace(linksListHref(lastPage, statusFilter, unreadFilter));
        }
      }
    },
    [mergePolledFields, router, statusFilter, unreadFilter],
  );

  useEffect(() => {
    if (!hydrated) {
      return;
    }
    if (!session) {
      router.replace(pathAfterClosedScreenLostSession());
    }
  }, [hydrated, session, router]);

  useEffect(() => {
    if (!hydrated || !session) {
      return;
    }
    if (!listAddressValid) {
      router.replace("/links");
      return;
    }
    rememberLinksListHref(linksListHref(page, statusFilter, unreadFilter));
  }, [
    hydrated,
    session,
    listAddressValid,
    page,
    statusFilter,
    unreadFilter,
    router,
  ]);

  useEffect(() => {
    if (!hydrated || !session || !listAddressValid) {
      return;
    }

    let cancelled = false;
    const epoch = listEpochRef.current;

    Promise.all([
      listLinks(requestedPage, requestedStatus, requestedUnread),
      pollProcessingLinks(),
      pollPendingSummaryLinks(),
    ])
      .then(([result, processing, pendingSummary]) => {
        if (!cancelled && epoch === listEpochRef.current) {
          applyProcessingPoll(processing);
          applyPendingSummaryPoll(pendingSummary);
          applyServerPage(result);
          setLoadError(undefined);
          setSettledKey(listRequestKey);
        }
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        if (error instanceof ApiError && error.status === 401) {
          router.replace(dropBrowserSessionAfterAuthFailure(error.code));
          return;
        }
        setLoadError("Не удалось загрузить список. Попробуй позже.");
        setSettledKey(listRequestKey);
      });

    return () => {
      cancelled = true;
    };
  }, [
    hydrated,
    session,
    router,
    listAddressValid,
    listRequestKey,
    requestedPage,
    requestedStatus,
    requestedUnread,
    reloadToken,
    applyProcessingPoll,
    applyPendingSummaryPoll,
    applyServerPage,
  ]);

  const shouldPoll = shouldContinueListPoll({
    ownerHasProcessing,
    ownerHasPendingSummary,
    visibleCards: links,
  });

  useEffect(() => {
    if (!hydrated || !session || !shouldPoll || !listAddressValid) {
      return;
    }

    let cancelled = false;
    const timer = window.setInterval(() => {
      const epoch = listEpochRef.current;
      Promise.all([
        listLinks(requestedPage, requestedStatus, requestedUnread),
        pollProcessingLinks(),
        pollPendingSummaryLinks(),
      ])
        .then(([result, processing, pendingSummary]) => {
          if (!cancelled && epoch === listEpochRef.current) {
            applyProcessingPoll(processing);
            applyPendingSummaryPoll(pendingSummary);
            applyServerPage(result);
          }
        })
        .catch((error: unknown) => {
          if (cancelled) {
            return;
          }
          if (error instanceof ApiError && error.status === 401) {
            router.replace(dropBrowserSessionAfterAuthFailure(error.code));
          }
        });
    }, 2500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    hydrated,
    session,
    shouldPoll,
    listAddressValid,
    requestedPage,
    requestedStatus,
    requestedUnread,
    router,
    applyProcessingPoll,
    applyPendingSummaryPoll,
    applyServerPage,
  ]);

  function onSaved() {
    setHighlight(undefined);
    listEpochRef.current += 1;
    setReloadToken((token) => token + 1);
  }

  function onDuplicate(highlightId: string | undefined) {
    setHighlight(
      highlightId
        ? { id: highlightId, page, status: statusFilter, unread: unreadFilter }
        : undefined,
    );
  }

  function onDeleted(id: string) {
    deletedIdsRef.current.add(id);
    listEpochRef.current += 1;
    setLinks((prev) => prev.filter((item) => item.id !== id));
    setTotal((prev) => Math.max(0, prev - 1));
    setReloadToken((token) => token + 1);
  }

  function onRetried(updated: LinkCard) {
    // Drop in-flight polls so a slower error response cannot hide processing.
    listEpochRef.current += 1;
    processingByIdRef.current.set(updated.id, updated);
    setOwnerHasProcessing(true);
    setLinks((prev) =>
      prev.map((item) =>
        item.id === updated.id
          ? {
              ...item,
              ...updated,
              created_at: updated.created_at || item.created_at,
            }
          : item,
      ),
    );
  }

  function onSummaryStarted(updated: LinkCard) {
    // Drop in-flight polls so a slower none/error page cannot hide pending.
    listEpochRef.current += 1;
    pendingSummaryByIdRef.current.set(updated.id, updated);
    setOwnerHasPendingSummary(true);
    setLinks((prev) =>
      prev.map((item) =>
        item.id === updated.id
          ? listCardAfterSummaryStart(item, updated)
          : item,
      ),
    );
  }

  if (!hydrated || !session) {
    return (
      <div className="flex min-h-full flex-1 flex-col">
        <PageHeader />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 py-16">
          <FieldMessage>Загружаю список...</FieldMessage>
        </main>
      </div>
    );
  }

  const listReady = !loading && !loadError;
  const libraryEmpty =
    listReady && statusFilter === undefined && !unreadFilter && total === 0;
  const filterEmpty =
    listReady && (statusFilter !== undefined || unreadFilter) && total === 0;
  const unreadAllowed = unreadAllowedForStatus(statusFilter);
  const showPager = listReady && total > pageSize;
  const canGoBack = page > 1;
  const canGoForward = page * pageSize < total;
  const visibleIds = listReady ? links.map((card) => card.id) : [];

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PageHeader
        aside={
          <div className="flex min-w-0 items-center gap-3">
            <p className="max-w-[40%] truncate text-sm text-text-muted sm:max-w-none">
              {session.email}
            </p>
            <SignedInAccountLinks />
          </div>
        }
      />

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 px-6 py-10 sm:py-14">
        <div className="flex flex-col gap-3">
          <Eyebrow>Библиотека</Eyebrow>
          <h1 className="text-3xl font-semibold tracking-tight text-text sm:text-4xl">
            Мои ссылки
          </h1>
          {libraryEmpty ? (
            <p className="max-w-xl text-base leading-7 text-text-muted">
              Пока пусто. Сохрани первую ссылку - карточка появится здесь.
            </p>
          ) : (
            <p className="max-w-xl text-base leading-7 text-text-muted">
              Сохрани новую статью или вернись к уже добавленным.
            </p>
          )}
        </div>

        <SaveLinkForm
          onSaved={onSaved}
          visibleIds={visibleIds}
          onDuplicate={onDuplicate}
          canSubmit={!loading}
        />

        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Фильтр по статусу"
        >
          {statusFilters.map((item) => {
            const selected = item.status === statusFilter;
            return (
              <Button
                key={item.label}
                type="button"
                variant={selected ? "primary" : "ghost"}
                aria-pressed={selected}
                onClick={() => {
                  router.push(
                    linksListHref(
                      1,
                      item.status,
                      unreadFilter && unreadAllowedForStatus(item.status),
                    ),
                  );
                }}
              >
                {item.label}
              </Button>
            );
          })}
        </div>

        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Фильтр по прочтению"
        >
          <Button
            type="button"
            variant={unreadFilter ? "primary" : "ghost"}
            aria-pressed={unreadFilter}
            disabled={!unreadAllowed}
            onClick={() => {
              router.push(linksListHref(1, statusFilter, !unreadFilter));
            }}
          >
            непрочитанные
          </Button>
        </div>

        {!loading && loadError ? (
          <FieldMessage tone="error" role="alert">
            {loadError}
          </FieldMessage>
        ) : null}

        {loading ? <FieldMessage>Загружаю список...</FieldMessage> : null}

        {filterEmpty ? (
          <p className="max-w-xl text-base leading-7 text-text-muted">
            По этому фильтру ссылок нет.
          </p>
        ) : null}

        {!loading && !loadError && links.length > 0 ? (
          <ul className="flex flex-col gap-3">
            {links.map((card) => (
              <li key={card.id}>
                <LinkCardItem
                  card={card}
                  highlighted={card.id === highlightedId}
                  onDeleted={onDeleted}
                  onRetried={onRetried}
                  onSummaryStarted={onSummaryStarted}
                />
              </li>
            ))}
          </ul>
        ) : null}

        {showPager ? (
          <nav
            className="flex items-center justify-between gap-3"
            aria-label="Страницы библиотеки"
          >
            <Button
              type="button"
              variant="ghost"
              disabled={!canGoBack}
              onClick={() => {
                router.push(
                  linksListHref(page - 1, statusFilter, unreadFilter),
                );
              }}
            >
              Назад
            </Button>
            <FieldMessage>Страница {page}</FieldMessage>
            <Button
              type="button"
              variant="ghost"
              disabled={!canGoForward}
              onClick={() => {
                router.push(
                  linksListHref(page + 1, statusFilter, unreadFilter),
                );
              }}
            >
              Вперед
            </Button>
          </nav>
        ) : null}
      </main>
    </div>
  );
}
