// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The search palette: pages, quick actions, spaces, skills and agents in one list, the recently opened first.
import { Dialog } from '@cloudflare/kumo';
import { Loading } from './Loading';
import { ActionIcon, Tooltip, useMediaQuery } from './kit';
import { type KeyboardEvent, type MouseEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { KeyRound, Plus, Search, UserPlus, X } from '../icons';
import { session } from '../api';
import { routeHref } from './context';
import { KeyCap, KeyHints, withMod } from './KeyCap';
import { goToTab } from './PageTabs';
import { NameAvatar } from './NameAvatar';
import { type Entry, KIND, Marked, type SearchPage, type Shown, type Target, entryIcon, isPerson, rank, readRecent, useSearchIndex } from './searchIndex';

const SECTIONS = ['Pages', 'Actions', 'Spaces', 'Skills', 'Agents'] as const;

function iconOf(e: Entry): ReactNode {
  if (e.kind !== 'action') return entryIcon(e);
  if (e.key === 'action-invite') return <UserPlus size={16} />;
  if (e.key === 'action-key') return <KeyRound size={16} />;
  return <Plus size={16} />;
}

export function CommandPalette({ pages, go, onClose }: {
  pages: SearchPage[]; go: (page: string, id?: string) => void; onClose: () => void;
}) {
  const phone = useMediaQuery('(max-width: 599.95px)');
  const has = (id: string) => pages.some((p) => p.id === id);
  const { entries, loading } = useSearchIndex(pages);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [recent] = useState(readRecent);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const base = useId();

  const all = useMemo<Entry[]>(() => [
    ...entries,
    ...(has('spaces') && session.can('spaces:create') ? [{ key: 'action-space', kind: 'action' as const, title: 'Create space', subtitle: 'Add documents for your agents', to: { page: 'spaces', id: 'new' }, newTab: true }] : []),
    ...(has('skills') && session.can('skills:publish') ? [{ key: 'action-skill', kind: 'action' as const, title: 'New skill', subtitle: 'Publish a skill for agents', to: { page: 'skills', id: 'new' }, newTab: true }] : []),
    ...(has('connect') ? [
      { key: 'action-connect', kind: 'action' as const, title: 'Connect an agent', subtitle: 'Make a key, then connect an app', to: { page: 'connect' }, newTab: true },
      { key: 'action-key', kind: 'action' as const, title: 'Issue a key', subtitle: 'Create a key for an app', to: { page: 'connect' }, newTab: true },
    ] : []),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `has` reads `pages`
  ], [pages, entries]);

  const q = query.trim().toLowerCase();
  const shown = useMemo<Shown[]>(() => {
    const out: Shown[] = [];
    if (!q) recent.forEach((key) => { const entry = all.find((e) => e.key === key); if (entry) out.push({ entry, hits: [], section: 'Recent' }); });
    return [...out, ...rank(all, q, SECTIONS, (section) => (q || section === 'Pages' ? 8 : 4))];
  }, [all, q, recent]);
  const groups = [...new Set(shown.map((s) => s.section))];
  const current = Math.max(0, Math.min(active, shown.length - 1));
  useEffect(() => { list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }); }, [current, shown.length]);

  const hrefOf = (t: Target) => routeHref(t.page, t.id, t.tab);
  const choose = (s: Shown | undefined, newTab = false) => {
    if (!s) return;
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

  return (
    <Dialog.Root open onOpenChange={(o: boolean) => { if (!o) onClose(); }}>
    <Dialog size="lg" className="cxp-paper" aria-label="Search" style={phone ? { width: '100vw', height: '100dvh', maxWidth: 'none', borderRadius: 0 } : { width: 'min(640px, calc(100% - 32px))', maxWidth: 640, height: 'min(560px, 72vh)' }}>
      <div className="cxp-input">
        <Search size={18} aria-hidden="true" />
        <input ref={input} autoFocus type="search" role="combobox" aria-expanded="true" aria-controls={`${base}-list`} aria-autocomplete="list"
          aria-activedescendant={shown[current] ? `${base}-${current}` : undefined} aria-label="Search pages, actions, spaces, skills and agents"
          placeholder="Search pages, spaces, skills and agents" value={query} enterKeyHint="go" autoComplete="off" spellCheck={false}
          onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKey} />
        {query && (
          <Tooltip label="Clear">
            <ActionIcon size="xs" aria-label="Clear search" onClick={() => { setQuery(''); setActive(0); input.current?.focus(); }}><X size={16} /></ActionIcon>
          </Tooltip>
        )}
        {phone && <ActionIcon size="xs" aria-label="Close search" onClick={onClose} className="ml-auto"><X size={18} /></ActionIcon>}
      </div>
      <div className="cxp-list" id={`${base}-list`} role="listbox" aria-label="Results" ref={list}>
        {shown.length === 0 && (
          <div className="cxp-empty" role="status">
            {loading ? <Loading compact /> : (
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
                {isPerson(s.entry) ? <NameAvatar name={s.entry.title} size={32} /> : <span className="cxp-tile" aria-hidden="true">{iconOf(s.entry)}</span>}
                <span className="cxp-text">
                  <span className="cxp-title"><Marked text={s.entry.title} hits={s.hits} /></span>
                  {s.entry.subtitle && <span className="cxp-sub">{s.entry.subtitle}</span>}
                </span>
                <span className="cxp-kind">{KIND[s.entry.kind]}</span>
                <KeyCap className="cxp-enter">↵</KeyCap>
              </div>
            )))}
          </div>
        ))}
      </div>
      <KeyHints className="cxp-foot" hints={[
        { keys: ['↑', '↓'], label: 'Move' }, { keys: ['↵'], label: 'Open' }, { keys: [withMod('↵')], label: 'New tab' },
        { keys: ['ESC'], label: 'Close' }, { keys: [withMod('K'), '/'], label: 'Anywhere', or: true, end: true },
      ]} />
    </Dialog>
    </Dialog.Root>
  );
}
