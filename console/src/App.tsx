// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Bot, Brain, Database, Gauge, House, Network, Plug, ScrollText,
  Plus, Search, Settings as Cog, Sheet, ShieldCheck, SlidersHorizontal, Store, KeyRound } from './icons';
import { type ComponentType, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { session } from './api';
import Access from './pages/Access';
import Agents from './pages/Agents';
import Audit from './pages/Audit';
import Connect from './pages/Connect';
import GraphPage from './pages/Graph';
import Guardrails from './pages/Guardrails';
import ModelsPage from './pages/Models';
import Marketplace from './pages/Marketplace';
import Overview from './pages/Overview';
import Quality from './pages/Quality';
import RuntimePage from './pages/Runtime';
import SearchPage from './pages/Search';
import Settings from './pages/Settings';
import SignIn from './pages/SignIn';
import Spaces from './pages/Spaces';
import TablesPage from './pages/Tables';
import { BASE, IS_MAC, Navigation, SectionContext, routeHref } from './ui/context';
import { CommandPalette } from './ui/CommandPalette';
import { AccountMenu, Brand, DocsLink, MenuButton, Sidebar, ThemeToggle } from './ui/Shell';

const PAGES: {
  id: string; label: string; icon: typeof House; page: ComponentType<{ id?: string }>; group: string; keep?: boolean;
}[] = [
  { id: 'overview', label: 'Overview', icon: House, page: Overview, group: 'home' },
  { id: 'spaces', label: 'Spaces', icon: Database, page: Spaces, group: 'knowledge' },
  { id: 'tables', label: 'Tables', icon: Sheet, page: TablesPage, group: 'knowledge' },
  { id: 'graph', label: 'Graph', icon: Network, page: GraphPage, group: 'knowledge' },
  { id: 'connect', label: 'Connect', icon: Plug, page: Connect, group: 'agents' },
  { id: 'agents', label: 'Agents', icon: Bot, page: Agents, group: 'agents' },
  { id: 'search', label: 'Playground', icon: Search, page: SearchPage, group: 'agents' },
  { id: 'guardrails', label: 'Guardrails', icon: ShieldCheck, page: Guardrails, group: 'security' },
  { id: 'access', label: 'Access', icon: KeyRound, page: Access, group: 'security' },
  { id: 'audit', label: 'Audit log', icon: ScrollText, page: Audit, group: 'observe' },
  { id: 'quality', label: 'Quality', icon: Gauge, page: Quality, group: 'observe' },
  { id: 'marketplace', label: 'Marketplace', icon: Store, page: Marketplace, group: 'admin', keep: true },
  { id: 'models', label: 'Models', icon: Brain, page: ModelsPage, group: 'admin' },
  { id: 'runtime', label: 'Runtime', icon: SlidersHorizontal, page: RuntimePage, group: 'admin' },
  { id: 'settings', label: 'Settings', icon: Cog, page: Settings, group: 'admin' },
];
const GROUPS = [{ id: 'home', label: '' }, { id: 'knowledge', label: 'Knowledge' }, { id: 'agents', label: 'Agents' },
  { id: 'security', label: 'Security' }, { id: 'observe', label: 'Observability' }, { id: 'admin', label: 'System' }];

export default function App() {
  const [signedIn, setSignedIn] = useState(session.active());
  useEffect(() => {
    const out = () => setSignedIn(false);
    window.addEventListener('cx:signout', out);
    return () => window.removeEventListener('cx:signout', out);
  }, []);
  return signedIn ? <Console /> : <SignIn onSignedIn={() => setSignedIn(true)} />;
}

type Route = { page: string; id?: string };
const routeKey = (r: Route) => `${r.page}/${r.id ?? ''}`;

function readRoute(): Route {
  const legacy = window.location.hash.replace(/^#\/?/, '');  // old #/page links keep working
  const path = legacy || window.location.pathname.slice(BASE.length).replace(/^\/+|\/+$/g, '');
  const cut = path.indexOf('/');
  const [page, id] = cut < 0 ? [path, ''] : [path.slice(0, cut), path.slice(cut + 1)];
  if (page === 'modules') return { page: 'marketplace', id: 'modules' };
  const known = PAGES.some((p) => p.id === page);
  return { page: known ? page : 'overview', id: known && id ? decodeURIComponent(id) : undefined };
}

function useMediaQuery(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const list = window.matchMedia(query);
    const change = () => setMatch(list.matches);
    list.addEventListener('change', change);
    return () => list.removeEventListener('change', change);
  }, [query]);
  return match;
}

