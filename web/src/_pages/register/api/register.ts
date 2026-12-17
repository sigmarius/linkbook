import { apiFetch } from "@/shared/api";
import type { RegisterRequest, RegisterResponse } from "../model";

export function registerUser(
  payload: RegisterRequest,
): Promise<RegisterResponse> {
  return apiFetch<RegisterResponse>("/api/users/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
