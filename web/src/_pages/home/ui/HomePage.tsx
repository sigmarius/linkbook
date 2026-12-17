import Link from "next/link";
import { ArrowUpRight, BrandMark } from "@/shared/ui";

export function HomePage() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
        <BrandMark asLink={false} />
        <p className="text-sm text-muted">Личная библиотека ссылок</p>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-6 py-16">
        <p className="text-xs font-medium tracking-[0.18em] text-muted uppercase">
          Read later
        </p>
        <h1 className="text-5xl font-semibold tracking-tight text-foreground">
          Хорошие ссылки.
          <br />
          В одном месте.
        </h1>
        <p className="max-w-xl text-lg leading-8 text-muted">
          Место для ссылок на статьи: сохрани сейчас, обработай и найди позже.
        </p>
        <div className="flex flex-wrap items-center gap-4">
          <Link
            href="/register"
            className="inline-flex h-12 items-center justify-between gap-4 rounded-[var(--radius)] bg-foreground px-5 text-sm font-medium text-background transition-colors hover:bg-foreground/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground"
          >
            Регистрация
            <ArrowUpRight className="size-4" />
          </Link>
          <p className="text-sm text-muted">
            API:{" "}
            <a
              className="underline-offset-4 hover:underline"
              href={`${apiUrl}/health`}
              target="_blank"
              rel="noreferrer"
            >
              {apiUrl}/health
            </a>
          </p>
        </div>
      </main>
    </div>
  );
}
