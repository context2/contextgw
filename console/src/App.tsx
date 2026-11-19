// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The console shell: the default Oxygen theme, header, sidebar, and the page for the selected item.
import {
  AppShell, Box, CircularProgress, ColorSchemeToggle, Header, OxygenUIThemeProvider, Sidebar, UserMenu, useMediaQuery,
} from '@wso2/oxygen-ui';
import { Boxes, Brain, Database, House, Plug, ScrollText, Search, Settings as Cog, ShieldCheck, Store } from '@wso2/oxygen-ui-icons-react';
import { type ComponentType, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { session } from './api';
import Audit from './pages/Audit';
import Connect from './pages/Connect';
import Guardrails from './pages/Guardrails';
import ModelsPage from './pages/Models';
import Modules from './pages/Modules';
import Marketplace from './pages/Marketplace';
import Overview from './pages/Overview';
import SearchPage from './pages/Search';
import Settings from './pages/Settings';
import SignIn from './pages/SignIn';
import Spaces from './pages/Spaces';
import { Logo, Navigation, ACCENT } from './ui';

const PAGES: {
  id: string; label: string; icon: typeof House; page: ComponentType<{ id?: string }>; group: string; keep?: boolean;
}[] = [
  { id: 'overview', label: 'Overview', icon: House, page: Overview, group: 'home' },
  { id: 'connect', label: 'Connect', icon: Plug, page: Connect, group: 'home' },
  { id: 'spaces', label: 'Spaces', icon: Database, page: Spaces, group: 'knowledge' },
  { id: 'search', label: 'Try Search', icon: Search, page: SearchPage, group: 'knowledge' },
  { id: 'guardrails', label: 'Guardrails', icon: ShieldCheck, page: Guardrails, group: 'governance' },
  { id: 'audit', label: 'Audit Log', icon: ScrollText, page: Audit, group: 'governance' },
  { id: 'marketplace', label: 'Marketplace', icon: Store, page: Marketplace, group: 'integrations', keep: true },
  { id: 'modules', label: 'Modules', icon: Boxes, page: Modules, group: 'integrations' },
  { id: 'models', label: 'Models', icon: Brain, page: ModelsPage, group: 'admin' },
  { id: 'settings', label: 'Settings', icon: Cog, page: Settings, group: 'admin' },
];
const GROUPS = [{ id: 'home', label: '' }, { id: 'knowledge', label: 'Knowledge' }, { id: 'governance', label: 'Governance' },
  { id: 'integrations', label: 'Integrations' }, { id: 'admin', label: 'Administration' }];

export default function App() {
  // 'checking' while asking the gateway for a demo token; a demo console never shows the sign-in page.
  const [state, setState] = useState<'checking' | 'in' | 'out'>(session.token() ? 'in' : 'checking');
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    const tryDemo = () => session.demo().then((ok) => {
      setDemo(ok);
      setState(ok ? 'in' : 'out');
    });
    if (!session.token()) tryDemo();
    const out = () => { setState('checking'); tryDemo(); }; // an expired demo token is replaced silently
    window.addEventListener('cx:signout', out);
    return () => window.removeEventListener('cx:signout', out);
  }, []);
  return (
    <OxygenUIThemeProvider>{/* no theme: Oxygen's default */}
      {state === 'checking' ? (
        <Box sx={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <CircularProgress aria-label="Loading the console" />
        </Box>
      ) : state === 'in' ? <Console demo={demo} /> : <SignIn onSignedIn={() => setState('in')} />}
    </OxygenUIThemeProvider>
  );
}

type Route = { page: string; id?: string };
const routeKey = (r: Route) => `${r.page}/${r.id ?? ''}`;

/** The box the page scrolls in: Oxygen's page frame scrolls itself, so it is the first scrolling element inside the
 * page's slot (searched level by level, so a scrolling table or code block further down is never taken for it). */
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

/** The route lives in the hash ("#/spaces/engineering") so refresh, back and shared links work. */
function readRoute(): Route {
  // Only the first slash separates the page; an id may hold more ("doc:engineering/guides/deploy.md").
  const path = window.location.hash.replace(/^#\/?/, '');
  const cut = path.indexOf('/');
  const [page, id] = cut < 0 ? [path, ''] : [path.slice(0, cut), path.slice(cut + 1)];
  const known = PAGES.some((p) => p.id === page);
  return { page: known ? page : 'overview', id: known && id ? decodeURIComponent(id) : undefined };
}

function Console({ demo }: { demo: boolean }) {
  const small = useMediaQuery('(max-width:900px)');
  const [collapsedByUser, setCollapsed] = useState<boolean | null>(null);
  const collapsed = collapsedByUser ?? small;
  const [route, setRoute] = useState<Route>(readRoute);
  const byLink = useRef(false); // the next route change came from `go`, not the browser's back or forward
  useEffect(() => {
    const sync = () => setRoute(readRoute());
    window.addEventListener('hashchange', sync);
    return () => window.removeEventListener('hashchange', sync);
  }, []);
  const go = useCallback((page: string, id?: string) => {
    const hash = `#/${page}${id ? `/${encodeURIComponent(id)}` : ''}`;
    byLink.current = true;
    if (window.location.hash === hash) setRoute({ page, id });
    else window.location.hash = hash; // the hashchange listener updates the route
  }, []);

  // The shell scrolls an inner box, not the window, and replaces that box as routes change, so neither saving nor
  // restoring holds on to one box. Each route's position is remembered as it scrolls; a new page opens at the top,
  // and going back (the browser's Back, or a page's back link to its list) returns to where it was.
  const anchor = useRef<HTMLDivElement>(null);
  const positions = useRef(new Map<string, number>());
  const shown = useRef(route);
  useEffect(() => {
    const save = (e: Event) => {
      const box = scroller(anchor.current);
      if (box && e.target === box) positions.current.set(routeKey(shown.current), box.scrollTop);
    };
    document.addEventListener('scroll', save, { capture: true, passive: true }); // scroll does not bubble
    return () => document.removeEventListener('scroll', save, { capture: true });
  }, []);
  useLayoutEffect(() => {
    const before = shown.current;
    shown.current = route;
    if (routeKey(before) === routeKey(route)) return;
    const back = !byLink.current || (before.page === route.page && !!before.id && !route.id);
    byLink.current = false;
    const target = back ? positions.current.get(routeKey(route)) ?? 0 : 0;
    // Keep placing the page until it holds: the box may be replaced, and a page that loads data grows after it renders.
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
    // Scrolling by hand wins: stop placing as soon as the user scrolls or presses a key.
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
                {!demo && <UserMenu.Logout label="Sign out" onClick={session.signOut} />}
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
            {/* A page that `keeps` stays mounted while one of its items is open, so its list state survives. */}
            <Current key={entry.keep ? route.page : routeKey(route)} id={route.id} />
          </Box>
        </AppShell.Main>
      </AppShell>
    </Navigation.Provider>
  );
}
