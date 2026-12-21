import Link from "next/link";
import type { LinkCard } from "../model";

type LinkCardItemProps = {
  card: LinkCard;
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

export function LinkCardItem({ card }: LinkCardItemProps) {
  const ready = card.status === "ready";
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
      <p className="mt-2 break-all text-sm leading-6 text-foreground">
        {card.url}
      </p>
    </>
  );

  if (ready) {
    return (
      <Link
        href={`/links/${card.id}`}
        className="block rounded-[var(--radius)] border border-border bg-card px-4 py-4 transition-colors hover:border-foreground/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground sm:px-5"
      >
        <article>{body}</article>
      </Link>
    );
  }

  return (
    <article className="rounded-[var(--radius)] border border-border bg-card px-4 py-4 sm:px-5">
      {body}
    </article>
  );
}
