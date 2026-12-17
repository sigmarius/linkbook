import { cn } from "@/shared/lib";

type InputProps = React.InputHTMLAttributes<HTMLInputElement> & {
  invalid?: boolean;
};

export function Input({ className, invalid = false, ...props }: InputProps) {
  return (
    <input
      className={cn(
        "h-12 w-full rounded-[var(--radius)] border bg-card px-3.5 text-sm text-foreground outline-none transition-colors placeholder:text-muted/80",
        "focus-visible:border-foreground focus-visible:ring-1 focus-visible:ring-foreground/20",
        invalid ? "border-danger" : "border-border",
        className,
      )}
      aria-invalid={invalid || undefined}
      {...props}
    />
  );
}
