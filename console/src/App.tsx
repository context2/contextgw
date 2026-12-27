// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { type ComponentType, Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { alignOrg, session } from './api';
import Status, { statusKind } from './pages/Status';
import { BASE, Navigation, SectionContext, consoleHref, parsePath, routeHref } from './ui/context';
import { BootLoading, Loading, PageLoading } from './ui/Loading';
import { RailGradient, RailIcon } from './ui/RailIcon';
import { SearchPages, rememberRoute } from './ui/searchIndex';
import { LiveStart } from './ui/Live';
import { ConsoleShell, InvitationBanner } from './ui/Shell';
import { OrgSwitcher } from './ui/OrgSwitcher';
import { Toaster } from './ui/Toaster';

// Each page loads when first opened, so the console's first load carries only the shell and the page it shows
const Access = lazy(() => import('./pages/Access'));
const Agents = lazy(() => import('./pages/Agents'));
const Groups = lazy(() => import('./pages/Groups'));
const Profiles = lazy(() => import('./pages/Profiles'));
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
const CommandPalette = lazy(() => import('./ui/CommandPalette').then((m) => ({ default: m.CommandPalette })));
const SkillSecurity = lazy(() => import('./pages/SkillSecurity'));
const Traces = lazy(() => import('./pages/Traces'));
const Users = lazy(() => import('./pages/Users'));
const MyAccess = lazy(() => import('./pages/me/MyAccess'));
const Onboarding = lazy(() => import('./pages/Onboarding'));
const GateApp = lazy(() => import('./gate/GateApp'));

// Who sees a page: whoever holds its permission, and for the personal pages only people without the admin overview
const PAGES: {
  id: string; label: string; page: ComponentType<{ id?: string }>; group: string; keep?: boolean; hidden?: boolean; needs: string; unless?: string;
}[] = [
  { id: 'mine', label: 'Profile', page: MyAccess, group: 'home', needs: 'me:view', unless: 'overview:view' },
  { id: 'overview', label: 'Overview', page: Overview, group: 'home', needs: 'overview:view' },
  { id: 'spaces', label: 'Spaces', page: Spaces, group: 'resources', needs: 'spaces:view' },
  { id: 'skills', label: 'Skills', page: Skills, group: 'resources', needs: 'me:view' },
  { id: 'graph', label: 'Graph', page: GraphPage, group: 'resources', needs: 'spaces:view' },
  { id: 'agents', label: 'Agents', page: Agents, group: 'agents', needs: 'agents:own' },
  { id: 'connect', label: 'Connect', page: Connect, group: 'agents', needs: 'tokens:issue' },
  { id: 'search', label: 'Playground', page: SearchPage, group: 'test', needs: 'me:view' },
  { id: 'guardrails', label: 'Guardrails', page: Guardrails, group: 'configure', needs: 'guardrails:view' },
  { id: 'profiles', label: 'Profiles', page: Profiles, group: 'configure', needs: 'guardrails:view' },
  { id: 'skill-security', label: 'Skill Security', page: SkillSecurity, group: 'configure', needs: 'guardrails:view' },
  { id: 'limits', label: 'Request Limits', page: Limits, group: 'configure', needs: 'guardrails:view' },
  { id: 'access', label: 'Access', page: Access, group: 'security', needs: 'access:view' },
  { id: 'groups', label: 'Groups', page: Groups, group: 'security', needs: 'access:view' },
  { id: 'users', label: 'Users', page: Users, group: 'security', needs: 'users:view' },
  { id: 'orgs', label: 'Organizations', page: Organizations, group: 'security', needs: 'tokens:manage' },
  { id: 'audit', label: 'Audit Log', page: Audit, group: 'observe', needs: 'audit:read' },
  { id: 'traces', label: 'Traces', page: Traces, group: 'observe', needs: 'traces:view' },
  { id: 'quality', label: 'Quality', page: Quality, group: 'observe', needs: 'quality:view' },
  { id: 'marketplace', label: 'Plugins', page: Marketplace, group: 'system', keep: true, needs: 'modules:manage' },
  { id: 'models', label: 'Models', page: ModelsPage, group: 'system', needs: 'models:edit' },
  { id: 'runtime', label: 'Runtime', page: RuntimePage, group: 'system', needs: 'runtime:edit' },
  { id: 'intelligence', label: 'Intelligence', page: Intelligence, group: 'system', needs: 'settings:view' },
  { id: 'account', label: 'Profile', page: Account, group: 'settings', needs: 'me:view' },
];
// The sidebar's categories, in sentence case
const GROUPS = [{ id: 'home', label: '' }, { id: 'resources', label: 'Resources' }, { id: 'agents', label: 'Connections' },
  { id: 'security', label: 'Access Control' }, { id: 'configure', label: 'Configure' }, { id: 'observe', label: 'Monitor' },
  { id: 'test', label: 'Test' }, { id: 'system', label: 'System' }, { id: 'settings', label: '' }];

