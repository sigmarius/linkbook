import type { Metadata } from "next";
import { ArrowUpRight, Eyebrow, PageHeader } from "@/shared/ui";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = {
  title: "Вход - Linkbook",
  description: "Войди в Linkbook по email и паролю",
};

type LoginPageProps = {
  reason?: string;
};

export function LoginPage({ reason }: LoginPageProps) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <PageHeader />

      <main className="mx-auto grid w-full max-w-6xl flex-1 gap-10 px-6 py-8 lg:grid-cols-2 lg:gap-16 lg:px-10 lg:py-12">
        <section className="flex flex-col justify-center gap-8 border-line lg:border-r lg:pr-12">
          <div className="flex flex-col gap-4">
            <Eyebrow>С возвращением</Eyebrow>
            <p className="max-w-md text-4xl font-semibold tracking-tight text-text sm:text-5xl">
              Хорошие ссылки.
              <br />В одном месте.
            </p>
            <p className="max-w-md text-base leading-7 text-text-muted">
              Войдите, чтобы продолжить собирать статьи, идеи и находки в своей
              коллекции Linkbook.
            </p>
          </div>

          <article className="overflow-hidden rounded-[var(--radius-lg)] bg-accent-soft text-text">
            <div className="flex items-start justify-between gap-4 p-5">
              <div className="flex flex-col gap-4">
                <p className="text-xs font-medium tracking-[0.16em] text-text-muted uppercase">
                  02 / Вернуться к чтению
                </p>
                <p className="max-w-xs text-2xl font-semibold tracking-tight">
                  Ваша библиотека ждет. Откройте ее в один шаг.
                </p>
              </div>
              <ArrowUpRight className="mt-1 size-5 shrink-0 text-text-muted" />
            </div>
            <div className="flex items-center justify-between bg-surface px-5 py-3 text-text">
              <span className="text-xs font-medium tracking-[0.14em] uppercase">
                Ваша библиотека
              </span>
              <span
                aria-hidden
                className="text-lg leading-none font-medium text-text-muted"
              >
                →
              </span>
            </div>
          </article>

          <p className="text-sm text-text-muted">
            Собирайте сегодня. Возвращайтесь, когда удобно.
          </p>
        </section>

        <section className="flex flex-col justify-center">
          <div className="mx-auto w-full max-w-md">
            <LoginForm reason={reason} />
          </div>
        </section>
      </main>

      <footer className="flex items-center gap-3 px-6 py-5 sm:px-10">
        <span className="inline-flex size-7 items-center justify-center rounded-full border border-line bg-surface text-xs font-semibold">
          L
        </span>
        <p className="text-sm text-text-muted">
          Linkbook / Своя коллекция. Свой ритм.
        </p>
      </footer>
    </div>
  );
}
