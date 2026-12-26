// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The console's frame, on Kumo: a header with the brand, the search, the theme switch and the user menu, and Kumo's Sidebar with the
// grouped pages; a rail of icons on a tablet and a sheet behind the trigger on a phone. Also the pieces used outside the shell.
import { Button, DropdownMenu, Sidebar } from '@cloudflare/kumo';
import { MoonIcon, SunIcon } from '@phosphor-icons/react';
import { type MouseEvent, type ReactNode, type Ref, useContext, useMemo, useState } from 'react';
import { session } from '../api';
import { ExternalLink, LogOut, Search } from '../icons';
import { Navigation, routeHref } from './context';
import { KeyCap, withMod } from './KeyCap';
import { Mark } from './Logo';
import { avatarUri } from './NameAvatar';
import { goToTab } from './PageTabs';
import { RailIcon, railGlyph } from './RailIcon';
import { useMediaQuery } from './kit';

const SCHEME = 'contextgw-color-scheme';
const isDark = () => document.documentElement.getAttribute('data-mode') === 'dark';

/** Light and dark, as a button in the header. */
export function ThemeToggle() {
  const [dark, setDark] = useState(isDark);
  const flip = () => {
    const next = dark ? 'light' : 'dark';
    try { localStorage.setItem(SCHEME, next); } catch { /* private window: this visit only */ }
    window.dispatchEvent(new Event('contextgw:scheme'));
    setDark(next === 'dark');
  };
  return (
    <Button variant="ghost" shape="square" aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      icon={dark ? <SunIcon size={18} /> : <MoonIcon size={18} />} onClick={flip} />
  );
}

function Menu({ compact }: { compact: boolean }) {
  const claims = session.claims();
  const go = useContext(Navigation);
  const several = (claims.memberships ?? []).length > 1;
  const billing = session.owns() ? claims.billing_url : null;
  const subject = claims.name || claims.email || claims.sub || 'Administrator';
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger render={(
        <Button variant="ghost" aria-label={`Account, ${subject}`}>
          <img src={avatarUri(claims.email || subject)} alt="" width={24} height={24} className="rounded-full" />
          {!compact && <span className="max-w-40 truncate">{subject}</span>}
        </Button>
      )} />
      <DropdownMenu.Content align="end">
        <div className="px-3 py-2">
          <div className="text-sm font-medium text-kumo-default">{subject}</div>
          {claims.email && <div className="text-xs text-kumo-subtle">{claims.email}</div>}
        </div>
        <DropdownMenu.Item icon={<RailIcon name="account" size={16} />} onClick={() => go('account')}>Profile</DropdownMenu.Item>
        {billing && <DropdownMenu.Item icon={<ExternalLink size={16} />} onClick={() => window.location.assign(billing)}>Billing</DropdownMenu.Item>}
        {several && <DropdownMenu.Item icon={<RailIcon name="orgs" size={16} />} onClick={() => goToTab(go, 'account', 'organizations')}>Switch Organization</DropdownMenu.Item>}
        <DropdownMenu.Item icon={<LogOut size={16} />} onClick={session.signOut}>Logout</DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}

/** The account menu on its own, for the screens outside the shell. */
export function AccountMenu({ compact }: { compact: boolean }) { return <Menu compact={compact} />; }

export { InvitationBanner } from './Invitations';

interface NavPage { id: string; label: string; group: string }
interface NavGroup { id: string; label: string }

export function ConsoleShell(props: {
  groups: NavGroup[]; pages: NavPage[]; active: string; onSearch: () => void;
  switcher: ReactNode; actions: ReactNode; banner: ReactNode; mainRef: Ref<HTMLDivElement>; children: ReactNode;
}) {
  const go = useContext(Navigation);
  const narrow = useMediaQuery('(max-width: 899.95px)');
  const wide = useMediaQuery('(min-width: 1100px)');
  const shown = useMemo(() => props.groups
    .map((g) => ({ ...g, pages: props.pages.filter((p) => p.group === g.id && p.id !== 'account') }))
    .filter((g) => g.pages.length > 0), [props.groups, props.pages]);
  const open = (id: string) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    go(id);
  };
  return (
    <Sidebar.Provider defaultOpen={!narrow} contained collapsible="icon" mobileBreakpoint={600} className="app">
      <header className="app-header">
        <Sidebar.Trigger />
        <span className="app-brand">
          <Mark size={26} />
          <span className="logo-word">Context Gateway</span>
        </span>
        {props.switcher}
        {!narrow && (
          <button type="button" className="app-search" aria-haspopup="dialog" aria-keyshortcuts="Meta+K Control+K /" onClick={props.onSearch}>
            <Search size={16} aria-hidden="true" />
            <span>Search pages and spaces</span>
            <KeyCap>{withMod('K')}</KeyCap>
          </button>
        )}
        <div className="app-actions">
          {narrow && <Button variant="ghost" shape="square" aria-label="Search pages and spaces" icon={<Search size={18} />} onClick={props.onSearch} />}
          {props.actions}
          <ThemeToggle />
          <Menu compact={!wide} />
        </div>
      </header>
      <div className="app-body">
        <Sidebar className="app-nav">
          <Sidebar.Content>
            {shown.map((g) => (
              <Sidebar.Group key={g.id}>
                {g.label && <Sidebar.GroupLabel>{g.label}</Sidebar.GroupLabel>}
                <Sidebar.Menu>
                  {g.pages.map((p) => (
                    <Sidebar.MenuButton key={p.id} icon={railGlyph(p.id)} href={routeHref(p.id)} tooltip={p.label}
                      active={props.active === p.id} onClick={open(p.id)}>{p.label}</Sidebar.MenuButton>
                  ))}
                </Sidebar.Menu>
              </Sidebar.Group>
            ))}
          </Sidebar.Content>
        </Sidebar>
        <main className="main" ref={props.mainRef}>
          {props.banner}
          {props.children}
        </main>
      </div>
    </Sidebar.Provider>
  );
}
