// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type Result, api } from '../../api';

export interface Persona { agent: string; user: string }
export interface PlaygroundInfo { agents: { agent: string; groups: string[] }[] }
interface Ran { agent: string; user: string | null; groups: string[]; scopes: string[]; admin: boolean; self: boolean }
export interface Insights {
  available: boolean; title: string; message?: string; held_back?: number;
  routing?: { space: string; name: string; fit: string; reason: string; searched: boolean }[];
  decisions?: { policy: string; confidence: 'High' | 'Medium' | 'Low'; summary: string }[];
}
export interface SearchRun { results: Result[]; as: Ran; ms: number; insights?: Insights }
export const ranAs = (r: Ran) => (r.self ? 'you' : r.agent) + (r.user ? ` for ${r.user}` : '');

export interface SearchBody { query: string; top_k: number; spaces?: string[] }
/** A playground search: a person who may not act as an agent searches as themselves; an admin runs as the persona. */
export const playgroundSearch = (body: SearchBody, self: boolean, persona: Persona = { agent: '', user: '' }) => (self
  ? api<SearchRun>('/search', 'POST', body)
  : api<SearchRun>('/admin/console/playground/search', 'POST', { ...body, agent: persona.agent || null, user: persona.user || null }));
