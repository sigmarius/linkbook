import { cn } from "@/shared/lib";

type InputProps = React.InputHTMLAttributes<HTMLInputElement> & {
  invalid?: boolean;
};

export function Input({ className, invalid = false, ...props }: InputProps) {
  return (
    <input
      className={cn(
        "h-12 w-full rounded-[var(--radius-md)] border bg-surface px-3.5 text-sm text-text outline-none transition-colors placeholder:text-text-muted",
        "focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus/20",
        invalid ? "border-danger" : "border-line",
        className,
      )}
      aria-invalid={invalid || undefined}
      {...props}
    />
  );
}
