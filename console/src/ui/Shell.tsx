// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { ActionIcon, Badge, Drawer, Group, Menu, Text, Tooltip, UnstyledButton,
  useComputedColorScheme, useMantineColorScheme } from '@mantine/core';
import { type MouseEvent, type ReactNode, useEffect, useState } from 'react';
import { api, orgChoice, session, useApi } from '../api';
import { Buildings, Check, ChevronDown, LogOut, Menu2, ChevronLeft, ChevronRight, Plus, X } from '../icons';
import { DOCS_URL, routeHref } from './context';
import { Logo } from './Logo';
import { Orb } from './Orb';
import { RailIcon } from './RailIcon';

interface NavPage { id: string; label: string; icon: ReactNode; group: string }
interface NavGroup { id: string; label: string }

// One list, collapsed to icons or opened with names. Both keep every row in the same place; only the width changes.
const WIDE = 'contextgw-menu-open';

export function Sidebar(props: { groups: NavGroup[]; pages: NavPage[]; active: string; onGo: (page: string) => void }) {
  const [wide, setWide] = useState(() => localStorage.getItem(WIDE) === '1');
  const toggle = () => setWide((now) => {
    localStorage.setItem(WIDE, now ? '0' : '1');
    return !now;
  });
  const link = (p: NavPage) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey) return;  // open in a new tab as usual
    e.preventDefault();
    props.onGo(p.id);
  };
  const action = wide ? 'Collapse the menu' : 'Expand the menu';
  return (
    <nav className="rail" data-wide={wide || undefined} aria-label="Console">
      <div className="rail-list">
        {props.groups.map((g) => (
          <div key={g.id} className="rail-group" role="group" aria-label={g.label || 'Home'}>
            {g.label && <h3 className="rail-heading"><span>{g.label}</span></h3>}
            {props.pages.filter((p) => p.group === g.id).map((p) => (
              <Tooltip key={p.id} label={p.label} position="right" offset={10} openDelay={80} disabled={wide}>
                <a href={routeHref(p.id)} className="rail-item" aria-label={p.label} aria-current={props.active === p.id ? 'page' : undefined} onClick={link(p)}>
                  {p.icon}<span>{p.label}</span>
                </a>
              </Tooltip>
            ))}
          </div>
        ))}
      </div>
      <Tooltip label={action} position="right" offset={10} openDelay={80} disabled={wide}>
        <button type="button" className="rail-item rail-toggle" aria-label={action} aria-expanded={wide} onClick={toggle}>
          {wide ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}<span>Collapse</span>
        </button>
      </Tooltip>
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

const hue = (text: string) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261) % 360;

export function OrgMark({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <span className="org-mark" aria-hidden="true" style={{ width: size, height: size, background: `hsl(${hue(name)} 62% 46%)` }}>
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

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
  const makeDefault = async () => {
    await api(`/admin/console/orgs/${current}/default`, 'PUT');
    view.reload();
  };
  return (
    <Menu width={248} position="bottom-start" offset={6}>
      <Menu.Target>
        <UnstyledButton className="org-switch" aria-label={`Organization: ${name}. Switch organization`}>
          {current ? <OrgMark name={name} /> : <Buildings size={16} />}
          <span className="org-name">{name}</span>
          <ChevronDown size={12} />
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>Switch organization</Menu.Label>
        {orgs.map((o) => (
          <Menu.Item key={o.org_id} leftSection={<OrgMark name={o.name} size={18} />}
            rightSection={<Group gap={6} wrap="nowrap">{o.default && <Badge color="gray" size="xs">Default</Badge>}{current === o.org_id && <Check size={14} />}</Group>}
            onClick={() => current !== o.org_id && orgChoice.set(o.org_id)}>
            {o.name}
          </Menu.Item>
        ))}
        <Menu.Item leftSection={<Buildings size={16} />} rightSection={current === '' ? <Check size={14} /> : null}
          onClick={() => current !== '' && orgChoice.set('')}>
          All organizations
        </Menu.Item>
        <Menu.Divider />
        {current && current !== home && <Menu.Item onClick={makeDefault}>Make {name} the default</Menu.Item>}
        <Menu.Item leftSection={<Plus size={14} />} onClick={() => onManage('new')}>New organization</Menu.Item>
        <Menu.Item onClick={() => onManage()}>Manage organizations</Menu.Item>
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

export function AccountMenu({ compact }: { compact: boolean }) {
  const claims = session.claims();
  const subject = claims.sub ?? 'Administrator';
  const groups = [...(claims.groups ?? []), ...(claims.roles ?? [])];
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
          <Group gap={4} mt={8}>
            {groups.length ? groups.map((g) => <Badge key={g} color="gray">{g}</Badge>) : <Text size="xs" c="dimmed">No groups</Text>}
          </Group>
        </div>
        <Menu.Divider />
        <Menu.Item leftSection={<LogOut size={14} />} onClick={session.signOut}>Sign out</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
