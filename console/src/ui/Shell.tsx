// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The console's frame: the app shell with its header, sidebar and user menu.
// Also the pieces used outside the shell: the theme switch, the account menu and the invitation notice.
import {
  AppShell, Box, ColorSchemeToggle, Drawer, Header, IconButton, Sidebar, Tooltip, UserMenu, useMediaQuery,
} from '@wso2/oxygen-ui';
import { type MouseEvent, type ReactNode, type Ref, useContext, useMemo, useState } from 'react';
import { session } from '../api';
import { ExternalLink, LogOut, Menu2, Search, X } from '../icons';
import { IS_MAC, Navigation, routeHref } from './context';
import { Logo, Mark } from './Logo';
import { avatarUri } from './NameAvatar';
import { goToTab } from './PageTabs';
import { RailIcon } from './RailIcon';
import '../styles/palette.css';

/** Light and dark, as a switch in the header. */
export function ThemeToggle() {
  return <ColorSchemeToggle />;
}

const ROLES: Record<string, string> = { admin: 'Admin', developer: 'Developer', member: 'Member', user: 'Member', owner: 'Admin' };

export function AccountMenu({ compact }: { compact: boolean }) {
  const claims = session.claims();
  const go = useContext(Navigation);
  const several = (claims.memberships ?? []).length > 1;
  const subject = claims.name || claims.email || claims.sub || 'Administrator';
  return (
    <UserMenu>
      <UserMenu.Trigger name={subject} avatar={avatarUri(subject)} showName={!compact} />
      <UserMenu.Header name={subject} avatar={avatarUri(subject)} email={claims.email ?? ''} role={ROLES[claims.role ?? 'member'] ?? 'Member'} />
      <UserMenu.Divider />
      <UserMenu.Item icon={<RailIcon name="account" size={18} />} label="Profile" onClick={() => go('account')} />
      {several && <UserMenu.Item icon={<RailIcon name="orgs" size={18} />} label="Switch organization" onClick={() => goToTab(go, 'account', 'organizations')} />}
      <UserMenu.Divider />
      <UserMenu.Logout icon={<LogOut size={18} />} label="Sign out" onClick={session.signOut} />
    </UserMenu>
  );
}

export { InvitationBanner } from './Invitations';

const pageIcon = (id: string) => <RailIcon name={id} size={20} />;

interface NavPage { id: string; label: string; group: string }
interface NavGroup { id: string; label: string }


