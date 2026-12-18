export type LinkStatus = "processing" | "ready" | "error";

export type LinkCard = {
  id: string;
  url: string;
  status: LinkStatus | string;
};

export type ListLinksResponse = {
  links: LinkCard[];
};

export type CreateLinkRequest = {
  url: string;
};
