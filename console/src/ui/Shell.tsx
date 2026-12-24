// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Alert, Anchor, Badge, Drawer, Group, Menu, Text, Tooltip, UnstyledButton,
  useComputedColorScheme, useMantineColorScheme } from '@mantine/core';
import { type MouseEvent, type ReactNode, useContext, useState } from 'react';
import { type Invitation, consoleCall, session, useApi } from '../api';
import { ChevronDown, ExternalLink, LogOut, Menu2, X } from '../icons';
import { useClaims } from '../live';
import { DOCS_URL, Navigation, routeHref } from './context';
import { notify } from '../ui';
import { Logo } from './Logo';
import { Orb } from './Orb';
import { goToTab } from './PageTabs';
import { RailIcon } from './RailIcon';

interface NavPage { id: string; label: string; icon: ReactNode; group: string }
interface NavGroup { id: string; label: string }

// Top-level pages stand alone; each section opens and closes. Collapsed, the rail is one column of icons.
const OPEN = 'contextgw-menu-sections';
const WIDE = 'contextgw-menu-open';
const SECTION_ICON: Record<string, string> = { knowledge: 'section-knowledge', agents: 'section-agents', security: 'section-security', controls: 'section-controls', observe: 'section-observe', system: 'section-system' };

export function useRail() {
  const [wide, setWide] = useState(() => localStorage.getItem(WIDE) !== '0');
  const toggle = () => setWide((now) => {
    localStorage.setItem(WIDE, now ? '0' : '1');
    return !now;
  });
  return { wide, toggle };
}

export function RailToggle({ wide, onToggle }: { wide: boolean; onToggle: () => void }) {
  const action = wide ? 'Collapse the menu' : 'Expand the menu';
  return (
    <ActionIcon className="rail-toggle" variant="subtle" aria-label={action} aria-expanded={wide} onClick={onToggle}>
      <Menu2 size={20} />
    </ActionIcon>
  );
}

interface NavProps { groups: NavGroup[]; pages: NavPage[]; active: string; wide: boolean; onGo: (page: string) => void }

// The sections and pages, one list for the desktop rail and the phone menu, so the two never drift apart
function NavItems(props: NavProps) {
  const [closed, setClosed] = useState<string[]>(() => JSON.parse(localStorage.getItem(OPEN) ?? '[]'));
  const toggle = (id: string) => setClosed((now) => {
    const next = now.includes(id) ? now.filter((g) => g !== id) : [...now, id];
    localStorage.setItem(OPEN, JSON.stringify(next));
    return next;
  });
  const link = (p: NavPage) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey) return;  // open in a new tab as usual
    e.preventDefault();
    props.onGo(p.id);
  };
  const item = (p: NavPage, child = false) => (
    <Tooltip key={p.id} label={p.label} position="right" offset={10} openDelay={80} disabled={props.wide}>
      <a href={routeHref(p.id)} className={child ? 'rail-item rail-child' : 'rail-item'} aria-label={p.label} aria-current={props.active === p.id ? 'page' : undefined} onClick={link(p)}>
        {p.icon}<span>{p.label}</span>
      </a>
    </Tooltip>
  );
  const shown = props.groups.map((g) => ({ g, pages: props.pages.filter((p) => p.group === g.id) })).filter((x) => x.pages.length > 0);
  return (
    <div className="rail-list">
      {shown.map(({ g, pages }) => {
        if (!g.label || !props.wide) return <div key={g.id} className={g.label ? 'rail-flat' : 'rail-top'}>{pages.map((p) => item(p))}</div>;
        const open = !closed.includes(g.id) || pages.some((p) => p.id === props.active);
        return (
          <div key={g.id} className="rail-section" role="group" aria-label={g.label}>
            <button type="button" className="rail-item rail-parent" aria-expanded={open} onClick={() => toggle(g.id)}>
              <RailIcon name={SECTION_ICON[g.id] ?? 'overview'} /><span>{g.label}</span>
              <ChevronDown size={14} className="rail-caret" />
            </button>
            {open && <div className="rail-children">{pages.map((p) => item(p, true))}</div>}
          </div>
        );
      })}
    </div>
  );
}

export function Sidebar(props: NavProps) {
  return (
    <nav className="rail" data-wide={props.wide || undefined} aria-label="Console">
      <NavItems {...props} />
    </nav>
  );
}

// On a small screen the rail is a hamburger menu: the same sections and pages as the desktop rail, in a drawer.
export function MobileMenu(props: Omit<NavProps, 'wide'>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ActionIcon className="menu-button" variant="default" aria-label="Open the menu" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Menu2 size={20} />
      </ActionIcon>
      <Drawer opened={open} onClose={() => setOpen(false)} position="left" size="min(320px, 88vw)" padding={0} withCloseButton={false}
        classNames={{ content: 'menu-drawer', body: 'menu-body' }}>
        <div className="menu-head"><Logo size={24} /><ActionIcon variant="subtle" aria-label="Close the menu" onClick={() => setOpen(false)}><X size={18} /></ActionIcon></div>
        <nav className="rail rail-mobile" data-wide aria-label="Console">
          <NavItems {...props} wide onGo={(page) => { setOpen(false); props.onGo(page); }} />
        </nav>
        <div className="menu-foot">
          <a className="rail-item" href={DOCS_URL} target="_blank" rel="noreferrer"><RailIcon name="docs" size={18} /><span>Documentation</span></a>
        </div>
      </Drawer>
    </>
  );
}