export default function App() {
  if (window.location.pathname.startsWith('/gate/')) return <Suspense fallback={null}><GateApp /></Suspense>;
  return <Main />;
}

function Main() {
  const screen = statusKind(window.location.pathname);
  const [state, setState] = useState<'loading' | 'in' | 'out'>('loading');
  const [aligned, setAligned] = useState(false);
  useEffect(() => {
    if (screen) return;
    void session.load().then((ok) => setState(ok ? 'in' : 'out'));
    const out = () => setState('out');
    window.addEventListener('contextgw:signout', out);
    return () => window.removeEventListener('contextgw:signout', out);
  }, [screen]);
  useEffect(() => {  // the provider has the sign-in page: go there, and come back to this page
    if (state === 'out' && !screen) window.location.assign(`${consoleHref('login')}?next=${encodeURIComponent(window.location.pathname + window.location.search)}`);
  }, [state, screen]);
  useEffect(() => { if (state === 'in' && !screen) void alignOrg().then(() => setAligned(true)); }, [state, screen]);
  if (screen) return <Status kind={screen} />;
  if (state !== 'in' || !aligned) return <BootLoading />;
  return <><Start /><Toaster /></>;
}

// Until a person has an organization they see only onboarding, which creates the first one, and their account
function Start() {
  const tenant = session.tenant();
  const account = parsePath().page === 'account';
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

const KEPT = ['step', 'client', 'for', 'file', 'line', 'v'];

function tidyAddress(pages: typeof PAGES) {
  const query = new URLSearchParams(window.location.search);
  const asked = parsePath();
  const route = readRoute(pages);
  const tab = asked.tab ?? query.get('tab') ?? undefined;
  const want = routeHref(route.page, route.id, tab);
  if (window.location.pathname === want && !window.location.search) return;
  const extras = Object.fromEntries(KEPT.filter((k) => query.has(k)).map((k) => [k, query.get(k)!]));
  const state = Object.keys(extras).length ? { ...(window.history.state ?? {}), extras } : window.history.state;
  window.history.replaceState(state, '', want);
}

function readRoute(pages: typeof PAGES): Route {
  const legacy = window.location.hash.replace(/^#\/?/, '');  // old #/page links keep working
  const { page, id } = parsePath(legacy ? `${BASE}/${legacy}` : window.location.pathname);
  if (page === 'modules' && pages.some((p) => p.id === 'marketplace')) return { page: 'marketplace', id: 'modules' };
  if (page === 'settings') return { page: 'account' };  // the old address of the account page
  const known = pages.some((p) => p.id === page);
  return { page: known ? page : pages[0].id, id: known && id ? id : undefined };
}

// A customer's members read its guardrails and limits, though only its admins change them
const hosted = () => !!session.tenant() || session.memberships().length > 0;
const CONTROLS = ['guardrails', 'skill-security', 'limits'];

function Console() {
  const pages = useMemo(() => PAGES.filter((p) => (session.can(p.needs) || (CONTROLS.includes(p.id) && hosted()))
    && !(p.id === 'limits' && !session.saas())  // an organization's own limits
    && !(p.unless && session.can(p.unless))
    && (!session.tenant()?.needs_org || p.id === 'account')), []);  // no organization yet: only the account
  const [route, setRoute] = useState<Route>(() => { tidyAddress(pages); return readRoute(pages); });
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

  const entry = pages.find((p) => p.id === route.page)!;
  const Current = entry.page;
  const nav = pages.filter((p) => !p.hidden).map(({ id, label, group }) => ({ id, label, icon: <RailIcon name={id} />, group }));
  const searchPages = useMemo(() => pages.map(({ id, label, group }) => ({ id, label, icon: <RailIcon name={id} />, group: GROUPS.find((g) => g.id === group)?.label ?? '' })), [pages]);
  useEffect(() => rememberRoute(route.page, route.id), [route.page, route.id]);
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

  return (
    <Navigation.Provider value={go}>
      <RailGradient />
      <ConsoleShell groups={GROUPS} pages={nav} active={route.page} onSearch={() => setSearching(true)}
        switcher={<OrgSwitcher />} actions={<LiveStart />}
        banner={<InvitationBanner />} mainRef={anchor}>
        <SectionContext.Provider value={entry.label}>
          <SearchPages.Provider value={searchPages}>
            <Suspense fallback={<div className="page"><PageLoading /></div>}>
              <Current key={entry.keep ? route.page : routeKey(route)} id={route.id} />
            </Suspense>
          </SearchPages.Provider>
        </SectionContext.Provider>
      </ConsoleShell>
      {searching && (
        <Suspense fallback={null}>
          <CommandPalette go={go} onClose={() => setSearching(false)} pages={searchPages} />
        </Suspense>
      )}
    </Navigation.Provider>
  );
}
