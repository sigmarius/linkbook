import { cn } from "@/shared/lib";

type EyebrowProps = React.HTMLAttributes<HTMLElement> & {
  as?: "p" | "h2";
};

/** Small uppercase label above a heading. */
export function Eyebrow({ as: Comp = "p", className, ...props }: EyebrowProps) {
  return (
    <Comp
      className={cn(
        "text-xs font-medium tracking-[0.18em] text-text-muted uppercase",
        className,
      )}
      {...props}
    />
  );
}
