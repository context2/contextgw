// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { ActionIcon, Avatar, Badge, Button, Group, Menu, Popover, Stack, Text, Tooltip, UnstyledButton,
  useComputedColorScheme, useMantineColorScheme } from '@mantine/core';
import { type ReactNode, useEffect } from 'react';
import { type Health, session, useApi } from '../api';
import { BookOpen, LogOut, Moon, PanelLeftClose, PanelLeftOpen, Sun } from '../icons';
import { routeHref } from './context';
import { Logo } from './Logo';
import type { Tone } from './status';

export interface NavPage { id: string; label: string; icon: ReactNode; group: string }
export interface NavGroup { id: string; label: string }

export function Sidebar(props: {
  groups: NavGroup[]; pages: NavPage[]; active: string; collapsed: boolean; overlay: boolean;
  onGo: (page: string) => void; onToggle: () => void;
}) {
  const { collapsed } = props;
  const toggle = collapsed ? 'Expand sidebar' : 'Collapse sidebar';
  return (
    <div className="nav-slot">
      <aside className="nav" data-collapsed={collapsed || undefined} data-open={props.overlay || undefined}>
        <a className="nav-brand" href={routeHref('overview')} aria-label="CXT2 home">
          <Logo size={22} wordmark={!collapsed} />
        </a>
        <nav className="nav-scroll" aria-label="Console">
          {props.groups.map((group) => (
            <div key={group.id} role="group" aria-label={group.label || 'Home'}>
              {group.label && <div className="nav-heading">{group.label}</div>}
              {props.pages.filter((p) => p.group === group.id).map((p) => (
                <Tooltip key={p.id} label={p.label} position="right" disabled={!collapsed}>
                  <a href={routeHref(p.id)} className="nav-item" aria-current={props.active === p.id ? 'page' : undefined}
                    aria-label={collapsed ? p.label : undefined}
                    onClick={(e) => { e.preventDefault(); props.onGo(p.id); }}>
                    {p.icon}{!collapsed && p.label}
                  </a>
                </Tooltip>
              ))}
            </div>
          ))}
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

export function HealthPill() {
  const health = useApi<Health>('/health');
  useEffect(() => {
    const timer = setInterval(health.refresh, 30_000);
    return () => clearInterval(timer);
  }, []);
  const h = health.data;
  const tone: Tone = health.error ? 'danger' : !h ? 'neutral' : h.status === 'ok' ? 'success' : 'warning';
  const text = health.error ? 'Unreachable' : !h ? 'Checking' : h.status === 'ok' ? 'Operational' : 'Degraded';
  return (
    <Popover position="bottom-end" width={260}>
      <Popover.Target>
        <button type="button" className="health" aria-label={`Gateway status: ${text}`}>
          <i className={`dot tone-${tone}`} aria-hidden="true" />{text}
        </button>
      </Popover.Target>
      <Popover.Dropdown>
        <Text size="xs" c="dimmed" mb={8}>Gateway</Text>
        {health.error ? <Text size="sm">{health.error}</Text> : h && (
          <Stack gap={6}>
            <Group justify="space-between"><Text size="sm">Version</Text><Text size="sm" className="mono">{h.version}</Text></Group>
            {Object.entries(h.components).map(([name, state]) => (
              <Group key={name} justify="space-between"><Text size="sm" tt="capitalize">{name}</Text><Text size="sm">{String(state)}</Text></Group>
            ))}
          </Stack>
        )}
      </Popover.Dropdown>
    </Popover>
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
      <ActionIcon component="a" href="https://github.com/thev1ndu/cx/blob/main/docs/reference.md" target="_blank"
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
        <UnstyledButton aria-label="Account menu" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px', borderRadius: 6 }}>
          <Avatar size={26} radius="xl" color="lime" variant="filled">{subject.charAt(0).toUpperCase()}</Avatar>
          {!compact && <Text size="sm" maw={140} truncate>{subject}</Text>}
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
