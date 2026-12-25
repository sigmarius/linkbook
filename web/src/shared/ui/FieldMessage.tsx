import { cn } from "@/shared/lib";

type FieldMessageProps = React.HTMLAttributes<HTMLParagraphElement> & {
  tone?: "error" | "muted" | "status";
};

/** Hint, field error, or short status under a control. */
export function FieldMessage({
  tone = "muted",
  className,
  ...props
}: FieldMessageProps) {
  return (
    <p
      className={cn(
        "text-sm",
        tone === "error" && "text-danger",
        tone === "muted" && "text-text-muted",
        tone === "status" && "text-text",
        className,
      )}
      {...props}
    />
  );
}
