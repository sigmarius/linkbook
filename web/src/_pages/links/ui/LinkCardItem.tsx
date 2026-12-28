import Link from "next/link";
import { Card, TextLink } from "@/shared/ui";
import {
  cardActions,
  cardCanGenerateSummary,
  cardCanRetry,
  formatReadingTime,
  formatReadMark,
  formatSavedExact,
  formatSavedRelative,
  formatViewCount,
  readingSummaryBlock,
  type CardAction,
  type LinkCard,
} from "../model";
import { DeleteLinkButton } from "./DeleteLinkButton";
import { GenerateSummaryButton } from "./GenerateSummaryButton";
import { RetryLinkButton } from "./RetryLinkButton";

type LinkCardItemProps = {
  card: LinkCard;
  highlighted?: boolean;
  onDeleted: (id: string) => void;
  onRetried: (card: LinkCard) => void;
  onSummaryStarted: (card: LinkCard) => void;
};

const actionClassName =
  "text-sm font-medium text-text underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus";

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
      <TextLink href={action.href} external>
        {action.label}
      </TextLink>
    );
  }

  return <TextLink href={action.href}>{action.label}</TextLink>;
}

export function LinkCardItem({
  card,
  highlighted = false,
  onDeleted,
  onRetried,
  onSummaryStarted,
}: LinkCardItemProps) {
  const ready = card.status === "ready";
  const relativeSaved = formatSavedRelative(card.created_at);
  const exactSaved = formatSavedExact(card.created_at);
  const readingTime = formatReadingTime(card.status, card.reading_minutes);
  const readMark = formatReadMark(card.read);
  const actions = cardActions(card);
  const summaryBlock = ready ? readingSummaryBlock(card) : null;
  const body = (
    <>
      {ready ? (
        <h2 className="text-base font-semibold leading-6 text-text">
          {statusLabel(card)}
        </h2>
      ) : (
        <p
          className="text-xs font-medium tracking-[0.14em] text-text-muted uppercase"
          role={card.status === "error" ? "alert" : undefined}
        >
          {statusLabel(card)}
        </p>
      )}
      {summaryBlock ? (
        <p
          className={
            summaryBlock.kind === "error"
              ? "mt-2 hidden text-sm leading-6 text-danger sm:group-hover:block sm:group-focus-within:block"
              : "mt-2 hidden text-sm leading-6 text-text-secondary sm:group-hover:block sm:group-focus-within:block"
          }
          role={summaryBlock.kind === "error" ? "alert" : undefined}
        >
          {summaryBlock.text}
        </p>
      ) : null}
      {card.domain ? (
        <p className="mt-1 text-sm text-text-muted">{card.domain}</p>
      ) : null}
      <p className="mt-1 text-sm text-text-muted">
        <time dateTime={card.created_at} title={exactSaved}>
          {relativeSaved}
        </time>
      </p>
      <p className="mt-1 text-sm text-text-muted">
        {formatViewCount(card.view_count)}
      </p>
      {readingTime ? (
        <p className="mt-1 text-sm text-text-muted">{readingTime}</p>
      ) : null}
      {readMark ? (
        <p className="mt-1 text-sm text-text-muted">{readMark}</p>
      ) : null}
      <p className="mt-2 break-all text-sm leading-6 text-text">{card.url}</p>
    </>
  );

  return (
    <Card
      as="article"
      highlighted={highlighted}
      data-highlighted={highlighted ? "true" : undefined}
      className="group flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:px-5"
    >
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <Link
          href={`/links/${card.id}`}
          className="min-w-0 rounded-[var(--radius-lg)] transition-colors hover:border-accent/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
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
          {cardCanGenerateSummary(card) ? (
            <GenerateSummaryButton
              id={card.id}
              className={actionClassName}
              onStarted={onSummaryStarted}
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
    </Card>
  );
}
