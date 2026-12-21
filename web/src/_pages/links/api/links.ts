import { apiFetch } from "@/shared/api";
import type {
  CreateLinkRequest,
  LinkCard,
  LinkRead,
  ListLinksResponse,
} from "../model";

export function listLinks(): Promise<ListLinksResponse> {
  return apiFetch<ListLinksResponse>("/api/links");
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
