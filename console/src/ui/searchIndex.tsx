// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// What the palette and the Overview search: pages, spaces, skills and agents, their ranking, what was opened lately.
import { type ReactNode, createContext, useMemo } from 'react';
import { type Status, session, useApi } from '../api';
import { Database, Lightning } from '../icons';
import { looksLikeEmail } from './principals';
import { RailIcon } from './RailIcon';

export type Kind = 'page' | 'action' | 'space' | 'skill' | 'agent';
export interface Target { page: string; id?: string; tab?: string }
export interface Entry { key: string; kind: Kind; title: string; subtitle?: string; to: Target; newTab: boolean }
export interface Shown { entry: Entry; hits: number[]; section: string }
export interface SearchPage { id: string; label: string; group: string; icon: ReactNode }

export const KIND: Record<Kind, string> = { page: 'Page', action: 'Action', space: 'Space', skill: 'Skill', agent: 'Agent' };
const SECTION_OF: Record<Kind, string> = { page: 'Pages', action: 'Actions', space: 'Spaces', skill: 'Skills', agent: 'Agents' };

// The pages this person may open, with the sidebar group of each; the console sets it once
export const SearchPages = createContext<SearchPage[]>([]);

/** How well a lower-case `query` matches `text`, lower is better, with the matched positions; null when it does not. */
function match(text: string, query: string): { score: number; hits: number[] } | null {
  if (!query) return { score: 3, hits: [] };
  const lower = text.toLowerCase();
  const at = lower.indexOf(query);
  if (at >= 0) return { score: at === 0 ? 0 : lower[at - 1] === ' ' || lower[at - 1] === '-' ? 0.5 : 1, hits: [...query].map((_, i) => at + i) };
  const hits: number[] = [];
  let from = 0;
  for (const ch of query) {
    if (ch === ' ') continue;
    const i = lower.indexOf(ch, from);
    if (i < 0) return null;
    hits.push(i);
    from = i + 1;
  }
  return { score: 2, hits };
}

/** The entries of each section that match a lower-case `query`, best first, at most `most(section)` of each. */
export function rank(all: Entry[], query: string, sections: readonly string[], most: (section: string) => number): Shown[] {
  const out: Shown[] = [];
  for (const section of sections) {
    const scored = all.filter((e) => SECTION_OF[e.kind] === section).flatMap((e) => {
      const title = match(e.title, query);
      const sub = title ? null : e.subtitle ? match(e.subtitle, query) : null;
      if (!title && !(sub && sub.score < 2)) return [];
      return [{ entry: e, hits: title?.hits ?? [], score: title ? title.score : sub!.score + 2, section }];
    }).sort((a, b) => a.score - b.score);
    out.push(...scored.slice(0, most(section)).map(({ entry, hits }) => ({ entry, hits, section })));
  }
  return out;
}

/** The pages, spaces, skills and agents this person may open, as entries; the gateway's lists load alongside. */
export function useSearchIndex(pages: SearchPage[]) {
  const has = (id: string) => pages.some((p) => p.id === id);
  const status = useApi<Status>(has('spaces') ? '/admin/status' : null);
  const skills = useApi<{ skills: { name: string; description: string }[] }>(has('skills') ? '/admin/console/skills' : null);
  const agents = useApi<{ agents: { agent: string; usage?: { requests_today?: number | null } }[] }>(has('agents') ? '/admin/console/agents' : null);
  const entries = useMemo<Entry[]>(() => [
    ...pages.map((p) => ({ key: `page-${p.id}`, kind: 'page' as const, title: p.label, subtitle: p.group || 'Start', to: { page: p.id }, newTab: true })),
    ...(status.data?.spaces ?? []).map((s) => ({ key: `space-${s.space_id}`, kind: 'space' as const, title: s.name ?? s.space_id,
      subtitle: documents(s.document_count), to: { page: 'spaces', id: s.space_id }, newTab: true })),
    ...(skills.data?.skills ?? []).map((s) => ({ key: `skill-${s.name}`, kind: 'skill' as const, title: s.name, subtitle: s.description, to: { page: 'skills', id: s.name }, newTab: true })),
    ...(agents.data?.agents ?? []).map((a) => ({ key: `agent-${a.agent}`, kind: 'agent' as const, title: a.agent,
      subtitle: a.usage?.requests_today ? `${a.usage.requests_today.toLocaleString()} requests today` : 'No requests today', to: { page: 'agents', id: a.agent }, newTab: true })),
  ], [pages, status.data, skills.data, agents.data]);
  return { entries, status, loading: status.loading || skills.loading || agents.loading };
}

const documents = (n: number) => `${n.toLocaleString()} ${n === 1 ? 'document' : 'documents'}`;

/** The icon of a page, space, skill or agent entry; an action's icon is its caller's choice. */
export function entryIcon(e: Entry): ReactNode {
  if (e.kind === 'space') return <Database size={16} />;
  if (e.kind === 'skill') return <Lightning size={16} />;
  if (e.kind === 'agent') return <RailIcon name="agents" size={16} />;
  return <RailIcon name={e.to.page} size={16} />;
}

// An agent entry named by an email is a signed-in person's own sessions: it shows with their avatar, not an icon
export const isPerson = (e: Entry) => e.kind === 'agent' && looksLikeEmail(e.title);

export function Marked({ text, hits }: { text: string; hits: number[] }) {
  if (!hits.length) return <>{text}</>;
  const on = new Set(hits);
  const parts: ReactNode[] = [];
  let run = '';
  let bold = false;
  [...text].forEach((ch, i) => {
    if (on.has(i) !== bold) { if (run) parts.push(bold ? <b key={i}>{run}</b> : run); run = ''; bold = on.has(i); }
    run += ch;
  });
  if (run) parts.push(bold ? <b key="end">{run}</b> : run);
  return <>{parts}</>;
}

// What this person opened lately in this organization, newest first, as entry keys; kept in the browser
const RECENT = 'contextgw.recent';
const KEEP_RECENT = 5;
const OBJECT: Record<string, Kind> = { spaces: 'space', skills: 'skill', agents: 'agent' };
const recentKey = () => `${RECENT}.${session.claims().org ?? 'own'}`;

export function readRecent(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(recentKey()) ?? '[]');
    return Array.isArray(kept) ? kept.filter((k): k is string => typeof k === 'string') : [];
  } catch { return []; }
}

/** Notes a page, space, skill or agent as opened; the Overview, forms and other addresses are left out. */
export function rememberRoute(page: string, id?: string) {
  const key = !id ? (page === 'overview' ? null : `page-${page}`) : id !== 'new' && OBJECT[page] ? `${OBJECT[page]}-${id}` : null;
  if (!key) return;
  try { localStorage.setItem(recentKey(), JSON.stringify([key, ...readRecent().filter((k) => k !== key)].slice(0, KEEP_RECENT))); } catch { /* storage may be blocked */ }
}
