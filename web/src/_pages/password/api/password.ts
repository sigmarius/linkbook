import { apiFetch } from "@/shared/api";
import type { PasswordChangeRequest } from "../model";

export function changePassword(payload: PasswordChangeRequest): Promise<void> {
  return apiFetch<void>("/api/users/password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
