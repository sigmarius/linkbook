import { apiFetch } from "@/shared/api";
import type { MCPToken, MCPTokenCreated } from "../model";

export function listMCPTokens(): Promise<{ tokens: MCPToken[] }> {
  return apiFetch<{ tokens: MCPToken[] }>("/api/mcp-tokens");
}

export function createMCPToken(): Promise<MCPTokenCreated> {
  return apiFetch<MCPTokenCreated>("/api/mcp-tokens", { method: "POST" });
}

export function revokeMCPToken(id: string): Promise<void> {
  return apiFetch<void>(`/api/mcp-tokens/${id}`, { method: "DELETE" });
}
