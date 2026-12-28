"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ApiError } from "@/shared/api";
import {
  SignedInAccountLinks,
  dropBrowserSessionAfterAuthFailure,
  pathAfterClosedScreenLostSession,
  useCurrentUser,
} from "@/shared/auth";
import { FieldMessage, PageHeader, TextLink } from "@/shared/ui";
import { getLink, recordLinkView } from "../api/links";
import {
  articleHTMLForReading,
  cardCanGenerateSummary,
  cardCanRetry,
  formatReadingTime,
  formatSavedExact,
  formatSavedRelative,
  formatViewCount,
  mergeViewCount,
  readingCardAfterRetry,
  readingColumnMaxWidth,
  readingFontSize,
  readingPrefsServerSnapshot,
  readingPrefsSnapshot,
  rememberReadingPrefs,
  resolveViewCount,
  readingCardAfterSummaryStart,
  readingOriginalAction,
  rememberedLinksListHref,
  readingSummaryBlock,
  sanitizeArticleHTML,
  scheduleReadingView,
  shouldContinueReadingPoll,
  subscribeReadingPrefs,
  type LinkCard,
  type LinkRead,
} from "../model";
import { DeleteLinkButton } from "./DeleteLinkButton";
import { GenerateSummaryButton } from "./GenerateSummaryButton";
import { ReadMarkToggle } from "./ReadMarkToggle";
import { ReadingPrefsControls } from "./ReadingPrefsControls";
import { RetryLinkButton } from "./RetryLinkButton";

type LinkReadPageProps = {
  id: string;
};

function subscribeListHref() {
  return () => {};
}

function listHrefServerSnapshot() {
  return "/links";
}

