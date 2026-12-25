import { cn } from "@/shared/lib";
import { focusRingClass } from "./focus";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
};

/** Shared look for Button and ButtonLink so actions stay visually the same. */
export function buttonClassName(
  variant: ButtonVariant = "primary",
  className?: string,
) {
  return cn(
    "inline-flex h-12 items-center justify-center gap-3 rounded-[var(--radius-lg)] px-5 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60",
    "duration-[var(--duration-fast)]",
    focusRingClass,
    variant === "primary" && "bg-accent text-on-accent hover:bg-accent-hover",
    variant === "secondary" &&
      "bg-accent-soft text-text hover:bg-accent-soft/80",
    variant === "ghost" && "text-text underline-offset-4 hover:underline",
    variant === "danger" && "text-danger underline-offset-4 hover:underline",
    className,
  );
}

export function Button({
  className,
  variant = "primary",
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClassName(variant, className)}
      {...props}
    />
  );
}
