// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// An organization's own guardrails: its request limits under the plan, and its content chain
import { short } from '../../ui/Stat';

export const ORG_PATH = '/admin/console/guardrails/org';

export type LimitKey = 'requests_per_minute' | 'agent_requests_per_minute' | 'agent_tokens_per_day' | 'tokens_per_response' | 'searches_per_day';
export interface AgentLimit { requests_per_minute?: number | null; tokens_per_day?: number | null }
export interface Param {
  key: string; label: string; kind: 'number' | 'list' | 'choices'; default: unknown; description: string;
  low: number | null; high: number | null; choices: string[];
}
export interface ChainItem { id: string; on: boolean; params: Record<string, unknown> }
export interface CatalogItem { id: string; title: string; description: string; locked: boolean; params: Param[] }
export interface OrgGuardrails {
  enabled: boolean;
  org_id: string;
  can_edit: boolean;
  plan: string | null;
  limits: Record<LimitKey, number | null>;
  ceilings: Record<LimitKey, number | null>;
  agents: Record<string, AgentLimit>;
  agent_choices: string[];
  chain: ChainItem[];
  custom: { limits: boolean; chain: boolean };
  catalog: CatalogItem[];
  platform_checks: boolean;
  updated_at: number | null;
}

// Each limit in the order the form shows it, with a short label and hint
export const LIMITS: { key: LimitKey; label: string; hint: string; unit: string }[] = [
  { key: 'requests_per_minute', label: 'Requests per minute', hint: 'For the whole organization.', unit: 'a minute' },
  { key: 'agent_requests_per_minute', label: 'Requests per minute per agent', hint: 'For each agent on its own.', unit: 'a minute' },
  { key: 'agent_tokens_per_day', label: 'Tokens per day per agent', hint: 'Content each agent receives in a day.', unit: 'a day' },
  { key: 'tokens_per_response', label: 'Tokens per answer', hint: 'The most content in one answer.', unit: 'an answer' },
  { key: 'searches_per_day', label: 'Searches per day', hint: 'For the whole organization.', unit: 'a day' },
];

// The plan is the ceiling: a value above it is refused here and by the gateway
export const overCeiling = (value: number | null | undefined, ceiling: number | null) =>
  value != null && ceiling != null && value > ceiling ? `Your plan allows up to ${ceiling.toLocaleString()}.` : undefined;

export const ceilingText = (ceiling: number | null) => (ceiling == null ? 'Unlimited' : short(ceiling));

export const ADMIN_ONLY = 'Ask an admin to change this.';
