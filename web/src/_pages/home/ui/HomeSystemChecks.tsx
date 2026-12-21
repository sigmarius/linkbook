import { ArrowUpRight } from "@/shared/ui";

const DEFAULT_API_URL = "http://localhost:8080";

type SystemCheckLink = {
  href: string;
  title: string;
  description: string;
};

export function HomeSystemChecks() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? DEFAULT_API_URL;
  const checks: SystemCheckLink[] = [
    {
      href: `${apiUrl}/health`,
      title: "Проверка API",
      description: `${apiUrl}/health`,
    },
    {
      href: `${apiUrl}/docs/`,
      title: "Документация",
      description: `${apiUrl}/docs/`,
    },
  ];

  return (
    <section
      aria-labelledby="system-checks-heading"
      className="border-t border-border px-6 py-6 sm:px-10"
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
        <h2
          id="system-checks-heading"
          className="text-xs font-medium tracking-[0.18em] text-muted uppercase"
        >
          Системные проверки
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2">
          {checks.map((check) => (
            <li key={check.href}>
              <a
                href={check.href}
                target="_blank"
                rel="noreferrer"
                className="group flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-[var(--radius)] border border-border bg-card px-4 py-3 transition-colors hover:border-foreground/30 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
              >
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="text-sm font-medium text-foreground">
                    {check.title}
                  </span>
                  <span className="break-all text-xs leading-5 text-muted">
                    {check.description}
                  </span>
                </span>
                <ArrowUpRight className="size-4 shrink-0 text-muted transition-colors group-hover:text-foreground" />
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