export function LinkReadPage({ id }: LinkReadPageProps) {
  const router = useRouter();
  const { user: session, ready: hydrated } = useCurrentUser();
  const [card, setCard] = useState<LinkRead | null>(null);
  const [loadError, setLoadError] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const readingPrefs = useSyncExternalStore(
    subscribeReadingPrefs,
    readingPrefsSnapshot,
    readingPrefsServerSnapshot,
  );
  const [pollEpoch, setPollEpoch] = useState(0);
  const listHref = useSyncExternalStore(
    subscribeListHref,
    rememberedLinksListHref,
    listHrefServerSnapshot,
  );
  const deletingRef = useRef(false);
  // After retry or manual summary start the first GET must keep polling:
  // error reading and a finished summary poll had already stopped the timer.
  const resumePollIdRef = useRef<string | null>(null);
  // POST view can finish before the first GET; ready/error screens do not GET again.
  const pendingViewCountRef = useRef<number | undefined>(undefined);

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

    pendingViewCountRef.current = undefined;
    // One POST per visit. Retry restarts GET polling and must not record another opening.
    return scheduleReadingView(() => {
      recordLinkView(id)
        .then((updated) => {
          if (updated.id !== id) {
            return;
          }
          pendingViewCountRef.current = mergeViewCount(
            pendingViewCountRef.current,
            updated.view_count,
          );
          setCard((current) => {
            if (!current || current.id !== updated.id) {
              return current;
            }
            return {
              ...current,
              view_count: resolveViewCount({
                current: current.view_count,
                incoming: updated.view_count,
                pending: pendingViewCountRef.current,
              }),
            };
          });
        })
        .catch((error: unknown) => {
          if (error instanceof ApiError && error.status === 401) {
            router.replace(dropBrowserSessionAfterAuthFailure(error.code));
          }
        });
    });
  }, [hydrated, session, id, router]);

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
          setCard((current) => ({
            ...result,
            view_count: resolveViewCount({
              current:
                current?.id === result.id ? current.view_count : undefined,
              incoming: result.view_count,
              pending: pendingViewCountRef.current,
            }),
          }));
          setLoadError(undefined);
          if (shouldContinueReadingPoll(result)) {
            timer = window.setTimeout(() => load(true), 2500);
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

    load(resumePollIdRef.current === id);

    return () => {
      cancelled = true;
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, [hydrated, session, id, router, pollEpoch]);

  if (!hydrated || !session) {
    return (
      <div className="flex min-h-full flex-1 flex-col">
        <PageHeader />
        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 py-16">
          <FieldMessage>Загружаю статью...</FieldMessage>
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
  const retryClassName =
    "text-sm font-medium text-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";
  const original = card ? readingOriginalAction(card.url) : null;
  const relativeSaved = card ? formatSavedRelative(card.created_at) : "";
  const exactSaved = card ? formatSavedExact(card.created_at) : "";
  const readingTime = card
    ? formatReadingTime(card.status, card.reading_minutes)
    : null;
  const summaryBlock = card && readingReady ? readingSummaryBlock(card) : null;
  const canGenerateSummary = Boolean(card && cardCanGenerateSummary(card));
  const generateSummaryClassName =
    "text-sm font-medium text-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

  function onRetried(updated: LinkCard) {
    // Restart GET polling: error reading stops the timer, so a local status swap is not enough.
    setCard((current) =>
      current ? readingCardAfterRetry(current, updated) : current,
    );
    setLoadError(undefined);
    resumePollIdRef.current = id;
    setPollEpoch((epoch) => epoch + 1);
  }

  function onSummaryStarted(updated: LinkCard) {
    // Restart GET polling: a ready card without pending summary had already stopped the timer.
    setCard((current) =>
      current ? readingCardAfterSummaryStart(current, updated) : current,
    );
    setLoadError(undefined);
    resumePollIdRef.current = id;
    setPollEpoch((epoch) => epoch + 1);
  }

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PageHeader
        brandHref={listHref}
        aside={
          <div className="flex min-w-0 items-center gap-3">
            <p className="max-w-[40%] truncate text-sm text-text-muted sm:max-w-none">
              {session.email}
            </p>
            <SignedInAccountLinks />
          </div>
        }
      />

      <main
        className={`mx-auto flex w-full flex-1 flex-col gap-8 px-6 py-10 sm:py-14 ${
          readingReady ? "" : "max-w-3xl"
        }`}
        style={
          readingReady
            ? { maxWidth: readingColumnMaxWidth(readingPrefs.width) }
            : undefined
        }
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TextLink href={listHref} tone="muted">
            К списку
          </TextLink>
          {card ? (
            <DeleteLinkButton
              id={card.id}
              label={deleteLabel}
              onDeleted={() => router.replace(listHref)}
              onDeletingChange={(deleting) => {
                deletingRef.current = deleting;
              }}
            />
          ) : null}
        </div>

        {loadError ? (
          <FieldMessage tone="error" role="alert">
            {loadError}
          </FieldMessage>
        ) : null}

        {loading ? <FieldMessage>Загружаю статью...</FieldMessage> : null}

        {card && original ? (
          <div className="flex flex-col gap-3">
            <p className="break-all text-sm leading-6 text-text">{card.url}</p>
            <TextLink href={original.href} external>
              {original.label}
            </TextLink>
            <p className="text-sm text-text-muted">
              <time dateTime={card.created_at} title={exactSaved}>
                {relativeSaved}
              </time>
            </p>
            <p className="text-sm text-text-muted">
              {formatViewCount(card.view_count)}
            </p>
            {readingTime ? (
              <p className="text-sm text-text-muted">{readingTime}</p>
            ) : null}
            {readingReady ? (
              <>
                <ReadMarkToggle
                  id={card.id}
                  read={card.read}
                  className="text-sm font-medium text-text"
                  onChanged={(updated) => {
                    setCard((current) =>
                      current && current.id === updated.id
                        ? { ...current, read: updated.read }
                        : current,
                    );
                  }}
                  onMissing={() => {
                    setCard(null);
                    setLoadError("Карточка недоступна.");
                  }}
                />
                <ReadingPrefsControls
                  prefs={readingPrefs}
                  onChange={rememberReadingPrefs}
                />
              </>
            ) : null}
          </div>
        ) : null}

        {card && readingReady ? (
          <article className="flex flex-col gap-6">
            <h1 className="text-3xl font-semibold tracking-tight text-text sm:text-4xl">
              {title}
            </h1>
            {summaryBlock || canGenerateSummary ? (
              <div className="flex flex-col items-start gap-3">
                {summaryBlock ? (
                  <p
                    className={
                      summaryBlock.kind === "error"
                        ? "text-sm leading-6 text-danger"
                        : "text-sm leading-6 text-text-secondary"
                    }
                    role={summaryBlock.kind === "error" ? "alert" : undefined}
                  >
                    {summaryBlock.text}
                  </p>
                ) : null}
                {canGenerateSummary && card ? (
                  <GenerateSummaryButton
                    id={card.id}
                    className={generateSummaryClassName}
                    onStarted={onSummaryStarted}
                    onMissing={() => {
                      setCard(null);
                      setLoadError("Карточка недоступна.");
                    }}
                  />
                ) : null}
              </div>
            ) : null}
            {html ? (
              <div
                className="article-body"
                style={{ fontSize: readingFontSize(readingPrefs.font) }}
                dangerouslySetInnerHTML={{ __html: html }}
              />
            ) : (
              <FieldMessage>Текст статьи пока недоступен.</FieldMessage>
            )}
          </article>
        ) : null}

        {card && !readingReady ? (
          <section className="flex flex-col gap-4">
            <p
              className="text-xs font-medium tracking-[0.14em] text-text-muted uppercase"
              role={card.status === "error" ? "alert" : undefined}
            >
              {unavailableLabel}
            </p>
            <FieldMessage>Чистый текст статьи пока недоступен.</FieldMessage>
            {cardCanRetry(card.status) ? (
              <RetryLinkButton
                id={card.id}
                className={retryClassName}
                onRetried={onRetried}
                onMissing={() => {
                  setCard(null);
                  setLoadError("Карточка недоступна.");
                }}
              />
            ) : null}
          </section>
        ) : null}
      </main>
    </div>
  );
}
