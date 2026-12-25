export type MCPToken = {
  id: string;
  prefix: string;
  created_at: string;
  expires_at: string;
  last_used_at?: string;
};

export type MCPTokenCreated = MCPToken & {
  token: string;
};
