import { Suspense } from "react";
import { PageHeader } from "@/shared/ui";
import { LinkReadPage } from "@/_pages/links";

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<LinkReadFallback />}>
      <LinkRead params={params} />
    </Suspense>
  );
}

async function LinkRead({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <LinkReadPage id={id} />;
}

function LinkReadFallback() {
  return (
    <div className="flex min-h-full flex-1 flex-col" aria-busy="true">
      <PageHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 py-16">
        <p className="text-sm text-text-muted">Загружаю статью...</p>
      </main>
    </div>
  );
}
