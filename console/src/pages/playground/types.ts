// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type Result, api } from '../../api';

export interface Persona { agent: string; user: string }
export interface PlaygroundDefaults {
  playground_system: string | null; playground_temperature: number | null; playground_max_tokens: number | null;
  playground_knowledge: boolean; playground_memory: boolean; playground_top_k: number;
}
export interface PlaygroundInfo {
  agents: { agent: string; groups: string[] }[];
  defaults: PlaygroundDefaults;
  llm: { configured: boolean; model: string; models: string[]; error: string | null };
}
interface Ran { agent: string; user: string | null; groups: string[]; scopes: string[]; admin: boolean; self: boolean }
export interface Insights {
  available: boolean; title: string; message?: string; held_back?: number;
  routing?: { space: string; name: string; fit: string; reason: string; searched: boolean }[];
  decisions?: { policy: string; confidence: 'High' | 'Medium' | 'Low'; summary: string }[];
}
export interface SearchRun { results: Result[]; as: Ran; ms: number; insights?: Insights }
interface Usage { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
export interface AskReply {
  answer: string; model: string; flags: string[]; sources: Result[]; prompt: { role: string; content: unknown }[];
  usage: Usage; as: Ran; ms: number; retrieval_ms: number;
}
export interface Turn { role: 'user' | 'assistant'; content: string; reply?: AskReply }
export const ranAs = (r: Ran) => (r.self ? 'you' : r.agent) + (r.user ? ` for ${r.user}` : '');

export interface SearchBody { query: string; mode?: string; top_k: number; spaces?: string[] }
/** A playground search: a person who may not act as an agent searches as themselves; an admin runs as the persona. */
export const playgroundSearch = (body: SearchBody, self: boolean, persona: Persona = { agent: '', user: '' }) => (self
  ? api<SearchRun>('/search', 'POST', body)
  : api<SearchRun>('/admin/console/playground/search', 'POST', { ...body, agent: persona.agent || null, user: persona.user || null }));
