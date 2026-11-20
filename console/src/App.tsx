// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Avatar, Button, ConfigProvider, Dropdown, Layout, Menu, Switch, Tooltip } from '@arco-design/web-react';
import enUS from '@arco-design/web-react/es/locale/en-US';
import {
  Bot, Brain, Database, Gauge, House, LogOut, Moon, Network, PanelLeftClose, PanelLeftOpen, Plug, ScrollText,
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
import { ACCENT, Logo, Navigation } from './ui';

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

  const entry = PAGES.find((p) => p.id === route.page)!;
  const Current = entry.page;
  return (
    <Navigation.Provider value={go}>
      <Layout className="cx-shell">
        <Layout.Header>
          <Tooltip content={collapsed ? 'Expand menu' : 'Collapse menu'}>
            <Button type="text" aria-label={collapsed ? 'Expand menu' : 'Collapse menu'} onClick={() => setCollapsed(!collapsed)}
              icon={collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
              style={{ color: 'var(--color-text-2)' }} />
          </Tooltip>
          <a href="#/overview" aria-label="CX home" style={{ textDecoration: 'none' }}><Logo size={20} /></a>
          <div style={{ flex: 1 }} />
          <Tooltip content={scheme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}>
            <Switch checked={scheme === 'dark'} onChange={(dark) => setScheme(dark ? 'dark' : 'light')}
              aria-label="Dark mode" checkedIcon={<Moon size={12} />} uncheckedIcon={<Sun size={12} />} />
          </Tooltip>
          <Dropdown position="br" trigger="click" droplist={
            <Menu onClickMenuItem={(key) => key === 'signout' && session.signOut()}>
              <Menu.Item key="signout"><LogOut size={14} style={{ marginRight: 8, verticalAlign: -2 }} />Sign out</Menu.Item>
            </Menu>
          }>
            <Button type="text" aria-label="Account menu" style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--color-text-1)' }}>
              <Avatar size={28} style={{ backgroundColor: ACCENT }}>A</Avatar>
              {!small && 'Administrator'}
            </Button>
          </Dropdown>
        </Layout.Header>
        <Layout style={{ height: 'calc(100% - 56px)' }}>
          <Layout.Sider collapsed={collapsed} collapsible trigger={null} width={232} collapsedWidth={64}>
            {collapsed ? (
              <nav className="cx-rail" aria-label="Console">
                {GROUPS.map((group, n) => (
                  <div key={group.id} className="cx-rail-group">
                    {n > 0 && <div className="cx-rail-divider" role="separator" />}
                    {PAGES.filter((p) => p.group === group.id).map(({ id, label, icon: Icon }) => (
                      <Tooltip key={id} content={label} position="right" mini>
                        <button type="button" aria-label={label} aria-current={route.page === id ? 'page' : undefined}
                          className={`cx-rail-item${route.page === id ? ' cx-rail-active' : ''}`} onClick={() => go(id)}>
                          <Icon size={20} />
                        </button>
                      </Tooltip>
                    ))}
                  </div>
                ))}
              </nav>
            ) : (
              <Menu selectedKeys={[route.page]} onClickMenuItem={(key) => go(key)} style={{ width: '100%' }}>
                {GROUPS.map((group) => {
                  const items = PAGES.filter((p) => p.group === group.id).map(({ id, label, icon: Icon }) => (
                    <Menu.Item key={id}>
                      <Icon size={18} />
                      {label}
                    </Menu.Item>
                  ));
                  return group.label
                    ? <Menu.ItemGroup key={group.id} title={group.label}>{items}</Menu.ItemGroup>
                    : items;
                })}
              </Menu>
            )}
          </Layout.Sider>
          <Layout.Content ref={anchor} className="cx-main" style={{ height: '100%' }}>
            <Current key={entry.keep ? route.page : routeKey(route)} id={route.id} />
          </Layout.Content>
        </Layout>
      </Layout>
    </Navigation.Provider>
  );
}
