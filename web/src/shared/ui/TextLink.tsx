import Link from "next/link";
import { cn } from "@/shared/lib";
import { focusRingClass } from "./focus";

type TextLinkProps = {
  href: string;
  children: React.ReactNode;
  className?: string;
  tone?: "default" | "muted";
  external?: boolean;
};

/** Inline text action. Internal routes use Next Link, external URLs stay anchors. */
export function TextLink({
  href,
  children,
  className,
  tone = "default",
  external = false,
}: TextLinkProps) {
  const classes = cn(
    "text-sm underline-offset-4 hover:underline",
    tone === "muted"
      ? "text-text-muted hover:text-text"
      : "font-medium text-text",
    focusRingClass,
    className,
  );

  if (external) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={classes}
      >
        {children}
      </a>
    );
  }

  return (
    <Link href={href} className={classes}>
      {children}
    </Link>
  );
}