function Console() {
  const small = useMediaQuery('(max-width:900px)');
  const [collapsedByUser, setCollapsed] = useState<boolean | null>(null);
  const collapsed = collapsedByUser ?? small;
  const [route, setRoute] = useState<Route>(readRoute);
  const byLink = useRef(false);
  useEffect(() => {
    const sync = () => setRoute(readRoute());
    if (window.location.hash.startsWith('#/')) window.history.replaceState(null, '', routeHref(readRoute().page, readRoute().id));
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const go = useCallback((page: string, id?: string) => {
    const href = routeHref(page, id);
    byLink.current = true;
    if (window.location.pathname !== href) window.history.pushState(null, '', href);
    setRoute({ page, id });
  }, []);

  const anchor = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  const shown = useRef(route);
  useEffect(() => {
    const save = (e: Event) => {
      const box = anchor.current;
      if (box && e.target === box) positions.current.set(routeKey(shown.current), box.scrollTop);
    };
    document.addEventListener('scroll', save, { capture: true, passive: true });
    return () => document.removeEventListener('scroll', save, { capture: true });
  }, []);
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = route;
    if (routeKey(before) === routeKey(route)) return;
    const back = !byLink.current || (before.page === route.page && !!before.id && !route.id);
    byLink.current = false;
    const target = back ? positions.current.get(routeKey(route)) ?? 0 : 0;
    let frame = 0;
    let settled = 0;
    let id = 0;
    const place = () => {
      const box = anchor.current;
      if (!box) return;
      if (Math.abs(box.scrollTop - target) > 1) {
        box.scrollTop = target;
        settled = 0;
      } else {
        settled += 1;
      }
      if (settled < 5 && frame++ < 60) id = requestAnimationFrame(place);
    };
    place();
    const stop = () => cancelAnimationFrame(id);
    window.addEventListener('wheel', stop, { once: true, passive: true });
    window.addEventListener('touchmove', stop, { once: true, passive: true });
    window.addEventListener('keydown', stop, { once: true });
    return () => {
      stop();
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchmove', stop);
      window.removeEventListener('keydown', stop);
    };
  }, [route]);

  const [searching, setSearching] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearching((open) => !open);
      } else if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setSearching(true);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const entry = PAGES.find((p) => p.id === route.page)!;
  const Current = entry.page;
  const nav = PAGES.map(({ id, label, group, icon: Icon }) => ({ id, label, group, icon: <Icon size={18} /> }));
  const overlay = small && !collapsed;
  return (
    <Navigation.Provider value={go}>
      <div className="shell">
        <header className="topbar">
          {small && collapsed && <MenuButton onClick={() => setCollapsed(false)} />}
          <Brand />
          <button type="button" className="search-trigger" aria-label="Search pages and spaces" aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K /"
            onClick={() => setSearching(true)}>
            <Search size={16} />
            <span>Search pages and spaces</span>
            <kbd className="kbd">{IS_MAC ? '\u2318K' : 'Ctrl K'}</kbd>
          </button>
          <button type="button" className="cta" onClick={() => go('connect')}><Plus size={16} /><span>Connect agent</span></button>
          <DocsLink />
          <ThemeToggle />
          <AccountMenu compact={small} />
        </header>
        <div className="body">
          <Sidebar groups={GROUPS} pages={nav} active={route.page} collapsed={collapsed} overlay={overlay}
            onGo={(page) => { go(page); if (small) setCollapsed(true); }} onToggle={() => setCollapsed(!collapsed)} />
          {overlay && <div className="nav-scrim" role="presentation" onClick={() => setCollapsed(true)} />}
          <main ref={anchor} className="main">
            <SectionContext.Provider value={entry.label}>
              <Current key={entry.keep ? route.page : routeKey(route)} id={route.id} />
            </SectionContext.Provider>
          </main>
        </div>
        {searching && (
          <CommandPalette go={go} onClose={() => setSearching(false)}
            pages={nav.map((p) => ({ ...p, group: GROUPS.find((g) => g.id === p.group)?.label ?? '' }))} />
        )}
      </div>
    </Navigation.Provider>
  );
}
