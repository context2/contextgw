// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The search palette: pages, quick actions, spaces, skills and agents in one list, the recently opened first.
import { CircularProgress, Dialog, IconButton, Tooltip, useMediaQuery } from '@wso2/oxygen-ui';
import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Database, EnterKey, KeyRound, Lightning, Plus, Search, UserPlus, X } from '../icons';
import { type Status, session, useApi } from '../api';
import { IS_MAC, routeHref } from './context';
import { goToTab } from './PageTabs';
import { RailIcon } from './RailIcon';

type Kind = 'page' | 'action' | 'space' | 'skill' | 'agent';
interface Target { page: string; id?: string; tab?: string }
interface Entry { key: string; kind: Kind; title: string; subtitle?: string; to: Target; newTab: boolean }
interface Shown { entry: Entry; hits: number[]; section: string }

const KIND: Record<Kind, string> = { page: 'Page', action: 'Action', space: 'Space', skill: 'Skill', agent: 'Agent' };
const SECTIONS = ['Pages', 'Actions', 'Spaces', 'Skills', 'Agents'] as const;
const SECTION_OF: Record<Kind, string> = { page: 'Pages', action: 'Actions', space: 'Spaces', skill: 'Skills', agent: 'Agents' };
const RECENT = 'contextgw.palette.recent';
const KEEP_RECENT = 5;

const readRecent = (): Entry[] => { try { return JSON.parse(sessionStorage.getItem(RECENT) ?? '[]'); } catch { return []; } };
function remember(e: Entry) {
  try { sessionStorage.setItem(RECENT, JSON.stringify([e, ...readRecent().filter((r) => r.key !== e.key)].slice(0, KEEP_RECENT))); } catch { /* storage may be blocked */ }
}

/** How well `query` matches `text`, lower is better, with the matched character positions; null when it does not. */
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

