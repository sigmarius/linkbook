import { Suspense } from "react";
import { BrandMark } from "@/shared/ui";
import { LinksPage } from "@/_pages/links";

type LinksRouteProps = {
  searchParams: Promise<{
    page?: string | string[];
    status?: string | string[];
    unread?: string | string[];
  }>;
};

export default function Page({ searchParams }: LinksRouteProps) {
  return (
    <Suspense fallback={<LinksFallback />}>
      <Links searchParams={searchParams} />
    </Suspense>
  );
}

async function Links({ searchParams }: LinksRouteProps) {
  const params = await searchParams;
  const rawPage = params.page;
  const rawStatus = params.status;
  const rawUnread = params.unread;
  const pageParam = Array.isArray(rawPage) ? rawPage[0] : rawPage;
  const statusParam = Array.isArray(rawStatus) ? rawStatus[0] : rawStatus;
  const unreadParam = Array.isArray(rawUnread) ? rawUnread[0] : rawUnread;
  return (
    <LinksPage
      pageParam={pageParam}
      statusParam={statusParam}
      unreadParam={unreadParam}
    />
  );
}

function LinksFallback() {
  return (
    <div className="flex min-h-full flex-1 flex-col" aria-busy="true">
      <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
        <BrandMark />
        <p className="text-sm text-muted">Личная библиотека ссылок</p>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-6 py-16">
        <p className="text-sm text-muted">Загружаю список...</p>
      </main>
    </div>
  );
}
