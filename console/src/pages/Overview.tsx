// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Overview: a greeting, the organization, one box to search everything, and quick links.
import { Loading } from '../ui/Loading';
import { Box, Typography } from '../ui/kit';
import { type KeyboardEvent, type MouseEvent, type ReactNode, useContext, useEffect, useId, useMemo, useState } from 'react';
import { session, useApi } from '../api';
import { ChevronRight, Search } from '../icons';
import { useGo, useTitle } from '../ui';
import { routeHref } from '../ui/context';
import { KeyCap, KeyHints, withMod } from '../ui/KeyCap';
import { NameAvatar } from '../ui/NameAvatar';
import { type Orgs, ORGS_PATH } from '../ui/OrgDialog';
import { PlanBadge } from '../ui/PlanBadge';
import { RailIcon } from '../ui/RailIcon';
import { type Entry, Marked, SearchPages, entryIcon, isPerson, rank, useSearchIndex } from '../ui/searchIndex';

const firstName = () => {
  const c = session.claims();
  const raw = (c.name ?? c.email?.split('@')[0] ?? c.sub ?? '').trim().split(/\s+/)[0];
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'there';
};

const SECTIONS = ['Spaces', 'Skills', 'Agents', 'Pages', 'Actions'] as const;
const PER_SECTION = 4;
interface Action extends Entry { letter: string; icon: string }
interface QuickLink { key: string; title: string; line: string; icon: string; page: string; id?: string; show: boolean }
interface Row { id: string; section: string; entry: Entry; hits: number[] }

// The organization this person works in: their membership, or for an admin with none the one the gateway names
function useOrg() {
  const held = session.memberships();
  const member = held.find((m) => m.org_id === session.claims().org) ?? held[0];
  const listed = useApi<Orgs>(!member && session.can('tokens:manage') ? ORGS_PATH : null).data;
  const named = listed && (listed.orgs.find((o) => o.org_id === listed.current) ?? listed.orgs[0]);
  if (member) return { org_id: member.org_id, name: member.name, plan: member.plan };
  return named ? { org_id: named.org_id, name: named.name, plan: named.plan?.name } : undefined;
}

function OrgCard({ org, onOpen }: { org?: ReturnType<typeof useOrg>; onOpen?: () => void }) {
  if (!org) return null;
  const inner = (
    <>
      <NameAvatar name={org.org_id} kind="org" size={32} />
      <span className="org-card-text">
        <span className="org-card-label">Organization</span>
        <span className="org-card-name">{org.name}</span>
      </span>
      {org.plan && <PlanBadge name={org.plan} />}
      {onOpen && <ChevronRight size={14} className="org-card-chevron" />}
    </>
  );
  return onOpen ? <button type="button" className="org-card" onClick={onOpen}>{inner}</button> : <div className="org-card">{inner}</div>;
}

// The tile in front of a row: a space's generated avatar, otherwise the icon of what it opens
function Tile({ entry, icon }: { entry: Entry; icon?: string }) {
  if (entry.kind === 'space') return <NameAvatar name={entry.to.id ?? entry.title} kind="org" size={32} />;
  if (isPerson(entry)) return <NameAvatar name={entry.title} size={32} />;
  return <span className="cmd-tile" aria-hidden="true">{icon ? <RailIcon name={icon} size={16} /> : entryIcon(entry)}</span>;
}