export function Brand() {
  return (
    <a className="brand" href={routeHref('overview')} aria-label="Context Gateway home">
      <Logo size={24} />
    </a>
  );
}

export function ThemeToggle() {
  const { setColorScheme } = useMantineColorScheme();
  const scheme = useComputedColorScheme('light');
  const label = scheme === 'dark' ? 'Use light theme' : 'Use dark theme';
  return (
    <Tooltip label={label}>
      <ActionIcon aria-label={label} onClick={() => setColorScheme(scheme === 'dark' ? 'light' : 'dark')}>
        <RailIcon name={scheme === 'dark' ? 'sun' : 'moon'} size={18} />
      </ActionIcon>
    </Tooltip>
  );
}

export function DocsLink() {
  return (
    <Tooltip label="Documentation">
      <ActionIcon component="a" href={DOCS_URL} target="_blank"
        rel="noreferrer" aria-label="Documentation">
        <RailIcon name="docs" size={18} />
      </ActionIcon>
    </Tooltip>
  );
}

const ROLES: Record<string, string> = { admin: 'Admin', developer: 'Developer', member: 'Member', user: 'Member', owner: 'Admin' };

export function AccountMenu({ compact }: { compact: boolean }) {
  const claims = session.claims();
  const go = useContext(Navigation);
  const billing = session.owns() ? claims.billing_url : null;
  const several = (claims.memberships ?? []).length > 1;
  const subject = claims.name || claims.email || claims.sub || 'Administrator';  // a person, not the provider's id
  const role = ROLES[claims.role ?? 'member'] ?? 'Member';
  return (
    <Menu width={240}>
      <Menu.Target>
        <UnstyledButton aria-label="Account menu" className="account">
          <Orb name={subject} />
          {!compact && <><Text size="sm" fw={600} maw={140} truncate>{subject}</Text><ChevronDown size={14} /></>}
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <div style={{ padding: '8px 12px' }}>
          <Text size="sm" fw={500} style={{ wordBreak: 'break-all' }}>{subject}</Text>
          {claims.name && claims.email && <Text size="xs" c="dimmed" style={{ wordBreak: 'break-all' }}>{claims.email}</Text>}
          {claims.act?.sub && <Text size="xs" c="dimmed">Acting for {claims.act.sub}</Text>}
          <Group gap={4} mt={8}><Badge color="gray">{role}</Badge></Group>
        </div>
        <Menu.Divider />
        <Menu.Item leftSection={<RailIcon name="account" size={14} />} onClick={() => go('account')}>Account</Menu.Item>
        {billing && <Menu.Item component="a" href={billing} leftSection={<ExternalLink size={14} />}>Billing</Menu.Item>}
        {several && <Menu.Item leftSection={<RailIcon name="orgs" size={14} />} onClick={() => goToTab(go, 'account', 'organizations')}>Switch organization</Menu.Item>}
        <Menu.Divider />
        <Menu.Item leftSection={<LogOut size={14} />} onClick={session.signOut}>Sign out</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}

// Shown on every page while someone has invitations to answer
export function InvitationBanner({ onGo }: { onGo: (page: string) => void }) {
  useClaims();  // shown again when an invitation arrives or is answered elsewhere
  const waiting = (session.claims().invitations ?? 0) > 0;
  const list = useApi<{ invitations: Invitation[] }>(waiting ? '/console/invitations' : null);
  const [gone, setGone] = useState<string[]>([]);
  const first = list.data?.invitations.find((i) => !gone.includes(i.org_id));
  if (!first) return null;
  const answer = async (verb: 'accept' | 'decline') => {
    if (await notify(consoleCall(`invitations/${verb}`, { org_id: first.org_id }), verb === 'accept' ? `Joined ${first.name}` : 'Declined')) {
      setGone((g) => [...g, first.org_id]);
      await session.load();
    }
  };
  return (
    <Alert variant="light" className="invite-banner" m="md" mb={0}>
      <Group gap={12} wrap="wrap">
        <Text size="sm">{first.invited_by ?? first.tenant_name ?? 'Someone'} invited you to {first.name}.</Text>
        <Anchor size="sm" fw={600} component="button" onClick={() => answer('accept')}>Accept</Anchor>
        <Anchor size="sm" component="button" onClick={() => answer('decline')}>Decline</Anchor>
        <Anchor size="sm" c="dimmed" component="button" onClick={() => goToTab(onGo, 'account', 'organizations')}>All invitations</Anchor>
      </Group>
    </Alert>
  );
}
