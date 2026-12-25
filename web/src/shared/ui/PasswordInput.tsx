"use client";

import { cn } from "@/shared/lib";
import { focusRingClass } from "./focus";
import { Input } from "./Input";

type PasswordInputProps = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "type"
> & {
  invalid?: boolean;
  visible: boolean;
  onVisibleChange: (visible: boolean) => void;
};

/** Password field with a show/hide control that does not steal blur from the input. */
export function PasswordInput({
  className,
  invalid = false,
  visible,
  onVisibleChange,
  id,
  ...props
}: PasswordInputProps) {
  return (
    <div className="relative">
      <Input
        id={id}
        type={visible ? "text" : "password"}
        invalid={invalid}
        className={cn("pr-28", className)}
        {...props}
      />
      <button
        type="button"
        className={cn(
          "absolute top-1/2 right-2 inline-flex min-h-11 -translate-y-1/2 items-center rounded-[var(--radius-md)] px-2.5 text-sm text-text-muted transition-colors hover:text-text",
          focusRingClass,
        )}
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={() => onVisibleChange(!visible)}
        aria-pressed={visible}
        aria-controls={id}
      >
        {visible ? "Скрыть" : "Показать"}
      </button>
    </div>
  );
}