export default function Overview() {
  useTitle('Overview');
  const go = useGo();
  const pages = useContext(SearchPages);
  const has = (id: string) => pages.some((p) => p.id === id);
  const { entries, status, loading } = useSearchIndex(pages);
  const org = useOrg();
  const fresh = has('spaces') && !!status.data && status.data.spaces.length === 0;
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const base = useId();
  const q = query.trim();

  // What this person may start, shared by the quick actions in the box and the quick links under it
  const may = useMemo(() => ({
    space: has('spaces') && session.can('spaces:create'), connect: has('connect'), skill: has('skills') && session.can('skills:publish'),
    access: has('groups') && !!session.claims().admin,
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `has` reads `pages`
  }), [pages]);
  const actions = useMemo<Action[]>(() => {
    const all: (Action & { show: boolean })[] = [
      { key: 'action-space', kind: 'action', title: 'Create a space', subtitle: 'Add documents for your agents', to: { page: 'spaces', id: 'new' }, newTab: true, letter: 'C', icon: 'spaces',
        show: may.space },
      { key: 'action-connect', kind: 'action', title: 'Connect an agent', subtitle: 'Give it a key and an address', to: { page: 'connect' }, newTab: true, letter: 'A', icon: 'connect', show: may.connect },
      { key: 'action-skill', kind: 'action', title: 'New skill', subtitle: 'Publish instructions for agents', to: { page: 'skills', id: 'new' }, newTab: true, letter: 'S', icon: 'skills',
        show: may.skill },
      { key: 'action-access', kind: 'action', title: 'Give someone access', subtitle: 'Add a person to a group', to: { page: 'groups' }, newTab: true, letter: 'G', icon: 'groups',
        show: may.access },
    ];
    return all.filter((a) => a.show && (!fresh || a.key === 'action-space' || a.key === 'action-connect'));
  }, [may, fresh]);
  const links = useMemo(() => ([
    { key: 'space', title: 'Create a space', line: 'Add documents for your agents', icon: 'spaces', page: 'spaces', id: 'new', show: may.space },
    { key: 'connect', title: 'Connect an agent', line: 'Get a key and an address', icon: 'connect', page: 'connect', show: may.connect },
    { key: 'skill', title: 'New skill', line: 'Publish instructions for agents', icon: 'skills', page: 'skills', id: 'new', show: may.skill },
    { key: 'access', title: 'Give someone access', line: 'Add a person to a group', icon: 'groups', page: 'groups', show: may.access },
    { key: 'playground', title: 'Open the playground', line: 'Try a search across spaces', icon: 'search', page: 'search', show: has('search') },
    { key: 'audit', title: 'View audit log', line: 'See who read what', icon: 'audit', page: 'audit', show: has('audit') },
  ] satisfies QuickLink[]).filter((l) => l.show),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `has` reads `pages`
  [may, pages]);
  const follow = (e: MouseEvent, link: QuickLink) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;  // a new tab or window, as the browser does
    e.preventDefault();
    go(link.page, link.id);
  };
  const actionOf = (e?: Entry) => actions.find((a) => a.key === e?.key);

  const rows = useMemo<Row[]>(() => {
    if (!q) return actions.map((a) => ({ id: a.key, section: fresh ? 'Start here' : 'Do something', entry: a, hits: [] }));
    return rank([...entries, ...actions], q.toLowerCase(), SECTIONS, () => PER_SECTION).map((s) => ({ id: s.entry.key, section: s.section, entry: s.entry, hits: s.hits }));
  }, [q, actions, entries, fresh]);
  const current = Math.max(0, Math.min(active, rows.length - 1));
  const groups = [...new Set(rows.map((r) => r.section))];
  const open = (row: Row | undefined) => { if (row) go(row.entry.to.page, row.entry.to.id); };

  // An action's letter opens it from anywhere on the page, unless the person is typing
  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if (typing || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('[role="dialog"]')) return;
      const action = actions.find((a) => a.letter === e.key.toUpperCase());
      if (action) { e.preventDefault(); go(action.to.page, action.to.id); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [actions, go]);

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (rows.length) setActive((current + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      open(rows[current]);
    } else if (e.key === 'Escape' && query) {
      e.preventDefault();
      setQuery('');
      setActive(0);
    }
  };
  const idle = !q;

  const item = (row: Row, i: number): ReactNode => {
    const action = actionOf(row.entry);
    return (
      <div key={`${row.section}-${row.id}`} id={`${base}-${i}`} role="option" aria-selected={i === current} className="cmd-item"
        onMouseMove={() => i !== current && setActive(i)} onClick={() => open(row)}>
        <Tile entry={row.entry} icon={action?.icon} />
        <span className="cmd-text">
          <span className="cmd-title"><Marked text={row.entry.title} hits={row.hits} /></span>
          {row.entry.subtitle && <span className="cmd-sub">{row.entry.subtitle}</span>}
        </span>
        {action && idle ? <KeyCap>{action.letter}</KeyCap> : i === current && <KeyCap>↵</KeyCap>}
      </div>
    );
  };

  return (
    <Box className="page ox-page">
      <Box component="header" className="overview-head">
        <Box sx={{ flex: 1, minWidth: 240 }}>
          <Typography variant="h1" sx={{ fontSize: '2rem', fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.25 }}>
            Hello, <Box component="span" sx={{ background: 'var(--name-gradient)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>{firstName()}</Box>
          </Typography>
          <Typography sx={{ color: 'text.secondary', fontSize: '1rem', mt: 0.5 }}>Search spaces, skills, agents and pages, or start something new.</Typography>
        </Box>
        <OrgCard org={org} onOpen={org && has('orgs') ? () => go('orgs', org.org_id) : undefined} />
      </Box>

      <div className="cmd">
        <div className="cmd-in">
          <span className="cmd-mark" aria-hidden="true"><Search size={20} /></span>
          <label htmlFor={`${base}-input`} className="sr-only">Search</label>
          <input id={`${base}-input`} className="cmd-input" type="search" role="combobox" aria-expanded={rows.length > 0} aria-controls={`${base}-list`}
            aria-autocomplete="list" aria-activedescendant={rows[current] ? `${base}-${current}` : undefined} autoComplete="off" spellCheck={false} enterKeyHint="go"
            placeholder="Search spaces, skills, agents and pages" value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKey} />
          <button type="button" className="cmd-go" aria-label="Open" onClick={() => open(rows[current])} disabled={!rows[current]}>
            <Search size={16} />
          </button>
        </div>
        {q && rows.length === 0 && (loading ? <Loading compact /> : (
          <p className="cmd-empty" role="status">{`No matches for "${q}"`}</p>
        ))}
        <div className="cmd-list" id={`${base}-list`} role="listbox" aria-label="Results" hidden={rows.length === 0}>
          {groups.map((group) => (
            <div key={group} className="cmd-group" role="group" aria-labelledby={`${base}-g-${group}`}>
              <div className="cmd-group-head" id={`${base}-g-${group}`} role="presentation">{group}</div>
              {rows.map((row, i) => (row.section === group ? item(row, i) : null))}
            </div>
          ))}
        </div>
        <KeyHints className="cmd-foot" hints={[
          { keys: ['↑', '↓'], label: 'Move' }, { keys: ['↵'], label: 'Open' },
          { keys: ['ESC'], label: 'Clear' }, { keys: [withMod('K'), '/'], label: 'Anywhere', or: true, end: true },
        ]} />
      </div>

      {links.length > 0 && (
        <section className="quick" aria-labelledby={`${base}-quick`}>
          <h2 id={`${base}-quick`} className="quick-head">Quick Links</h2>
          <ul className="quick-grid" data-count={links.length}>
            {links.map((l) => (
              <li key={l.key}>
                <a className="quick-link" href={routeHref(l.page, l.id)} onClick={(e) => follow(e, l)}>
                  <span className="cmd-tile" aria-hidden="true"><RailIcon name={l.icon} size={16} /></span>
                  <span className="cmd-text"><span className="cmd-title">{l.title}</span><span className="cmd-sub">{l.line}</span></span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Box>
  );
}