function Marked({ text, hits }: { text: string; hits: number[] }) {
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

function iconOf(e: Entry): ReactNode {
  if (e.kind === 'page') return <RailIcon name={e.to.page} size={16} />;
  if (e.kind === 'space') return <Database size={16} />;
  if (e.kind === 'skill') return <Lightning size={16} />;
  if (e.kind === 'agent') return <RailIcon name="agents" size={16} />;
  if (e.key === 'action-invite') return <UserPlus size={16} />;
  if (e.key === 'action-key') return <KeyRound size={16} />;
  return <Plus size={16} />;
}

export function CommandPalette({ pages, go, onClose }: {
  pages: { id: string; label: string; group: string; icon: ReactNode }[]; go: (page: string, id?: string) => void; onClose: () => void;
}) {
  const phone = useMediaQuery('(max-width: 599.95px)');
  const has = (id: string) => pages.some((p) => p.id === id);
  const spaces = useApi<Status>(has('spaces') ? '/admin/status' : null);
  const skills = useApi<{ skills: { name: string; description: string }[] }>(has('skills') ? '/admin/console/skills' : null);
  const agents = useApi<{ agents: { agent: string; usage?: { requests_today?: number | null } }[] }>(has('agents') ? '/admin/console/agents' : null);
  const loading = spaces.loading || skills.loading || agents.loading;
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [recent] = useState(readRecent);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const base = useId();

  const all = useMemo<Entry[]>(() => [
    ...pages.map((p) => ({ key: `page-${p.id}`, kind: 'page' as const, title: p.label, subtitle: p.group || 'Start', to: { page: p.id }, newTab: true })),
    ...(has('spaces') && session.can('spaces:create') ? [{ key: 'action-space', kind: 'action' as const, title: 'Create space', subtitle: 'Add documents for your agents', to: { page: 'spaces', id: 'new' }, newTab: true }] : []),
    ...(has('skills') && session.can('skills:publish') ? [{ key: 'action-skill', kind: 'action' as const, title: 'New skill', subtitle: 'Publish a skill for agents', to: { page: 'skills', id: 'new' }, newTab: true }] : []),
    ...(has('connect') ? [
      { key: 'action-connect', kind: 'action' as const, title: 'Connect an agent', subtitle: 'Make a key, then connect an app', to: { page: 'connect' }, newTab: true },
      { key: 'action-key', kind: 'action' as const, title: 'Issue a key', subtitle: 'Create a key for an app', to: { page: 'connect' }, newTab: true },
    ] : []),
    ...(spaces.data?.spaces ?? []).map((s) => ({ key: `space-${s.space_id}`, kind: 'space' as const, title: s.name ?? s.space_id,
      subtitle: `${s.document_count.toLocaleString()} ${s.document_count === 1 ? 'document' : 'documents'}`, to: { page: 'spaces', id: s.space_id }, newTab: true })),
    ...(skills.data?.skills ?? []).map((s) => ({ key: `skill-${s.name}`, kind: 'skill' as const, title: s.name, subtitle: s.description, to: { page: 'skills', id: s.name }, newTab: true })),
    ...(agents.data?.agents ?? []).map((a) => ({ key: `agent-${a.agent}`, kind: 'agent' as const, title: a.agent,
      subtitle: a.usage?.requests_today ? `${a.usage.requests_today.toLocaleString()} requests today` : 'No requests today', to: { page: 'agents', id: a.agent }, newTab: true })),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `has` reads `pages`
  ], [pages, spaces.data, skills.data, agents.data]);

  const q = query.trim().toLowerCase();
  const shown = useMemo<Shown[]>(() => {
    const out: Shown[] = [];
    if (!q) {
      const known = new Set(all.map((e) => e.key));
      recent.filter((r) => known.has(r.key)).forEach((r) => out.push({ entry: all.find((e) => e.key === r.key)!, hits: [], section: 'Recent' }));
    }
    for (const section of SECTIONS) {
      const scored = all.filter((e) => SECTION_OF[e.kind] === section).flatMap((e) => {
        const title = match(e.title, q);
        const sub = title ? null : e.subtitle ? match(e.subtitle, q) : null;
        if (!title && !(sub && sub.score < 2)) return [];
        return [{ entry: e, hits: title?.hits ?? [], score: title ? title.score : sub!.score + 2, section }];
      }).sort((a, b) => a.score - b.score);
      out.push(...scored.slice(0, q ? 8 : section === 'Pages' ? 8 : 4));
    }
    return out;
  }, [all, q, recent]);
  const groups = [...new Set(shown.map((s) => s.section))];
  const current = Math.max(0, Math.min(active, shown.length - 1));
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [current, shown.length]);

  const hrefOf = (t: Target) => `${routeHref(t.page, t.id)}${t.tab ? `?tab=${encodeURIComponent(t.tab)}` : ''}`;
  const choose = (s: Shown | undefined, newTab = false) => {
    if (!s) return;
    remember(s.entry);
    onClose();
    if (newTab && s.entry.newTab) { window.open(hrefOf(s.entry.to), '_blank', 'noopener'); return; }
    const t = s.entry.to;
    if (t.tab) goToTab(go, t.page, t.tab, t.id);
    else go(t.page, t.id);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (shown.length) setActive((current + (e.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length);
    } else if ((e.key === 'Home' || e.key === 'End') && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      setActive(e.key === 'Home' ? 0 : shown.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(shown[current], e.metaKey || e.ctrlKey);
    }
  };
  const mod = IS_MAC ? '⌘' : 'Ctrl';

  return (
    <Dialog open onClose={onClose} fullWidth fullScreen={phone} aria-label="Search"
      slotProps={{
        paper: { className: 'cxp-paper', sx: phone ? { borderRadius: 0 } : { maxWidth: 640, width: 'calc(100% - 32px)', m: 0, borderRadius: '16px', height: 'min(560px, 72vh)' } },
        backdrop: { sx: { backdropFilter: 'blur(2px)', bgcolor: 'rgb(0 0 0 / 0.32)' } },
      }}>
      <div className="cxp-input">
        {loading && q ? <CircularProgress size={16} aria-label="Searching" /> : <Search size={18} aria-hidden="true" />}
        <input ref={input} autoFocus type="search" role="combobox" aria-expanded="true" aria-controls={`${base}-list`} aria-autocomplete="list"
          aria-activedescendant={shown[current] ? `${base}-${current}` : undefined} aria-label="Search pages, actions, spaces, skills and agents"
          placeholder="Search pages, spaces, skills and agents" value={query} enterKeyHint="go" autoComplete="off" spellCheck={false}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKey} />
        {query && (
          <Tooltip title="Clear" arrow>
            <IconButton size="small" aria-label="Clear search" onClick={() => { setQuery(''); setActive(0); input.current?.focus(); }}><X size={16} /></IconButton>
          </Tooltip>
        )}
        {phone && <IconButton size="small" aria-label="Close search" onClick={onClose} sx={{ ml: query ? 0 : 'auto' }}><X size={18} /></IconButton>}
      </div>
      <div className="cxp-list" id={`${base}-list`} role="listbox" aria-label="Results" ref={list}>
        {shown.length === 0 && (
          <div className="cxp-empty" role="status">
            {loading ? <p>Searching</p> : (
              <>
                <h3>No results for &quot;{query.trim()}&quot;</h3>
                <p>Try a shorter word, or the name of a page, space or agent.</p>
              </>
            )}
          </div>
        )}
        {groups.map((group) => (
          <div key={group} role="group" aria-labelledby={`${base}-g-${group}`}>
            <div className="cxp-group" id={`${base}-g-${group}`} role="presentation">{group}</div>
            {shown.map((s, i) => (s.section !== group ? null : (
              <div key={`${group}-${s.entry.key}`} id={`${base}-${i}`} role="option" className="cxp-item" aria-selected={i === current}
                onMouseMove={() => i !== current && setActive(i)}
                onClick={(e: MouseEvent) => choose(s, e.metaKey || e.ctrlKey)}>
                <span className="cxp-tile" aria-hidden="true">{iconOf(s.entry)}</span>
                <span className="cxp-text">
                  <span className="cxp-title"><Marked text={s.entry.title} hits={s.hits} /></span>
                  {s.entry.subtitle && <span className="cxp-sub">{s.entry.subtitle}</span>}
                </span>
                <span className="cxp-kind">{KIND[s.entry.kind]}</span>
                <span className="cxp-enter" aria-hidden="true"><EnterKey size={12} /></span>
              </div>
            )))}
          </div>
        ))}
      </div>
      <div className="cxp-foot" aria-hidden="true">
        <span><kbd className="kbd">↑</kbd> <kbd className="kbd">↓</kbd> move</span>
        <span><kbd className="kbd">↵</kbd> open</span>
        <span><kbd className="kbd">{mod} ↵</kbd> new tab</span>
        <span><kbd className="kbd">esc</kbd> close</span>
        <span style={{ marginLeft: 'auto' }}><kbd className="kbd">/</kbd> or <kbd className="kbd">{mod} K</kbd> to search</span>
      </div>
    </Dialog>
  );
}
