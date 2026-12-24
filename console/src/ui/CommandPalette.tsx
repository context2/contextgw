// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type KeyboardEvent, type ReactNode, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Database, Lightning, Plus, Search } from '../icons';
import { type Status, session, useApi } from '../api';
import { IS_MAC } from './context';

interface PaletteEntry { id: string; group: string; label: string; hint?: string; icon: ReactNode; run: () => void }

const rank = (label: string, query: string) => {
  const text = label.toLowerCase();
  if (!query) return 3;
  if (text.startsWith(query)) return 0;
  if (text.includes(query)) return 1;
  let at = 0;
  for (const ch of query) {
    at = text.indexOf(ch, at) + 1;
    if (!at) return -1;
  }
  return 2;
};

export function CommandPalette({ pages, go, onClose }: {
  pages: { id: string; label: string; group: string; icon: ReactNode }[]; go: (page: string, id?: string) => void; onClose: () => void;
}) {
  const spaces = useApi<Status>('/admin/status');
  const hasSkills = pages.some((p) => p.id === 'skills');
  const skills = useApi<{ skills: { name: string; description: string }[] }>(hasSkills ? '/admin/console/skills' : null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const base = useId();

  const entries = useMemo(() => {
    const all: PaletteEntry[] = [
      ...pages.map((p) => ({ id: `page-${p.id}`, group: 'Pages', label: p.label, hint: p.group, icon: p.icon, run: () => go(p.id) })),
      { id: 'create-space', group: 'Actions', label: 'Create space', icon: <Plus size={16} />, run: () => go('spaces', 'new') },
      ...(spaces.data?.spaces ?? []).map((s) => ({
        id: `space-${s.space_id}`, group: 'Spaces', label: s.name ?? s.space_id, hint: s.space_id, icon: <Database size={16} />,
        run: () => go('spaces', s.space_id),
      })),
      ...(hasSkills && session.can('skills:publish') ? [{ id: 'create-skill', group: 'Actions', label: 'Create skill', icon: <Plus size={16} />, run: () => go('skills', 'new') }] : []),
      ...(skills.data?.skills ?? []).map((s) => ({
        id: `skill-${s.name}`, group: 'Skills', label: s.name, hint: s.description, icon: <Lightning size={16} />, run: () => go('skills', s.name),
      })),
    ];
    const q = query.trim().toLowerCase();
    return all
      .map((e) => ({ e, r: Math.min(...[e.label, e.hint ?? e.label].map((t) => rank(t, q)).filter((r) => r >= 0), 9) }))
      .filter(({ r }) => r < 9)
      .sort((a, b) => a.r - b.r)
      .map(({ e }) => e);
  }, [pages, spaces.data, skills.data, hasSkills, query, go]);
  const groups = [...new Set(entries.map((e) => e.group))];
  const ordered = groups.flatMap((g) => entries.filter((e) => e.group === g));
  const current = Math.min(active, ordered.length - 1);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    return () => before?.focus();
  }, []);
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [current]);

  const choose = (entry?: PaletteEntry) => {
    if (!entry) return;
    onClose();
    entry.run();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((current + (e.key === 'ArrowDown' ? 1 : -1) + ordered.length) % Math.max(ordered.length, 1));
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      setActive(e.key === 'Home' ? 0 : ordered.length - 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      choose(ordered[current]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'Tab') {
      e.preventDefault();
    }
  };

  return (
    <div className="palette-scrim" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette" onKeyDown={onKey}>
        <div className="palette-input">
          <Search size={16} />
          <input autoFocus role="combobox" aria-expanded="true" aria-controls={`${base}-list`} aria-autocomplete="list"
            aria-activedescendant={ordered[current] ? `${base}-${ordered[current].id}` : undefined}
            aria-label="Search pages, spaces and skills" placeholder="Jump to a page, space or skill" value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }} />
        </div>
        <div className="palette-list" id={`${base}-list`} role="listbox" aria-label="Results" ref={list}>
          {ordered.length === 0 && (
            <div className="palette-group" role="presentation">
              {spaces.loading ? 'Searching...' : 'No pages, spaces or skills match'}
            </div>
          )}
          {groups.map((group) => (
            <div key={group} role="group" aria-label={group}>
              <div className="palette-group" aria-hidden="true">{group}</div>
              {entries.filter((e) => e.group === group).map((e) => (
                <div key={e.id} id={`${base}-${e.id}`} role="option" className="palette-item"
                  aria-selected={ordered[current]?.id === e.id}
                  onMouseMove={() => setActive(ordered.indexOf(e))} onClick={() => choose(e)}>
                  {e.icon}{e.label}{e.hint && <small>{e.hint}</small>}
                </div>
              ))}
            </div>
          ))}
        </div>
        <div className="palette-foot" aria-hidden="true">
          <span><kbd className="kbd">↑</kbd> <kbd className="kbd">↓</kbd> move</span>
          <span><kbd className="kbd">↵</kbd> open</span>
          <span><kbd className="kbd">esc</kbd> close</span>
          <span style={{ marginLeft: 'auto' }}><kbd className="kbd">/</kbd> or <kbd className="kbd">{IS_MAC ? '⌘' : 'Ctrl'} K</kbd> to search</span>
        </div>
      </div>
    </div>
  );
}
