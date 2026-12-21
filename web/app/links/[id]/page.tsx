import { LinkReadPage } from "@/_pages/links";

export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <LinkReadPage id={id} />;
}
