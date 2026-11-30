// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, ConfigProvider, Switch, Tooltip } from '@arco-design/web-react';
import enUS from '@arco-design/web-react/es/locale/en-US';
import {
  Bot, Brain, Database, Gauge, House, Moon, Network, PanelLeftOpen, Plug, ScrollText,
  Search, Settings as Cog, Sheet, ShieldCheck, SlidersHorizontal, Store, Sun,
} from './icons';
import { type ComponentType, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { session } from './api';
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
import { Navigation } from './ui';
import { SectionContext } from './ui/context';
import { CommandPalette } from './ui/CommandPalette';
import { AccountMenu, DocsLink, HealthPill, Sidebar } from './ui/Shell';

const PAGES: {
  id: string; label: string; icon: typeof House; page: ComponentType<{ id?: string }>; group: string; keep?: boolean;
}[] = [
  { id: 'overview', label: 'Overview', icon: House, page: Overview, group: 'home' },
  { id: 'connect', label: 'Connect', icon: Plug, page: Connect, group: 'home' },
  { id: 'search', label: 'Try Search', icon: Search, page: SearchPage, group: 'home' },
  { id: 'spaces', label: 'Spaces', icon: Database, page: Spaces, group: 'knowledge' },
  { id: 'tables', label: 'Tables', icon: Sheet, page: TablesPage, group: 'knowledge' },
  { id: 'graph', label: 'Graph', icon: Network, page: GraphPage, group: 'knowledge' },
  { id: 'quality', label: 'Quality', icon: Gauge, page: Quality, group: 'knowledge' },
  { id: 'guardrails', label: 'Guardrails', icon: ShieldCheck, page: Guardrails, group: 'governance' },
  { id: 'agents', label: 'Agents', icon: Bot, page: Agents, group: 'governance' },
  { id: 'audit', label: 'Audit Log', icon: ScrollText, page: Audit, group: 'governance' },
  { id: 'marketplace', label: 'Marketplace', icon: Store, page: Marketplace, group: 'integrations', keep: true },
  { id: 'models', label: 'Models', icon: Brain, page: ModelsPage, group: 'admin' },
  { id: 'runtime', label: 'Runtime', icon: SlidersHorizontal, page: RuntimePage, group: 'admin' },
  { id: 'settings', label: 'Settings', icon: Cog, page: Settings, group: 'admin' },
];
const GROUPS = [{ id: 'home', label: '' }, { id: 'knowledge', label: 'Knowledge' }, { id: 'governance', label: 'Governance' },
  { id: 'integrations', label: 'Integrations' }, { id: 'admin', label: 'Administration' }];

export default function App() {
  const [signedIn, setSignedIn] = useState(!!session.token());
  useEffect(() => {
    const out = () => setSignedIn(false);
    window.addEventListener('cx:signout', out);
    return () => window.removeEventListener('cx:signout', out);
  }, []);
  useColorScheme();
  return (
    <ConfigProvider locale={enUS}>
      {signedIn ? <Console /> : <SignIn onSignedIn={() => setSignedIn(true)} />}
    </ConfigProvider>
  );
}

type Route = { page: string; id?: string };
const routeKey = (r: Route) => `${r.page}/${r.id ?? ''}`;

function readRoute(): Route {
  const path = window.location.hash.replace(/^#\/?/, '');
  const cut = path.indexOf('/');
  const [page, id] = cut < 0 ? [path, ''] : [path.slice(0, cut), path.slice(cut + 1)];
  if (page === 'modules') return { page: 'marketplace', id: 'modules' };
  const known = PAGES.some((p) => p.id === page);
  return { page: known ? page : 'overview', id: known && id ? decodeURIComponent(id) : undefined };
}

type Scheme = 'light' | 'dark';
const SCHEME_KEY = 'cx-color-scheme';
const listeners = new Set<(s: Scheme) => void>();

function storedScheme(): Scheme {
  try {
    const saved = localStorage.getItem(SCHEME_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* storage unavailable */ }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function useColorScheme(): [Scheme, (s: Scheme) => void] {
  const [scheme, setScheme] = useState<Scheme>(storedScheme);
  useEffect(() => {
    listeners.add(setScheme);
    return () => { listeners.delete(setScheme); };
  }, []);
  useEffect(() => {
    if (scheme === 'dark') document.body.setAttribute('arco-theme', 'dark');
    else document.body.removeAttribute('arco-theme');
  }, [scheme]);
  const set = (s: Scheme) => {
    try { localStorage.setItem(SCHEME_KEY, s); } catch { /* storage unavailable */ }
    listeners.forEach((l) => l(s));
  };
  return [scheme, set];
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
  const [scheme, setScheme] = useColorScheme();
  const [collapsedByUser, setCollapsed] = useState<boolean | null>(null);
  const collapsed = collapsedByUser ?? small;
  const [route, setRoute] = useState<Route>(readRoute);
  const byLink = useRef(false);
  useEffect(() => {
    const sync = () => setRoute(readRoute());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const go = useCallback((page: string, id?: string) => {
    const hash = `#/${page}${id ? `/${encodeURIComponent(id)}` : ''}`;
    byLink.current = true;
    if (window.location.hash === hash) setRoute({ page, id });
    else window.location.hash = hash;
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
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearching((open) => !open);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const entry = PAGES.find((p) => p.id === route.page)!;
  const Current = entry.page;
  const section = { group: GROUPS.find((g) => g.id === entry.group)?.label ?? '', label: entry.label };
  const nav = PAGES.map(({ id, label, group, icon: Icon }) => ({ id, label, group, icon: <Icon size={18} /> }));
  const overlay = small && !collapsed;
  return (
    <Navigation.Provider value={go}>
      <div className="cx-shell">
        <Sidebar groups={GROUPS} pages={nav} active={route.page} collapsed={collapsed} overlay={overlay}
          onGo={(page) => { go(page); if (small) setCollapsed(true); }} onToggle={() => setCollapsed(!collapsed)} />
        {overlay && <div className="cx-scrim" role="presentation" onClick={() => setCollapsed(true)} />}
        <div className="cx-frame">
          <header className="cx-topbar">
            {small && collapsed && (
              <Button type="text" aria-label="Expand menu" onClick={() => setCollapsed(false)}
                icon={<PanelLeftOpen size={18} />} style={{ color: 'var(--color-text-2)' }} />
            )}
            <button type="button" className="cx-search-trigger" aria-label="Search pages and spaces" aria-haspopup="dialog"
              onClick={() => setSearching(true)}>
              <Search size={16} />
              <span>Search</span>
              <kbd className="cx-kbd">{/Mac|iPhone|iPad/.test(navigator.platform) ? '\u2318K' : 'Ctrl K'}</kbd>
            </button>
            <div style={{ flex: 1 }} />
            <HealthPill />
            <DocsLink compact={small} />
            <Tooltip content={scheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
              <Switch checked={scheme === 'dark'} onChange={(dark) => setScheme(dark ? 'dark' : 'light')}
                aria-label="Dark mode" checkedIcon={<Moon size={12} />} uncheckedIcon={<Sun size={12} />} />
            </Tooltip>
            <AccountMenu compact={small} />
          </header>
          <main ref={anchor} className="cx-main">
            <SectionContext.Provider value={section}>
              <Current key={entry.keep ? route.page : routeKey(route)} id={route.id} />
            </SectionContext.Provider>
          </main>
        </div>
        {searching && <CommandPalette pages={nav} go={go} onClose={() => setSearching(false)} />}
      </div>
    </Navigation.Provider>
  );
}
