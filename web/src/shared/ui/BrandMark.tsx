import Link from "next/link";
import { cn } from "@/shared/lib";
import { ArrowUpRight } from "./ArrowUpRight";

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
      <span className="inline-flex size-7 items-center justify-center bg-foreground text-background">
        <ArrowUpRight className="size-3.5" />
      </span>
      <span className="text-lg font-semibold tracking-tight lowercase">
        linkbook
      </span>
    </>
  );

  if (!asLink) {
    return (
      <span className={cn("inline-flex items-center gap-2.5", className)}>
        {content}
      </span>
    );
  }

  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-2.5 text-foreground transition-opacity hover:opacity-80 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground",
        className,
      )}
    >
      {content}
    </Link>
  );
}
