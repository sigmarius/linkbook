import { LinksPage } from "@/_pages/links";

type LinksRouteProps = {
  searchParams: Promise<{ page?: string | string[] }>;
};

export default async function Page({ searchParams }: LinksRouteProps) {
  const params = await searchParams;
  const raw = params.page;
  const pageParam = Array.isArray(raw) ? raw[0] : raw;
  return <LinksPage pageParam={pageParam} />;
}
