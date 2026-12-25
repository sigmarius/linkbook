import { forwardRef } from "react";
import { cn } from "@/shared/lib";

type FormAlertProps = React.HTMLAttributes<HTMLDivElement>;

/** Form-level error summary. Pages focus it after a failed submit. */
export const FormAlert = forwardRef<HTMLDivElement, FormAlertProps>(
  function FormAlert({ className, ...props }, ref) {
    return (
      <div
        ref={ref}
        role="alert"
        tabIndex={-1}
        className={cn(
          "rounded-[var(--radius-md)] border border-danger/40 bg-danger/5 px-4 py-3 outline-none",
          className,
        )}
        {...props}
      />
    );
  },
);
