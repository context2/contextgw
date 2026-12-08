// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { ActionIcon, Badge, Button, Group, Menu, Text, Tooltip, UnstyledButton,
  useComputedColorScheme, useMantineColorScheme } from '@mantine/core';
import { type ReactNode, useState } from 'react';
import { session } from '../api';
import { BookOpen, ChevronDown, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Sun } from '../icons';
import { DOCS_URL, routeHref } from './context';
import { Logo } from './Logo';
import { Orb } from './Orb';

interface NavPage { id: string; label: string; icon: ReactNode; group: string }
interface NavGroup { id: string; label: string }
const CLOSED = 'cx-nav-closed';

export function Sidebar(props: {
  groups: NavGroup[]; pages: NavPage[]; active: string; collapsed: boolean; overlay: boolean;
  onGo: (page: string) => void; onToggle: () => void;
}) {
  const { collapsed } = props;
  const toggle = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
  const [closed, setClosed] = useState<string[]>(() => JSON.parse(localStorage.getItem(CLOSED) ?? '[]'));
  const flip = (id: string) => setClosed((now) => {
    const next = now.includes(id) ? now.filter((g) => g !== id) : [...now, id];
    localStorage.setItem(CLOSED, JSON.stringify(next));
    return next;
  });
  return (
    <div className="nav-slot">
      <aside className="nav" data-collapsed={collapsed || undefined} data-open={props.overlay || undefined}>
        <nav className="nav-scroll" aria-label="Console">
          {props.groups.map((group) => {
            const pages = props.pages.filter((p) => p.group === group.id);
            // The group holding the open page never hides it
            const shut = !collapsed && closed.includes(group.id) && !pages.some((p) => p.id === props.active);
            return (
              <div key={group.id} role="group" aria-label={group.label || 'Home'} className="nav-group">
                {group.label && (collapsed ? <hr className="nav-rule" /> : (
                  <button type="button" className="nav-heading" aria-expanded={!shut} onClick={() => flip(group.id)}>
                    {group.label}<ChevronDown size={14} />
                  </button>
                ))}
                {!shut && pages.map((p) => (
                  <Tooltip key={p.id} label={p.label} position="right" disabled={!collapsed}>
                    <a href={routeHref(p.id)} className="nav-item" aria-current={props.active === p.id ? 'page' : undefined}
                      aria-label={collapsed ? p.label : undefined}
                      onClick={(e) => { e.preventDefault(); props.onGo(p.id); }}>
                      {p.icon}{!collapsed && p.label}
                    </a>
                  </Tooltip>
                ))}
              </div>
            );
          })}
        </nav>
        <div className="nav-foot">
          <Tooltip label={toggle} position="right" disabled={!collapsed}>
            <button type="button" className="nav-item" aria-label={toggle} aria-expanded={!collapsed} onClick={props.onToggle}>
              {collapsed ? <PanelLeftOpen size={16} /> : <PanelLeftClose size={16} />}{!collapsed && 'Collapse'}
            </button>
          </Tooltip>
        </div>
      </aside>
    </div>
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
        {scheme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
      </ActionIcon>
    </Tooltip>
  );
}

export function DocsLink() {
  return (
    <Tooltip label="Documentation">
      <ActionIcon component="a" href={DOCS_URL} target="_blank"
        rel="noreferrer" aria-label="Documentation">
        <BookOpen size={16} />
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

export function MenuButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="subtle" color="gray" px={6} aria-label="Open menu" onClick={onClick}><PanelLeftOpen size={16} /></Button>
  );
}
