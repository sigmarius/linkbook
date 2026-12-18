import type { LinkCard } from "../model";

type LinkCardItemProps = {
  card: LinkCard;
};

function statusLabel(status: string): string {
  switch (status) {
    case "processing":
      return "Обрабатываем ссылку...";
    default:
      return status;
  }
}

export function LinkCardItem({ card }: LinkCardItemProps) {
  return (
    <article className="rounded-[var(--radius)] border border-border bg-card px-4 py-4 sm:px-5">
      <p className="text-xs font-medium tracking-[0.14em] text-muted uppercase">
        {statusLabel(card.status)}
      </p>
      <p className="mt-2 break-all text-sm leading-6 text-foreground">
        {card.url}
      </p>
    </article>
  );
}
