// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import type { IconType } from 'react-icons';
import {
  PiBrainLight,
  PiGaugeLight,
  PiGearSixLight,
  PiGraphLight,
  PiKeyLight,
  PiMagnifyingGlassLight,
  PiPlugsConnectedLight,
  PiRobotLight,
  PiScrollLight,
  PiShieldCheckLight,
  PiSlidersHorizontalLight,
  PiSquaresFourLight,
  PiStackLight,
  PiStorefrontLight,
  PiTableLight,
  PiTreeStructureLight,
} from 'react-icons/pi';
import { Plus, Search } from './icons';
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
import Traces from './pages/Traces';
import { BASE, IS_MAC, Navigation, SectionContext, routeHref } from './ui/context';
import { CommandPalette } from './ui/CommandPalette';
import { AccountMenu, Brand, DocsLink, MobileMenu, Sidebar, ThemeToggle } from './ui/Shell';

const PAGES: {
  id: string; label: string; icon: IconType; page: ComponentType<{ id?: string }>; group: string; keep?: boolean;
}[] = [
  { id: 'overview', label: 'Overview', icon: PiSquaresFourLight, page: Overview, group: 'home' },
  { id: 'spaces', label: 'Spaces', icon: PiStackLight, page: Spaces, group: 'knowledge' },
  { id: 'tables', label: 'Tables', icon: PiTableLight, page: TablesPage, group: 'knowledge' },
  { id: 'graph', label: 'Graph', icon: PiGraphLight, page: GraphPage, group: 'knowledge' },
  { id: 'connect', label: 'Connect', icon: PiPlugsConnectedLight, page: Connect, group: 'agents' },
  { id: 'agents', label: 'Agents', icon: PiRobotLight, page: Agents, group: 'agents' },
  { id: 'search', label: 'Playground', icon: PiMagnifyingGlassLight, page: SearchPage, group: 'agents' },
  { id: 'guardrails', label: 'Guardrails', icon: PiShieldCheckLight, page: Guardrails, group: 'security' },
  { id: 'access', label: 'Access', icon: PiKeyLight, page: Access, group: 'security' },
  { id: 'audit', label: 'Audit log', icon: PiScrollLight, page: Audit, group: 'observe' },
  { id: 'traces', label: 'Traces', icon: PiTreeStructureLight, page: Traces, group: 'observe' },
  { id: 'quality', label: 'Quality', icon: PiGaugeLight, page: Quality, group: 'observe' },
  { id: 'marketplace', label: 'Marketplace', icon: PiStorefrontLight, page: Marketplace, group: 'admin', keep: true },
  { id: 'models', label: 'Models', icon: PiBrainLight, page: ModelsPage, group: 'admin' },
  { id: 'runtime', label: 'Runtime', icon: PiSlidersHorizontalLight, page: RuntimePage, group: 'admin' },
  { id: 'settings', label: 'Settings', icon: PiGearSixLight, page: Settings, group: 'admin' },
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
  return (
    <Navigation.Provider value={go}>
      <div className="shell">
        <header className="topbar">
          {small && <MobileMenu groups={GROUPS} pages={nav} active={route.page} onGo={go} />}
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
          {!small && <Sidebar groups={GROUPS} pages={nav} active={route.page} onGo={go} />}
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
