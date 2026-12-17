import Link from "next/link";
import { cn } from "@/shared/lib";
import { ArrowUpRight } from "./ArrowUpRight";

type BrandMarkProps = {
  className?: string;
  href?: string;
};

/** Square mark + wordmark "linkbook". */
export function BrandMark({ className, href = "/" }: BrandMarkProps) {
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

  if (!href) {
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
        "inline-flex items-center gap-2.5 text-foreground transition-opacity hover:opacity-80",
        className,
      )}
    >
      {content}
    </Link>
  );
}
