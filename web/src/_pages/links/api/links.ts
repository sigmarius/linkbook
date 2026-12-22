import { apiFetch } from "@/shared/api";
import type {
  CreateLinkRequest,
  LinkCard,
  LinkRead,
  ListLinksResponse,
} from "../model";

export function listLinks(
  page: number | string = 1,
): Promise<ListLinksResponse> {
  const query = new URLSearchParams({ page: String(page) });
  return apiFetch<ListLinksResponse>(`/api/links?${query.toString()}`);
}

export function createLink(payload: CreateLinkRequest): Promise<LinkCard> {
  return apiFetch<LinkCard>("/api/links", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function getLink(id: string): Promise<LinkRead> {
  return apiFetch<LinkRead>(`/api/links/${id}`);
}

export function deleteLink(id: string): Promise<void> {
  return apiFetch<void>(`/api/links/${id}`, {
    method: "DELETE",
  });
}
