import Link from "next/link";
import { cn } from "@/shared/lib";
import { ArrowUpRight } from "./ArrowUpRight";
import { focusRingClass } from "./focus";

type BrandMarkProps = {
  className?: string;
  /** When false, render a non-link mark (e.g. on the home page). Default true. */
  asLink?: boolean;
  /** Link target when asLink is true. Default "/". */
  href?: string;
};

/** Square mark + wordmark "linkbook". */
export function BrandMark({
  className,
  asLink = true,
  href = "/",
}: BrandMarkProps) {
  const content = (
    <>
      <span className="inline-flex size-7 items-center justify-center rounded-[var(--radius-sm)] bg-accent text-on-accent">
        <ArrowUpRight className="size-3.5" />
      </span>
      <span className="text-lg font-semibold tracking-tight lowercase">
        linkbook
      </span>
    </>
  );

  if (!asLink) {
    return (
      <span
        className={cn("inline-flex items-center gap-2.5 text-text", className)}
      >
        {content}
      </span>
    );
  }

  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-2.5 text-text transition-opacity hover:opacity-80",
        focusRingClass,
        className,
      )}
    >
      {content}
    </Link>
  );
}
