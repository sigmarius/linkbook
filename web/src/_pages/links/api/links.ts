import { apiFetch } from "@/shared/api";
import {
  listLinksQuery,
  pendingSummaryPollQuery,
  processingPollQuery,
  type CreateLinkRequest,
  type LinkCard,
  type LinkRead,
  type ListLinksResponse,
} from "../model";

export function listLinks(
  page: number | string = 1,
  status?: string,
  unread = false,
): Promise<ListLinksResponse> {
  return apiFetch<ListLinksResponse>(
    `/api/links?${listLinksQuery(page, status, unread)}`,
  );
}

/** Loads the owner's processing cards for polling, above the UI page of 10. */
export function pollProcessingLinks(): Promise<ListLinksResponse> {
  return apiFetch<ListLinksResponse>(`/api/links?${processingPollQuery()}`);
}

/** Loads the owner's pending summaries for polling, above the UI page of 10. */
export function pollPendingSummaryLinks(): Promise<ListLinksResponse> {
  return apiFetch<ListLinksResponse>(`/api/links?${pendingSummaryPollQuery()}`);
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

/** Puts the owner's error card back into processing and returns the updated card. */
export function retryLink(id: string): Promise<LinkCard> {
  return apiFetch<LinkCard>(`/api/links/${id}/retry`, {
    method: "POST",
  });
}

/** Queues summary generation for the owner's ready card and returns the updated card. */
export function generateLinkSummary(id: string): Promise<LinkCard> {
  return apiFetch<LinkCard>(`/api/links/${id}/summary`, {
    method: "POST",
  });
}

/** Counts one owner opening of the reading screen and returns the updated card. */
export function recordLinkView(id: string): Promise<LinkCard> {
  return apiFetch<LinkCard>(`/api/links/${id}/view`, {
    method: "POST",
  });
}

/** Sets or clears the owner's read mark and returns the updated card. */
export function setLinkRead(id: string, read: boolean): Promise<LinkCard> {
  return apiFetch<LinkCard>(`/api/links/${id}/read`, {
    method: "POST",
    body: JSON.stringify({ read }),
  });
}
