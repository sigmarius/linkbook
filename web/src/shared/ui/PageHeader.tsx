import { BrandMark } from "./BrandMark";

type PageHeaderProps = {
  brandHref?: string;
  brandAsLink?: boolean;
  aside?: React.ReactNode;
};

/** App chrome: brand on the left, page-specific actions or caption on the right. */
export function PageHeader({
  brandHref,
  brandAsLink = true,
  aside,
}: PageHeaderProps) {
  return (
    <header className="flex items-center justify-between gap-4 px-6 py-5 sm:px-10">
      <BrandMark asLink={brandAsLink} href={brandHref} />
      {aside ?? (
        <p className="text-sm text-text-muted">Личная библиотека ссылок</p>
      )}
    </header>
  );
}
