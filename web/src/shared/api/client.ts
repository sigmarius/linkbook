import { getAccessToken } from "@/shared/auth";
import { ApiError, type ErrorBody } from "./types";

async function parseErrorBody(response: Response): Promise<ApiError> {
  try {
    const body = (await response.json()) as ErrorBody;
    if (body?.error?.code && body?.error?.message) {
      return new ApiError(response.status, body.error.code, body.error.message);
    }
  } catch {
    // Non-JSON or unexpected shape - fall through to generic error.
  }

  return new ApiError(
    response.status,
    "internal_error",
    "Не удалось выполнить запрос",
  );
}

/**
 * Same-origin fetch against `/api/...` (proxied to Go API via Next rewrite).
 * Attaches Bearer token from session when present.
 */
export async function apiFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const token = getAccessToken();
  const response = await fetch(path, {
    ...init,
    headers: {
      Accept: "application/json",
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...init?.headers,
    },
  });

  if (!response.ok) {
    throw await parseErrorBody(response);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}
