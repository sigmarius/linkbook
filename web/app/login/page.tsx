import { Suspense } from "react";
import { PageHeader } from "@/shared/ui";
import { LoginPage, metadata } from "@/_pages/login";

export { metadata };

type LoginRouteProps = {
  searchParams: Promise<{ reason?: string | string[] }>;
};

export default function Page({ searchParams }: LoginRouteProps) {
  return (
    <Suspense fallback={<LoginFallback />}>
      <Login searchParams={searchParams} />
    </Suspense>
  );
}

async function Login({ searchParams }: LoginRouteProps) {
  const params = await searchParams;
  const reason = Array.isArray(params.reason)
    ? params.reason[0]
    : params.reason;
  return <LoginPage reason={reason} />;
}

function LoginFallback() {
  return (
    <div className="flex min-h-full flex-1 flex-col" aria-busy="true">
      <PageHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 py-16">
        <p className="text-sm text-text-muted">Загружаю вход...</p>
      </main>
    </div>
  );
}
