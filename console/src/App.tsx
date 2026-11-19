// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  AppShell, Box, ColorSchemeToggle, Header, OxygenUIThemeProvider, Sidebar, UserMenu, useMediaQuery,
} from '@wso2/oxygen-ui';
import {
  Bot, Boxes, Brain, Database, Gauge, House, Network, Plug, ScrollText, Search, Settings as Cog, Sheet, ShieldCheck,
  SlidersHorizontal, Store,
} from '@wso2/oxygen-ui-icons-react';
import { type ComponentType, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { session } from './api';
import Agents from './pages/Agents';
import Audit from './pages/Audit';
import Connect from './pages/Connect';
import GraphPage from './pages/Graph';
import Guardrails from './pages/Guardrails';
import ModelsPage from './pages/Models';
import Modules from './pages/Modules';
import Marketplace from './pages/Marketplace';
import Overview from './pages/Overview';
import Quality from './pages/Quality';
import RuntimePage from './pages/Runtime';
import SearchPage from './pages/Search';
import Settings from './pages/Settings';
import SignIn from './pages/SignIn';
import Spaces from './pages/Spaces';
import TablesPage from './pages/Tables';
import { Logo, Navigation, ACCENT } from './ui';

const PAGES: {
  id: string; label: string; icon: typeof House; page: ComponentType<{ id?: string }>; group: string; keep?: boolean;
}[] = [
  { id: 'overview', label: 'Overview', icon: House, page: Overview, group: 'home' },
  { id: 'connect', label: 'Connect', icon: Plug, page: Connect, group: 'home' },
  { id: 'spaces', label: 'Spaces', icon: Database, page: Spaces, group: 'knowledge' },
  { id: 'search', label: 'Try Search', icon: Search, page: SearchPage, group: 'knowledge' },
  { id: 'tables', label: 'Tables', icon: Sheet, page: TablesPage, group: 'knowledge' },
  { id: 'graph', label: 'Knowledge Graph', icon: Network, page: GraphPage, group: 'knowledge' },
  { id: 'quality', label: 'Quality', icon: Gauge, page: Quality, group: 'knowledge' },
  { id: 'guardrails', label: 'Guardrails', icon: ShieldCheck, page: Guardrails, group: 'governance' },
  { id: 'agents', label: 'Agents', icon: Bot, page: Agents, group: 'governance' },
  { id: 'audit', label: 'Audit Log', icon: ScrollText, page: Audit, group: 'governance' },
  { id: 'marketplace', label: 'Marketplace', icon: Store, page: Marketplace, group: 'integrations', keep: true },
  { id: 'modules', label: 'Modules', icon: Boxes, page: Modules, group: 'integrations' },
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
  return (
    <OxygenUIThemeProvider>
      {signedIn ? <Console /> : <SignIn onSignedIn={() => setSignedIn(true)} />}
    </OxygenUIThemeProvider>
  );
}

type Route = { page: string; id?: string };
const routeKey = (r: Route) => `${r.page}/${r.id ?? ''}`;

function scroller(anchor: HTMLElement | null): HTMLElement | null {
  let level: Element[] = anchor ? [...anchor.children] : [];
  for (let depth = 0; depth < 8 && level.length; depth++) {
    for (const el of level) {
      const { overflowY } = getComputedStyle(el);
      if (el instanceof HTMLElement && (overflowY === 'auto' || overflowY === 'scroll')) return el;
    }
    level = level.flatMap((el) => [...el.children]);
  }
  return null;
}

function readRoute(): Route {
  const path = window.location.hash.replace(/^#\/?/, '');
  const cut = path.indexOf('/');
  const [page, id] = cut < 0 ? [path, ''] : [path.slice(0, cut), path.slice(cut + 1)];
  const known = PAGES.some((p) => p.id === page);
  return { page: known ? page : 'overview', id: known && id ? decodeURIComponent(id) : undefined };
}

function Console() {
  const small = useMediaQuery('(max-width:900px)');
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
      const box = scroller(anchor.current);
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
      const box = scroller(anchor.current);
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
      <AppShell>
        <AppShell.Navbar>
          <Header>
            <Header.Toggle collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
            <Header.Brand>
              <Header.BrandLogo><Logo size={20} /></Header.BrandLogo>
            </Header.Brand>
            <Header.Spacer />
            <Header.Actions>
              <ColorSchemeToggle />
              <UserMenu>
                <UserMenu.Trigger name="Administrator" />
                <UserMenu.Logout label="Sign out" onClick={session.signOut} />
              </UserMenu>
            </Header.Actions>
          </Header>
        </AppShell.Navbar>
        <AppShell.Sidebar>
          <Sidebar collapsed={collapsed} activeItem={route.page} onSelect={(page) => go(page)}>
            <Sidebar.Nav>
              {GROUPS.map((group) => (
                <Sidebar.Category key={group.id}>
                  {group.label && <Sidebar.CategoryLabel>{group.label}</Sidebar.CategoryLabel>}
                  {PAGES.filter((p) => p.group === group.id).map(({ id, label, icon: Icon }) => (
                    <Sidebar.Item key={id} id={id}>
                      <Sidebar.ItemIcon sx={{ color: ACCENT }}><Icon size={20} /></Sidebar.ItemIcon>
                      <Sidebar.ItemLabel>{label}</Sidebar.ItemLabel>
                    </Sidebar.Item>
                  ))}
                </Sidebar.Category>
              ))}
            </Sidebar.Nav>
          </Sidebar>
        </AppShell.Sidebar>
        <AppShell.Main>
          <Box ref={anchor} sx={{ display: 'contents' }}>
            <Current key={entry.keep ? route.page : routeKey(route)} id={route.id} />
          </Box>
        </AppShell.Main>
      </AppShell>
    </Navigation.Provider>
  );
}
