import Link from "next/link";
import {
  cardActions,
  cardCanRetry,
  formatReadingTime,
  formatReadMark,
  formatSavedExact,
  formatSavedRelative,
  formatViewCount,
  type CardAction,
  type LinkCard,
} from "../model";
import { DeleteLinkButton } from "./DeleteLinkButton";
import { RetryLinkButton } from "./RetryLinkButton";

type LinkCardItemProps = {
  card: LinkCard;
  highlighted?: boolean;
  onDeleted: (id: string) => void;
  onRetried: (card: LinkCard) => void;
};

const actionClassName =
  "text-sm font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground";

function statusLabel(card: LinkCard): string {
  switch (card.status) {
    case "processing":
      return "Обрабатываем ссылку...";
    case "ready":
      return card.title?.trim() ? card.title : "Готово";
    case "error":
      return "Не удалось обработать ссылку";
    default:
      return card.status;
  }
}

function deleteLabel(card: LinkCard): string {
  const name = card.title?.trim() || card.url;
  return `Удалить ${name}`;
}

function CardActionLink({ action }: { action: CardAction }) {
  if (action.newTab) {
    return (
      <a
        href={action.href}
        target="_blank"
        rel="noopener noreferrer"
        className={actionClassName}
      >
        {action.label}
      </a>
    );
  }

  return (
    <Link href={action.href} className={actionClassName}>
      {action.label}
    </Link>
  );
}

export function LinkCardItem({
  card,
  highlighted = false,
  onDeleted,
  onRetried,
}: LinkCardItemProps) {
  const ready = card.status === "ready";
  const relativeSaved = formatSavedRelative(card.created_at);
  const exactSaved = formatSavedExact(card.created_at);
  const readingTime = formatReadingTime(card.status, card.reading_minutes);
  const readMark = formatReadMark(card.read);
  const actions = cardActions(card);
  const body = (
    <>
      {ready ? (
        <h2 className="text-base font-semibold leading-6 text-foreground">
          {statusLabel(card)}
        </h2>
      ) : (
        <p
          className="text-xs font-medium tracking-[0.14em] text-muted uppercase"
          role={card.status === "error" ? "alert" : undefined}
        >
          {statusLabel(card)}
        </p>
      )}
      {card.domain ? (
        <p className="mt-1 text-sm text-muted">{card.domain}</p>
      ) : null}
      <p className="mt-1 text-sm text-muted">
        <time dateTime={card.created_at} title={exactSaved}>
          {relativeSaved}
        </time>
      </p>
      <p className="mt-1 text-sm text-muted">
        {formatViewCount(card.view_count)}
      </p>
      {readingTime ? (
        <p className="mt-1 text-sm text-muted">{readingTime}</p>
      ) : null}
      {readMark ? <p className="mt-1 text-sm text-muted">{readMark}</p> : null}
      <p className="mt-2 break-all text-sm leading-6 text-foreground">
        {card.url}
      </p>
    </>
  );

  return (
    <article
      data-highlighted={highlighted ? "true" : undefined}
      className={`flex flex-col gap-3 rounded-[var(--radius)] border bg-card px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5 ${
        highlighted
          ? "border-foreground ring-1 ring-foreground/30"
          : "border-border"
      }`}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <Link
          href={`/links/${card.id}`}
          className="min-w-0 rounded-[var(--radius)] transition-colors hover:border-foreground/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
        >
          {body}
        </Link>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {actions.map((action) => (
            <CardActionLink key={action.id} action={action} />
          ))}
          {cardCanRetry(card.status) ? (
            <RetryLinkButton
              id={card.id}
              className={actionClassName}
              onRetried={onRetried}
              onMissing={() => onDeleted(card.id)}
            />
          ) : null}
        </div>
      </div>
      <DeleteLinkButton
        id={card.id}
        label={deleteLabel(card)}
        onDeleted={() => onDeleted(card.id)}
      />
    </article>
  );
}
