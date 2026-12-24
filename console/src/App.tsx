// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Search } from './icons';
import { type ComponentType, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { session } from './api';
import Authorize from './pages/Authorize';
import Device from './pages/Device';
import Status, { statusKind } from './pages/Status';
import { BASE, IS_MAC, Navigation, SectionContext, consoleHref, routeHref } from './ui/context';
import { Loading } from './ui/Loading';
import { RailGradient, RailIcon } from './ui/RailIcon';
import { NotificationBell } from './ui/NotificationBell';
import { LiveStart } from './ui/Live';
import { AccountMenu, Brand, InvitationBanner, MobileMenu, RailToggle, Sidebar, ThemeToggle, useRail } from './ui/Shell';
import { OrgSwitcher } from './ui/OrgSwitcher';
import { Toaster } from './ui/Toaster';

// Each page loads when first opened, so the console's first load carries only the shell and the page it shows
const Access = lazy(() => import('./pages/Access'));
const Agents = lazy(() => import('./pages/Agents'));
const Groups = lazy(() => import('./pages/Groups'));
const Audit = lazy(() => import('./pages/Audit'));
const Connect = lazy(() => import('./pages/Connect'));
const GraphPage = lazy(() => import('./pages/Graph'));
const Guardrails = lazy(() => import('./pages/Guardrails'));
const Limits = lazy(() => import('./pages/Limits'));
const ModelsPage = lazy(() => import('./pages/Models'));
const Marketplace = lazy(() => import('./pages/Marketplace'));
const Overview = lazy(() => import('./pages/Overview'));
const Quality = lazy(() => import('./pages/Quality'));
const Intelligence = lazy(() => import('./pages/Intelligence'));
const Organizations = lazy(() => import('./pages/Organizations'));
const RuntimePage = lazy(() => import('./pages/Runtime'));
const SearchPage = lazy(() => import('./pages/Search'));
const Account = lazy(() => import('./pages/Account'));
const Spaces = lazy(() => import('./pages/Spaces'));
const Skills = lazy(() => import('./pages/Skills'));
const SkillSecurity = lazy(() => import('./pages/SkillSecurity'));
const Traces = lazy(() => import('./pages/Traces'));
const Users = lazy(() => import('./pages/Users'));
const Apps = lazy(() => import('./pages/Apps'));
const MyAccess = lazy(() => import('./pages/me/MyAccess'));
const Onboarding = lazy(() => import('./pages/Onboarding'));
const GateApp = lazy(() => import('./gate/GateApp'));
const CommandPalette = lazy(() => import('./ui/CommandPalette').then((m) => ({ default: m.CommandPalette })));

// Who sees a page: whoever holds its permission, and for the personal pages only people without the admin overview
const PAGES: {
  id: string; label: string; page: ComponentType<{ id?: string }>; group: string; keep?: boolean; needs: string; unless?: string;
}[] = [
  { id: 'mine', label: 'Profile', page: MyAccess, group: 'home', needs: 'me:view', unless: 'overview:view' },
  { id: 'overview', label: 'Overview', page: Overview, group: 'home', needs: 'overview:view' },
  { id: 'spaces', label: 'Spaces', page: Spaces, group: 'knowledge', needs: 'spaces:view' },
  { id: 'skills', label: 'Skills', page: Skills, group: 'knowledge', needs: 'me:view' },
  { id: 'graph', label: 'Graph', page: GraphPage, group: 'knowledge', needs: 'spaces:view' },
  { id: 'agents', label: 'Agents', page: Agents, group: 'agents', needs: 'agents:own' },
  { id: 'connect', label: 'Connect', page: Connect, group: 'agents', needs: 'tokens:issue' },
  { id: 'search', label: 'Playground', page: SearchPage, group: 'home', needs: 'me:view' },
  { id: 'guardrails', label: 'Guardrails', page: Guardrails, group: 'security', needs: 'guardrails:view' },
  { id: 'skill-security', label: 'Skill Security', page: SkillSecurity, group: 'security', needs: 'guardrails:view' },
  { id: 'limits', label: 'Request Limits', page: Limits, group: 'security', needs: 'org:limits' },  // hosted organizations only
  { id: 'access', label: 'Access', page: Access, group: 'security', needs: 'access:view' },
  { id: 'groups', label: 'Groups', page: Groups, group: 'security', needs: 'access:view' },
  { id: 'users', label: 'Users', page: Users, group: 'security', needs: 'users:view' },
  { id: 'orgs', label: 'Organizations', page: Organizations, group: 'security', needs: 'tokens:manage' },
  { id: 'apps', label: 'Apps', page: Apps, group: 'agents', needs: 'apps:manage' },
  { id: 'audit', label: 'Audit Log', page: Audit, group: 'observe', needs: 'audit:read' },
  { id: 'traces', label: 'Traces', page: Traces, group: 'observe', needs: 'traces:view' },
  { id: 'quality', label: 'Quality', page: Quality, group: 'observe', needs: 'quality:view' },
  { id: 'marketplace', label: 'Plugins', page: Marketplace, group: 'system', keep: true, needs: 'modules:manage' },
  { id: 'models', label: 'Models', page: ModelsPage, group: 'system', needs: 'models:edit' },
  { id: 'runtime', label: 'Runtime', page: RuntimePage, group: 'system', needs: 'runtime:edit' },
  { id: 'intelligence', label: 'Intelligence', page: Intelligence, group: 'system', needs: 'settings:view' },
  { id: 'account', label: 'Account', page: Account, group: 'settings', needs: 'me:view' },
];
const GROUPS = [{ id: 'home', label: '' }, { id: 'knowledge', label: 'Library' }, { id: 'agents', label: 'Clients' },
  { id: 'security', label: 'Security' }, { id: 'controls', label: 'Controls' }, { id: 'observe', label: 'Observability' },
  { id: 'system', label: 'System' }, { id: 'settings', label: '' }];

export default function App() {
  if (window.location.pathname.startsWith('/gate/')) return <Suspense fallback={null}><GateApp /></Suspense>;
  return <Main />;
}

function Main() {
  const screen = statusKind(window.location.pathname);
  const consent = new RegExp(`^${BASE}/(authorize|device)/?$`).test(window.location.pathname);
  const device = window.location.pathname.replace(/\/$/, '') === consoleHref('device');  // a signed-in person, outside the console's chrome
  const [state, setState] = useState<'loading' | 'in' | 'out'>('loading');
  useEffect(() => {
    if (screen || consent) return;
    void session.load().then((ok) => setState(ok ? 'in' : 'out'));
    const out = () => setState('out');
    window.addEventListener('contextgw:signout', out);
    return () => window.removeEventListener('contextgw:signout', out);
  }, [screen, consent]);
  useEffect(() => {  // the provider has the sign-in page: go there, and come back to this page
    if (state === 'out' && !screen && !consent) window.location.assign(`${consoleHref('login')}?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }, [state, screen, consent]);
  if (screen) return <Status kind={screen} />;
  if (consent) return device ? <Device /> : <Authorize />;
  if (state !== 'in') return null;
  return <><Start /><Toaster /></>;
}

// Until a person has an organization they see only onboarding, which creates the first one, and their account
function Start() {
  const tenant = session.tenant();
  const account = window.location.pathname.replace(/\/$/, '') === consoleHref('account');
  const [setup, setSetup] = useState(() => !!tenant?.needs_org && !account);
  if (setup && tenant) {
    const done = (page: string) => { window.history.replaceState(null, '', routeHref(page)); setSetup(false); };
    const leave = (page: string, id?: string) => window.location.assign(routeHref(page, id));  // the account page
    return <Navigation.Provider value={leave}><Suspense fallback={<Loading />}><Onboarding onDone={done} /></Suspense></Navigation.Provider>;
  }
  return <Console />;
}

type Route = { page: string; id?: string };
const routeKey = (r: Route) => `${r.page}/${r.id ?? ''}`;

function readRoute(pages: typeof PAGES): Route {
  const legacy = window.location.hash.replace(/^#\/?/, '');  // old #/page links keep working
  const path = legacy || window.location.pathname.slice(BASE.length).replace(/^\/+|\/+$/g, '');
  const cut = path.indexOf('/');
  const [page, id] = cut < 0 ? [path, ''] : [path.slice(0, cut), path.slice(cut + 1)];
  if (page === 'modules' && pages.some((p) => p.id === 'marketplace')) return { page: 'marketplace', id: 'modules' };
  if (page === 'settings') return { page: 'account' };  // the old address of the account page
  const known = pages.some((p) => p.id === page);
  return { page: known ? page : pages[0].id, id: known && id ? decodeURIComponent(id) : undefined };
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

// A customer's members read its guardrails and limits, though only its admins change them
const hosted = () => !!session.tenant() || session.memberships().length > 0;
const CONTROLS = ['guardrails', 'skill-security', 'limits'];

function Console() {
  const small = useMediaQuery('(max-width:900px)');
  const pages = useMemo(() => PAGES.filter((p) => (session.can(p.needs) || (CONTROLS.includes(p.id) && hosted()))
    && !(p.unless && session.can(p.unless))
    && (!session.tenant()?.needs_org || p.id === 'account')), []);  // no organization yet: only the account
  const [route, setRoute] = useState<Route>(() => readRoute(pages));
  const byLink = useRef(false);
  useEffect(() => {
    const sync = () => setRoute(readRoute(pages));
    if (window.location.hash.startsWith('#/')) window.history.replaceState(null, '', routeHref(readRoute(pages).page, readRoute(pages).id));
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, [pages]);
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

  const entry = pages.find((p) => p.id === route.page)!;
  const Current = entry.page;
  const rail = useRail();
  const nav = pages.map(({ id, label, group }) => ({ id, label, icon: <RailIcon name={id} />,
    group: CONTROLS.includes(id) && hosted() ? 'controls' : group }));  // a customer's own controls, apart from access
  return (
    <Navigation.Provider value={go}>
      <div className="shell">
        <RailGradient />
        <header className="topbar">
          {small && <MobileMenu groups={GROUPS} pages={nav} active={route.page} onGo={go} />}
          {!small && <RailToggle wide={rail.wide} onToggle={rail.toggle} />}
          <Brand />
          <OrgSwitcher />
          <button type="button" className="search-trigger" aria-label="Search pages and spaces" aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K /"
            onClick={() => setSearching(true)}>
            <Search size={16} />
            <span>Search pages and spaces</span>
            <kbd className="kbd">{IS_MAC ? '\u2318K' : 'Ctrl K'}</kbd>
          </button>
          <LiveStart />
          <NotificationBell onGo={go} />
          <ThemeToggle />
          <AccountMenu compact={small} />
        </header>
        <div className="body">
          {!small && <Sidebar groups={GROUPS} pages={nav} active={route.page} wide={rail.wide} onGo={go} />}
          <main ref={anchor} className="main">
            <InvitationBanner onGo={go} />
            <SectionContext.Provider value={entry.label}>
              <Suspense fallback={<div className="page" aria-busy="true"><Loading /></div>}>
                <Current key={entry.keep ? route.page : routeKey(route)} id={route.id} />
              </Suspense>
            </SectionContext.Provider>
          </main>
        </div>
        {searching && (
          <Suspense fallback={null}>
            <CommandPalette go={go} onClose={() => setSearching(false)}
              pages={nav.map((p) => ({ ...p, group: GROUPS.find((g) => g.id === p.group)?.label ?? '' }))} />
          </Suspense>
        )}
      </div>
    </Navigation.Provider>
  );
}
