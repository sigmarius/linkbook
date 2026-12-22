import Link from "next/link";
import { formatSavedExact, formatSavedRelative, type LinkCard } from "../model";
import { DeleteLinkButton } from "./DeleteLinkButton";

type LinkCardItemProps = {
  card: LinkCard;
  onDeleted: (id: string) => void;
};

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

export function LinkCardItem({ card, onDeleted }: LinkCardItemProps) {
  const ready = card.status === "ready";
  const relativeSaved = formatSavedRelative(card.created_at);
  const exactSaved = formatSavedExact(card.created_at);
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
      <p className="mt-2 break-all text-sm leading-6 text-foreground">
        {card.url}
      </p>
    </>
  );

  return (
    <article className="flex flex-col gap-3 rounded-[var(--radius)] border border-border bg-card px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5">
      <Link
        href={`/links/${card.id}`}
        className="min-w-0 flex-1 rounded-[var(--radius)] transition-colors hover:border-foreground/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
      >
        {body}
      </Link>
      <DeleteLinkButton
        id={card.id}
        label={deleteLabel(card)}
        onDeleted={() => onDeleted(card.id)}
      />
    </article>
  );
}
