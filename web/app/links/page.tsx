import { LinksPage } from "@/_pages/links";

type LinksRouteProps = {
  searchParams: Promise<{
    page?: string | string[];
    status?: string | string[];
  }>;
};

export default async function Page({ searchParams }: LinksRouteProps) {
  const params = await searchParams;
  const rawPage = params.page;
  const rawStatus = params.status;
  const pageParam = Array.isArray(rawPage) ? rawPage[0] : rawPage;
  const statusParam = Array.isArray(rawStatus) ? rawStatus[0] : rawStatus;
  return <LinksPage pageParam={pageParam} statusParam={statusParam} />;
}
