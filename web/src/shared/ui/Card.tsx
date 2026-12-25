import { cn } from "@/shared/lib";

type CardProps = React.HTMLAttributes<HTMLElement> & {
  as?: "article" | "div" | "section";
  highlighted?: boolean;
};

/** Surface block with soft radius and shadow. Border stays for error and highlight states. */
export function Card({
  as: Comp = "div",
  highlighted = false,
  className,
  ...props
}: CardProps) {
  return (
    <Comp
      className={cn(
        "rounded-[var(--radius-lg)] border bg-surface px-4 py-4 shadow-[var(--shadow-sm)]",
        highlighted ? "border-accent ring-2 ring-accent/20" : "border-line",
        className,
      )}
      {...props}
    />
  );
}
