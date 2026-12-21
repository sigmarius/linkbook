import { BrandMark } from "@/shared/ui";
import { HomeAuthLinks } from "./HomeAuthLinks";
import { HomeSystemChecks } from "./HomeSystemChecks";

export function HomePage() {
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
          <br />В одном месте.
        </h1>
        <p className="max-w-xl text-lg leading-8 text-muted">
          Место для ссылок на статьи: сохрани сейчас, обработай и найди позже.
        </p>
        <HomeAuthLinks />
      </main>

      <HomeSystemChecks />
    </div>
  );
}
