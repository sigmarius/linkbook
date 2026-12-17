import { apiFetch } from "@/shared/api";
import type { LoginRequest, LoginResponse } from "../model";

export function loginUser(payload: LoginRequest): Promise<LoginResponse> {
  return apiFetch<LoginResponse>("/api/users/login", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}