export function ConsoleShell(props: {
  groups: NavGroup[]; pages: NavPage[]; active: string; onSearch: () => void;
  switcher: ReactNode; actions: ReactNode; banner: ReactNode; mainRef: Ref<HTMLDivElement>; children: ReactNode;
}) {
  const go = useContext(Navigation);
  // The theme's breakpoints: from md (900px) the sidebar stays open; from sm (600px) to md it is a rail of icons, which
  // The app shell collapses to by itself; under sm it hides behind a menu button and opens as a drawer
  const phone = useMediaQuery((t: { breakpoints: { down: (k: string) => string } }) => t.breakpoints.down('sm'), { noSsr: true });
  const narrow = useMediaQuery((t: { breakpoints: { down: (k: string) => string } }) => t.breakpoints.down('md'), { noSsr: true });
  const wide = useMediaQuery('(min-width: 1100px)', { noSsr: true });  // the name beside the avatar only where it fits
  const [drawer, setDrawer] = useState(false);
  const claims = session.claims();
  const subject = claims.name || claims.email || claims.sub || 'Administrator';
  const several = (claims.memberships ?? []).length > 1;
  const billing = session.owns() ? claims.billing_url : null;
  const shown = useMemo(() => props.groups
    .map((g) => ({ ...g, pages: props.pages.filter((p) => p.group === g.id && p.id !== 'account') }))
    .filter((g) => g.pages.length > 0), [props.groups, props.pages]);
  const link = (id: string, label: string) => (
    <a href={routeHref(id)} aria-label={label} onClick={(e: MouseEvent) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); setDrawer(false); go(id); }} />
  );
  const nav = (
    <Sidebar.Nav>
      {shown.map((g) => (
        <Sidebar.Category key={g.id}>
          {g.label && <Sidebar.CategoryLabel>{g.label}</Sidebar.CategoryLabel>}
          {g.pages.map((p) => (
            <Sidebar.Item key={p.id} id={p.id} link={link(p.id, p.label)}>
              <Sidebar.ItemIcon>{pageIcon(p.id)}</Sidebar.ItemIcon>
              <Sidebar.ItemLabel>{p.label}</Sidebar.ItemLabel>
            </Sidebar.Item>
          ))}
        </Sidebar.Category>
      ))}
    </Sidebar.Nav>
  );
  return (
    <AppShell initialCollapsed={narrow}>
      <AppShell.Navbar>
        <Header>
          {phone ? (
            <IconButton className="menu-button" aria-label="Open the menu" aria-haspopup="dialog" onClick={() => setDrawer(true)}><Menu2 size={20} /></IconButton>
          ) : <Header.Toggle />}
          <Header.Brand sx={{ cursor: 'default' }}>
            <Header.BrandLogo><Mark size={26} /></Header.BrandLogo>
            <Header.BrandTitle sx={{ fontWeight: 600, letterSpacing: '-0.02em', whiteSpace: 'nowrap', display: { xs: 'none', sm: 'block' } }}>Context Gateway</Header.BrandTitle>
          </Header.Brand>
          {props.switcher}
          {!narrow && (
            <button type="button" className="ox-search" aria-label="Search pages and spaces" aria-haspopup="dialog"
              aria-keyshortcuts="Meta+K Control+K /" onClick={props.onSearch}>
              <Search size={16} aria-hidden="true" />
              <span>Search pages and spaces</span>
              <kbd>{IS_MAC ? '⌘K' : 'Ctrl K'}</kbd>
            </button>
          )}
          <Header.Actions sx={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 auto', minWidth: { xs: 'auto', md: 0 }, justifyContent: 'flex-end',
            '& > *': { flexShrink: 0, m: '0 !important', position: 'relative' },
            '& > .MuiIconButton-root:not([aria-label^="Account"])': { width: 40, height: 40 } }}>
            {narrow && (
              <Tooltip title="Search pages and spaces">
                <IconButton aria-label="Search pages and spaces" onClick={props.onSearch}><Search size={20} /></IconButton>
              </Tooltip>
            )}
            {props.actions}
            <ColorSchemeToggle />
            <UserMenu>
              <UserMenu.Trigger name={subject} avatar={avatarUri(subject)} showName={wide} aria-label={`Account, ${subject}`}
                sx={{ maxWidth: 220, width: wide ? 'auto' : 40, height: 40, flexShrink: 0, '& .MuiUserMenu-nameText, & > span:last-of-type': { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 160, display: 'block' },
                  '& .MuiAvatar-root': { width: 32, height: 32, flexShrink: 0 } }} />
              <UserMenu.Header name={subject} avatar={avatarUri(subject)} email={claims.email ?? ''} role={ROLES[claims.role ?? 'member'] ?? 'Member'} />
              <UserMenu.Divider />
              <UserMenu.Item icon={<RailIcon name="account" size={18} />} label="Profile" onClick={() => go('account')} />
              {billing && <UserMenu.Item icon={<ExternalLink size={18} />} label="Billing" onClick={() => window.location.assign(billing)} />}
              {several && <UserMenu.Item icon={<RailIcon name="orgs" size={18} />} label="Switch organization" onClick={() => goToTab(go, 'account', 'organizations')} />}
              <UserMenu.Divider />
              <UserMenu.Logout icon={<LogOut size={18} />} label="Sign out" onClick={session.signOut} />
            </UserMenu>
          </Header.Actions>
        </Header>
      </AppShell.Navbar>
      {!phone && (
        <AppShell.Sidebar>
          <Sidebar activeItem={props.active}>{nav}</Sidebar>
        </AppShell.Sidebar>
      )}
      <AppShell.Main>
        <Box ref={props.mainRef} className="main ox-main">
          {props.banner}
          {props.children}
        </Box>
        {phone && (
          <Drawer open={drawer} onClose={() => setDrawer(false)} anchor="left" className="menu-drawer"
            slotProps={{ paper: { sx: { width: 'min(300px, 86vw)' } } }}>
            <Box className="menu-head" sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, minHeight: 64, borderBottom: 1, borderColor: 'divider' }}>
              <Logo size={26} />
              <IconButton aria-label="Close the menu" onClick={() => setDrawer(false)}><X size={20} /></IconButton>
            </Box>
            <Sidebar activeItem={props.active} collapsed={false} width={300} sx={{ width: '100%', borderRight: 0 }}>{nav}</Sidebar>
          </Drawer>
        )}
      </AppShell.Main>
    </AppShell>
  );
}
