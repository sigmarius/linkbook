import { cn } from "@/shared/lib";

type ArrowUpRightProps = {
  className?: string;
  title?: string;
};

/** Brand diagonal arrow used in logo, cards and primary CTA. */
export function ArrowUpRight({ className, title }: ArrowUpRightProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden={title ? undefined : true}
      role={title ? "img" : undefined}
      className={cn("size-5", className)}
    >
      {title ? <title>{title}</title> : null}
      <path
        d="M7 17L17 7M17 7H9M17 7V15"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
