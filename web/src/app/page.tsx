export default function Home() {
  const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8080";

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-6 py-16">
      <p className="text-sm font-medium uppercase tracking-[0.2em] text-muted">
        Read later
      </p>
      <h1 className="text-5xl font-semibold tracking-tight text-foreground">
        Linkbook
      </h1>
      <p className="max-w-xl text-lg leading-8 text-muted">
        Место для ссылок на статьи: сохрани сейчас, обработай и найди позже.
      </p>
      <p className="text-sm text-muted">
        API:{" "}
        <a
          className="text-accent underline-offset-4 hover:underline"
          href={`${apiUrl}/health`}
          target="_blank"
          rel="noreferrer"
        >
          {apiUrl}/health
        </a>
      </p>
    </main>
  );
}
