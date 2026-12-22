import { LoginPage, metadata } from "@/_pages/login";

export { metadata };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ reason?: string | string[] }>;
}) {
  const params = await searchParams;
  const reason = Array.isArray(params.reason)
    ? params.reason[0]
    : params.reason;
  return <LoginPage reason={reason} />;
}
