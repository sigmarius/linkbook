export type LinkStatus = "processing" | "ready" | "error";

export type LinkCard = {
  id: string;
  url: string;
  status: LinkStatus | string;
  title?: string;
  domain?: string;
  created_at: string;
  view_count: number;
  reading_minutes?: number;
  read?: boolean;
};

export type ListLinksResponse = {
  links: LinkCard[];
  page: number;
  page_size: number;
  total: number;
};

export type CreateLinkRequest = {
  url: string;
};

export type LinkRead = {
  id: string;
  url: string;
  status: LinkStatus | string;
  title?: string;
  domain?: string;
  content_html?: string;
  created_at: string;
  view_count: number;
  reading_minutes?: number;
  read?: boolean;
};
