import { Eyebrow } from "@/shared/ui";
import { HomeAuthLinks } from "./HomeAuthLinks";
import { HomeHeader } from "./HomeHeader";
import { HomeSystemChecks } from "./HomeSystemChecks";

export function HomePage() {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <HomeHeader />

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-6 py-16">
        <Eyebrow>Read later</Eyebrow>
        <h1 className="text-5xl font-semibold tracking-tight text-text">
          Хорошие ссылки.
          <br />В одном месте.
        </h1>
        <p className="max-w-xl text-lg leading-8 text-text-muted">
          Место для ссылок на статьи: сохрани сейчас, обработай и найди позже.
        </p>
        <HomeAuthLinks />
      </main>

      <HomeSystemChecks />
    </div>
  );
}
