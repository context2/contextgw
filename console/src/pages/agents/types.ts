// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0

export interface Memory {
  memory_id: string; content: string; importance: number; last_updated: string | null;
  last_accessed?: string | null; hits?: number; origin?: 'remember' | 'auto' | 'digest'; pinned?: boolean; source_turn?: string | null;
}
export interface Agent {
  agent: string;
  usage: { requests_today: number | null; tokens_per_day: number | null; tokens_remaining?: number; resets_at?: number };
  owners: { user: string | null; memories: Memory[] }[];
  source: 'idp' | null;
  token_limit: number | null;
  rate_limit?: number | null;
  idle?: boolean;
  permissions?: string[] | null;
}
export interface Agents { agents: Agent[]; memory_scope: 'agent' | 'user'; memory_ttl_days: number; identity_provider?: string | null; tokens_per_day: number; rate_per_minute: number }
export interface Access {
  agent: string; groups: string[]; scopes: string[]; admin: boolean; permissions: string[] | null; tokens: number; editable: boolean;
  spaces: { space_id: string; name: string; write: boolean; via: 'admin' | 'agent' | 'everyone' | 'group'; granted: boolean }[];
  other_spaces: { space_id: string; name: string }[];
}
export interface Granted { token: string | null; id?: string; expires_in?: number; revoked: string[]; updated: number }
export type Pin = { memory_id: string; pinned: boolean };
export type Forget = { memory_id?: string; agent?: string; user?: string | null };

export const memories = (a: Agent) => a.owners.reduce((n, o) => n + o.memories.length, 0);
export const usedOf = (a: Agent) => {
  const quota = a.usage.tokens_per_day;
  return quota ? quota - (a.usage.tokens_remaining ?? quota) : 0;
};
