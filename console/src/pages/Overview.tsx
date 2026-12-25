// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Overview: a greeting, the organization, and one box to search everything or ask a question across the spaces.
import { Box, Button, Typography } from '@wso2/oxygen-ui';
import { type KeyboardEvent, type ReactNode, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { session, useApi } from '../api';
import { ChevronRight, Lightning, Search } from '../icons';
import { ErrorBlock, useGo, useTitle } from '../ui';
import { KeyCap, KeyHints, withMod } from '../ui/KeyCap';
import { Loading } from '../ui/Loading';
import { NameAvatar } from '../ui/NameAvatar';
import { type Orgs, ORGS_PATH } from '../ui/OrgDialog';
import { PlanBadge } from '../ui/PlanBadge';
import { RailIcon } from '../ui/RailIcon';
import { type Entry, KIND, Marked, SearchPages, documents, entryIcon, rank, readRecent, useSearchIndex } from '../ui/searchIndex';
import { stamp } from '../ui/stamp';
import { type SearchRun, playgroundSearch } from './playground/types';

const firstName = () => {
  const c = session.claims();
  const raw = (c.name ?? c.email?.split('@')[0] ?? c.sub ?? '').trim().split(/\s+/)[0];
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'there';
};

const SECTIONS = ['Spaces', 'Skills', 'Agents', 'Pages', 'Actions'] as const;
const PER_SECTION = 4;
const PASSAGES = 5;
type Mode = 'search' | 'ask';
interface Action extends Entry { letter: string; icon: string }
interface Row { id: string; section: string; entry?: Entry; hits: number[]; ask?: boolean }
interface Answer { asked: string; run?: SearchRun; error?: string }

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
function Tile({ entry, icon }: { entry?: Entry; icon?: string }) {
  if (entry?.kind === 'space') return <NameAvatar name={entry.to.id ?? entry.title} kind="org" size={32} />;
  return <span className="cmd-tile" aria-hidden="true">{icon ? <RailIcon name={icon} size={16} /> : entry ? entryIcon(entry) : <Lightning size={16} />}</span>;
}

// What the gateway found for a question: where it was routed, the best passages, and what access rules held back
function AnswerView({ answer, spaceName, onRetry }: { answer: Answer; spaceName: (id: string) => string; onRetry: () => void }) {
  const { run, error } = answer;
  const insights = run?.insights?.available ? run.insights : undefined;
  const routing = insights?.routing ?? [];
  const held = insights?.held_back ?? 0;
  const results = (run?.results ?? []).slice(0, PASSAGES);
  return (
    <section className="cmd-answer" aria-label="Answer" aria-live="polite" aria-busy={!run && !error}>
      <p className="cmd-question"><Lightning size={14} />{answer.asked}</p>
      {!run && !error && <Loading compact />}
      {error && <ErrorBlock error={error} onRetry={onRetry} />}
      {run && (
        <>
          {routing.length > 0 && (
            <div className="cmd-route">
              <span>Routed to</span>
              <ul>
                {routing.map((r, i) => (
                  <li key={r.space} className="cmd-route-chip">
                    <NameAvatar name={r.space} kind="org" size={20} />{r.name}<span className="cmd-route-word">{i === 0 ? 'Best match' : 'Also relevant'}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {results.length > 0 ? (
            <>
              <h2 className="cmd-answer-head">Top passages</h2>
              <ol className="cmd-sources">
                {results.map((r, i) => (
                  <li key={r.chunk_id} className="cmd-source">
                    <span className="cmd-source-n" aria-hidden="true">{i + 1}</span>
                    <span className="cmd-source-text">
                      <span className="cmd-source-doc">{spaceName(r.space_id)} / {r.metadata.title ?? r.document_id}</span>
                      <span className="cmd-source-passage">{r.content}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </>
          ) : <p className="cmd-note">No passages you may read match this question. Try other words.</p>}
          {held > 0 && (
            <p className="cmd-note">
              <RailIcon name="guardrails" size={14} />
              {held} {held === 1 ? 'passage' : 'passages'} held back by access rules. You see only what you may read.
            </p>
          )}
        </>
      )}
    </section>
  );
}

export default function Overview() {
  useTitle('Overview');
  const go = useGo();
  const pages = useContext(SearchPages);
  const has = (id: string) => pages.some((p) => p.id === id);
  const { entries, status, loading } = useSearchIndex(pages);
  const org = useOrg();
  const askable = has('search');  // where the Playground's search, with its insights, is open to this person
  const self = !session.can('agents:impersonate');
  const fresh = has('spaces') && !!status.data && status.data.spaces.length === 0;
  const [mode, setMode] = useState<Mode>('search');
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [recent] = useState(readRecent);
  const input = useRef<HTMLInputElement>(null);
  const asking = useRef(0);
  const base = useId();
  const q = query.trim();

  const actions = useMemo<Action[]>(() => {
    const all: (Action & { show: boolean })[] = [
      { key: 'action-space', kind: 'action', title: 'Create a space', subtitle: 'Add documents for your agents', to: { page: 'spaces', id: 'new' }, newTab: true, letter: 'C', icon: 'spaces',
        show: has('spaces') && session.can('spaces:create') },
      { key: 'action-connect', kind: 'action', title: 'Connect an agent', subtitle: 'Give it a key and an address', to: { page: 'connect' }, newTab: true, letter: 'A', icon: 'connect', show: has('connect') },
      { key: 'action-skill', kind: 'action', title: 'New skill', subtitle: 'Publish instructions for agents', to: { page: 'skills', id: 'new' }, newTab: true, letter: 'S', icon: 'skills',
        show: has('skills') && session.can('skills:publish') },
      { key: 'action-access', kind: 'action', title: 'Give someone access', subtitle: 'Add a person to a group', to: { page: 'groups' }, newTab: true, letter: 'G', icon: 'groups',
        show: has('groups') && !!session.claims().admin },
    ];
    return all.filter((a) => a.show && (!fresh || a.key === 'action-space' || a.key === 'action-connect'));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `has` reads `pages`
  }, [pages, fresh]);
  const actionOf = (e?: Entry) => actions.find((a) => a.key === e?.key);

  const answered = mode === 'ask' && !!answer && answer.asked === q;
  const rows = useMemo<Row[]>(() => {
    if (mode === 'ask') return q && !answered ? [{ id: 'ask', section: 'Ask', hits: [], ask: true }] : [];
    if (!q) return actions.map((a) => ({ id: a.key, section: fresh ? 'Start here' : 'Do something', entry: a, hits: [] }));
    const found = rank([...entries, ...actions], q.toLowerCase(), SECTIONS, () => PER_SECTION).map((s) => ({ id: s.entry.key, section: s.section, entry: s.entry, hits: s.hits }));
    return askable ? [...found, { id: 'ask', section: 'Not what you meant?', hits: [], ask: true }] : found;
  }, [mode, q, answered, actions, entries, fresh, askable]);
  const current = Math.max(0, Math.min(active, rows.length - 1));
  const groups = [...new Set(rows.map((r) => r.section))];

  const spaceNames = useMemo(() => new Map((status.data?.spaces ?? []).map((s) => [s.space_id, s.name ?? s.space_id])), [status.data]);
  const spaceName = (id: string) => (id === '_memory' ? 'Memory' : spaceNames.get(id) ?? answer?.run?.insights?.routing?.find((r) => r.space === id)?.name ?? id);

  const ask = async (text = q) => {
    if (!text || !askable) return;
    const ticket = ++asking.current;
    setMode('ask');
    setAnswer({ asked: text });
    try {
      const run = await playgroundSearch({ query: text, top_k: PASSAGES }, self);
      if (ticket === asking.current) setAnswer({ asked: text, run });
    } catch (e) {
      if (ticket === asking.current) setAnswer({ asked: text, error: (e as Error).message });
    }
  };
  const open = (row: Row | undefined) => {
    if (!row) return;
    if (row.ask) { void ask(); return; }
    if (row.entry) go(row.entry.to.page, row.entry.to.id);
  };
  const switchTo = (next: Mode) => {
    setMode(next);
    setActive(0);
    input.current?.focus();
  };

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
      if (rows[current]) open(rows[current]);
      else if (mode === 'ask') void ask();
    } else if (e.key === 'Tab' && !e.shiftKey && askable && q) {
      e.preventDefault();  // with nothing typed, Tab moves on as usual
      switchTo(mode === 'ask' ? 'search' : 'ask');
    } else if (e.key === 'Escape' && query) {
      e.preventDefault();
      setQuery('');
      setActive(0);
    }
  };
  const submit = () => (mode === 'ask' ? void ask() : open(rows[current]));
  const idle = !q && mode === 'search';

  const recentRows = recent.map((key) => entries.find((e) => e.key === key)).filter((e): e is Entry => !!e).slice(0, 4);
  const spaces = (status.data?.spaces ?? []).slice(0, 4);

  const item = (row: Row, i: number): ReactNode => {
    const action = actionOf(row.entry);
    return (
      <div key={`${row.section}-${row.id}`} id={`${base}-${i}`} role="option" aria-selected={i === current} className="cmd-item"
        onMouseMove={() => i !== current && setActive(i)} onClick={() => open(row)}>
        <Tile entry={row.entry} icon={action?.icon} />
        <span className="cmd-text">
          {row.ask ? (
            <>
              <span className="cmd-title">Ask &quot;{q}&quot; across your spaces</span>
              <span className="cmd-sub">See the spaces it was routed to and the passages found</span>
            </>
          ) : (
            <>
              <span className="cmd-title"><Marked text={row.entry!.title} hits={row.hits} /></span>
              {row.entry!.subtitle && <span className="cmd-sub">{row.entry!.subtitle}</span>}
            </>
          )}
        </span>
        {action && idle ? <KeyCap>{action.letter}</KeyCap> : i === current && <KeyCap>{row.ask && mode === 'search' ? 'TAB' : '↵'}</KeyCap>}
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
          <Typography sx={{ color: 'text.secondary', fontSize: '1rem', mt: 0.5 }}>Search anything, or ask a question across your spaces.</Typography>
        </Box>
        <OrgCard org={org} onOpen={org && has('orgs') ? () => go('orgs', org.org_id) : undefined} />
      </Box>

      <div className="cmd">
        <div className="cmd-in">
          <span className="cmd-mark" aria-hidden="true">{mode === 'ask' ? <Lightning size={20} /> : <Search size={20} />}</span>
          <label htmlFor={`${base}-input`} className="sr-only">{askable ? 'Search or ask' : 'Search'}</label>
          <input ref={input} id={`${base}-input`} className="cmd-input" type="search" role="combobox" aria-expanded={rows.length > 0} aria-controls={`${base}-list`}
            aria-autocomplete="list" aria-activedescendant={rows[current] ? `${base}-${current}` : undefined} autoComplete="off" spellCheck={false} enterKeyHint="go"
            placeholder={mode === 'ask' ? 'Ask a question across your spaces' : 'Search spaces, skills, agents and pages'} value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }} onKeyDown={onKey} />
          {askable && (
            <div className="cmd-mode" role="group" aria-label="Mode">
              <button type="button" aria-pressed={mode === 'search'} onClick={() => switchTo('search')}><Search size={14} />Search</button>
              <button type="button" aria-pressed={mode === 'ask'} onClick={() => { if (q) void ask(); else switchTo('ask'); }}><Lightning size={14} />Ask</button>
            </div>
          )}
          <button type="button" className="cmd-go" aria-label={mode === 'ask' ? 'Ask' : 'Open'} onClick={submit}
            disabled={mode === 'ask' ? !q : !rows[current]}>
            {mode === 'ask' ? <Lightning size={16} /> : <Search size={16} />}
          </button>
        </div>
        {mode === 'search' && q && rows.every((r) => r.ask) && (
          <p className="cmd-empty" role="status">{loading ? 'Searching' : `No matches for "${q}"`}</p>
        )}
        <div className="cmd-list" id={`${base}-list`} role="listbox" aria-label="Results" hidden={rows.length === 0}>
          {groups.map((group) => (
            <div key={group} className="cmd-group" role="group" aria-labelledby={`${base}-g-${group}`}>
              <div className="cmd-group-head" id={`${base}-g-${group}`} role="presentation">{group}</div>
              {rows.map((row, i) => (row.section === group ? item(row, i) : null))}
            </div>
          ))}
        </div>
        {mode === 'ask' && !q && <p className="cmd-empty">Type a question, then press Enter.</p>}
        {answered && answer && <AnswerView answer={answer} spaceName={spaceName} onRetry={() => void ask(answer.asked)} />}
        <KeyHints className="cmd-foot" hints={[
          { keys: ['↑', '↓'], label: 'Move' }, { keys: ['↵'], label: 'Open' },
          ...(askable ? [{ keys: ['TAB'], label: 'Switch Search and Ask' }] : []),
          { keys: ['ESC'], label: 'Clear' }, { keys: [withMod('K'), '/'], label: 'Anywhere', or: true, end: true },
        ]} />
      </div>

      {fresh && session.can('spaces:create') && (
        <section className="next-step" aria-labelledby={`${base}-next`}>
          <span className="next-step-art" aria-hidden="true"><RailIcon name="spaces" size={34} /></span>
          <div className="next-step-body">
            <p className="next-step-eyebrow">Next step, 1 of 3</p>
            <h2 id={`${base}-next`}>Create your first space</h2>
            <p>A space holds the documents your agents search. Add a few files and ask your first question.</p>
            <ol className="next-step-chips">
              <li aria-current="step"><RailIcon name="spaces" size={14} />Create a space</li>
              <li><RailIcon name="connect" size={14} />Connect an agent</li>
              <li><RailIcon name="guardrails" size={14} />Set guardrails</li>
            </ol>
          </div>
          <Button variant="contained" onClick={() => go('spaces', 'new')}>Create a space</Button>
        </section>
      )}

      {!fresh && (recentRows.length > 0 || spaces.length > 0) && (
        <div className="overview-duo">
          {recentRows.length > 0 && (
            <section aria-labelledby={`${base}-recent`}>
              <h2 id={`${base}-recent`} className="overview-duo-head">Recent</h2>
              <ul className="overview-links">
                {recentRows.map((e) => (
                  <li key={e.key}>
                    <button type="button" className="cmd-item" onClick={() => go(e.to.page, e.to.id)}>
                      <Tile entry={e} />
                      <span className="cmd-text"><span className="cmd-title">{e.title}</span><span className="cmd-sub">{KIND[e.kind]}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {spaces.length > 0 && (
            <section aria-labelledby={`${base}-spaces`}>
              <h2 id={`${base}-spaces`} className="overview-duo-head">
                Spaces
              </h2>
              <ul className="overview-links">
                {spaces.map((s) => (
                  <li key={s.space_id}>
                    <button type="button" className="cmd-item" onClick={() => go('spaces', s.space_id)}>
                      <NameAvatar name={s.space_id} kind="org" size={32} />
                      <span className="cmd-text">
                        <span className="cmd-title">{s.name ?? s.space_id}</span>
                        <span className="cmd-sub">{documents(s.document_count)}{s.last_updated ? `, updated ${stamp(s.last_updated, 'local').slice(0, 16)}` : ''}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Box>
  );
}
