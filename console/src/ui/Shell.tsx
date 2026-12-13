// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { ActionIcon, Badge, Drawer, Group, Menu, Text, Tooltip, UnstyledButton,
  useComputedColorScheme, useMantineColorScheme } from '@mantine/core';
import { type MouseEvent, type ReactNode, useEffect, useState } from 'react';
import { orgChoice, session, useApi } from '../api';
import { Buildings, Check, ChevronDown, LogOut, Menu2, Plus, X } from '../icons';
import { DOCS_URL, routeHref } from './context';
import { Logo } from './Logo';
import { Orb } from './Orb';
import { RailIcon } from './RailIcon';

interface NavPage { id: string; label: string; icon: ReactNode; group: string }
interface NavGroup { id: string; label: string }

// Top-level pages stand alone; each section opens and closes. Collapsed, the rail is one column of icons.
const OPEN = 'contextgw-menu-sections';
const WIDE = 'contextgw-menu-open';
const SECTION_ICON: Record<string, string> = { knowledge: 'spaces', agents: 'agents', people: 'users', security: 'guardrails', observe: 'traces', system: 'runtime' };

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

export function Sidebar(props: { groups: NavGroup[]; pages: NavPage[]; active: string; wide: boolean; onGo: (page: string) => void }) {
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
    <nav className="rail" data-wide={props.wide || undefined} aria-label="Console">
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
    </nav>
  );
}

// On a small screen the rail is a hamburger menu: one drawer with every section and its pages.
export function MobileMenu(props: { groups: NavGroup[]; pages: NavPage[]; active: string; onGo: (page: string) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <ActionIcon className="menu-button" variant="default" aria-label="Open the menu" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Menu2 size={20} />
      </ActionIcon>
      <Drawer opened={open} onClose={() => setOpen(false)} position="left" size="min(320px, 88vw)" padding={0} withCloseButton={false}
        classNames={{ content: 'menu-drawer' }}>
        <nav aria-label="Console">
          <div className="menu-head"><Logo size={24} /><ActionIcon variant="subtle" aria-label="Close the menu" onClick={() => setOpen(false)}><X size={18} /></ActionIcon></div>
          {props.groups.map((g) => (
            <div key={g.id} role="group" aria-label={g.label || 'Home'} className="menu-group">
              {g.label && <h3>{g.label}</h3>}
              {props.pages.filter((p) => p.group === g.id).map((p) => (
                <a key={p.id} href={routeHref(p.id)} className="menu-item" aria-current={props.active === p.id ? 'page' : undefined}
                  onClick={(e) => { e.preventDefault(); setOpen(false); props.onGo(p.id); }}>
                  {p.icon}{p.label}
                </a>
              ))}
            </div>
          ))}
        </nav>
      </Drawer>
    </>
  );
}

interface OrgRow { org_id: string; name: string; spaces: number; default: boolean }

export function OrgSwitcher({ onManage }: { onManage: (id?: string) => void }) {
  const view = useApi<{ orgs: OrgRow[]; default_org: string }>('/admin/console/orgs');
  const current = orgChoice.get();
  const orgs = view.data?.orgs ?? [];
  const home = view.data?.default_org;
  useEffect(() => {
    if (!home || localStorage.getItem('contextgw.console.org') !== null) return;
    if (home === current) localStorage.setItem('contextgw.console.org', home);
    else orgChoice.set(home);
  }, [home, current]);
  const name = current ? orgs.find((o) => o.org_id === current)?.name ?? current : 'All organizations';
  return (
    <Menu width={260} position="bottom-start">
      <Menu.Target>
        <UnstyledButton className="org-switch" aria-label="Switch organization">
          <span className="org-label">Organization</span>
          <span className="org-name"><Buildings size={16} />{name}<ChevronDown size={14} /></span>
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        {orgs.map((o) => (
          <Menu.Item key={o.org_id} rightSection={current === o.org_id ? <Check size={14} /> : null}
            onClick={() => current !== o.org_id && orgChoice.set(o.org_id)}>
            {o.name}
          </Menu.Item>
        ))}
        <Menu.Item rightSection={current === '' ? <Check size={14} /> : null} onClick={() => current !== '' && orgChoice.set('')}>
          All organizations
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item leftSection={<Plus size={14} />} onClick={() => onManage('new')}>New organization</Menu.Item>
        <Menu.Item leftSection={<Buildings size={14} />} onClick={() => onManage()}>Organizations</Menu.Item>
      </Menu.Dropdown>
    </Menu>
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

const ROLES: Record<string, string> = { owner: 'Owner', admin: 'Admin', developer: 'Developer', member: 'Member', user: 'Member' };

export function AccountMenu({ compact }: { compact: boolean }) {
  const claims = session.claims();
  const subject = claims.sub ?? 'Administrator';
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
          {claims.act?.sub && <Text size="xs" c="dimmed">Acting for {claims.act.sub}</Text>}
          <Group gap={4} mt={8}><Badge color="gray">{role}</Badge></Group>
        </div>
        <Menu.Divider />
        <Menu.Item leftSection={<LogOut size={14} />} onClick={session.signOut}>Sign out</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
