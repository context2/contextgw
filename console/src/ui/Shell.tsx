// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { ActionIcon, Badge, Drawer, Group, Menu, Text, Tooltip, UnstyledButton,
  useComputedColorScheme, useMantineColorScheme } from '@mantine/core';
import { type MouseEvent, type ReactNode, useRef, useState } from 'react';
import { session } from '../api';
import { BookOpen, ChevronDown, LogOut, Menu2, Moon, PanelLeftClose, Sun, X } from '../icons';
import { DOCS_URL, routeHref } from './context';
import { Logo } from './Logo';
import { Orb } from './Orb';
import { RailGradient, RailIcon, hasRailIcon } from './RailIcon';

interface NavPage { id: string; label: string; icon: ReactNode; group: string }
interface NavGroup { id: string; label: string }

// An icon rail: names appear on hover. Marketplace and System sit at the foot; the seldom-used system pages share a flyout.
const FOLDED = ['models', 'runtime', 'settings'];
const FOOT = 'marketplace';
const WIDE = 'cx-menu-open';

export function Sidebar(props: { groups: NavGroup[]; pages: NavPage[]; active: string; onGo: (page: string) => void }) {
  const [open, setOpen] = useState(false);  // closed here: a handled link click would leave the flyout open
  const chosen = useRef(0);
  const [wide, setWide] = useState(() => localStorage.getItem(WIDE) === '1');  // the rail, or the full menu beside the page
  const toggle = () => setWide((now) => {
    localStorage.setItem(WIDE, now ? '0' : '1');
    return !now;
  });
  const link = (p: NavPage) => (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey) return;  // open in a new tab as usual
    e.preventDefault();
    setOpen(false);
    chosen.current = Date.now();
    props.onGo(p.id);
  };
  const item = (p: NavPage) => (
    <Tooltip key={p.id} label={p.label} position="right" offset={10} openDelay={80}>
      <a href={routeHref(p.id)} className="rail-item" aria-label={p.label} aria-current={props.active === p.id ? 'page' : undefined} onClick={link(p)}>
        <RailIcon name={p.id} />
      </a>
    </Tooltip>
  );
  if (wide) {
    return (
      <nav className="rail-full" aria-label="Console">
        <RailGradient />
        <div className="rail-full-head">
          <span>Menu</span>
          <Tooltip label="Collapse the menu" position="right" openDelay={80}>
            <ActionIcon variant="subtle" color="gray" aria-label="Collapse the menu" aria-expanded onClick={toggle}><PanelLeftClose size={18} /></ActionIcon>
          </Tooltip>
        </div>
        {props.groups.map((g) => (
          <div key={g.id} role="group" aria-label={g.label || 'Home'} className="menu-group">
            {g.label && <h3>{g.label}</h3>}
            {props.pages.filter((p) => p.group === g.id).map((p) => (
              <a key={p.id} href={routeHref(p.id)} className="menu-item" aria-current={props.active === p.id ? 'page' : undefined} onClick={link(p)}>
                {hasRailIcon(p.id) ? <RailIcon name={p.id} /> : p.icon}{p.label}
              </a>
            ))}
          </div>
        ))}
      </nav>
    );
  }
  return (
    <nav className="rail" aria-label="Console">
      <RailGradient />
      <div className="rail-group">
        <Tooltip label="Expand the menu" position="right" offset={10} openDelay={80}>
          <button type="button" className="rail-item" aria-label="Expand the menu" aria-expanded={false} onClick={toggle}><Menu2 size={20} /></button>
        </Tooltip>
      </div>
      {props.groups.map((g) => {
        const pages = props.pages.filter((p) => p.group === g.id && p.id !== FOOT && !FOLDED.includes(p.id));
        return pages.length > 0 && <div key={g.id} className="rail-group" role="group" aria-label={g.label || 'Home'}>{pages.map(item)}</div>;
      })}
      <div className="rail-group rail-foot">
        {props.pages.filter((p) => p.id === FOOT).map(item)}
        {/* a page change under a still pointer must not reopen the flyout it was chosen from */}
        <Menu opened={open} onChange={(on) => { if (!on || Date.now() - chosen.current > 500) setOpen(on); }} trigger="click-hover"
          position="right-end" offset={10} width={200} openDelay={60} closeDelay={140}>
          <Menu.Target>
            <button type="button" className="rail-item" aria-label="System" data-current={FOLDED.includes(props.active) || undefined}>
              <RailIcon name="system" />
            </button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>System</Menu.Label>
            {props.pages.filter((p) => FOLDED.includes(p.id)).map((p) => (
              <Menu.Item key={p.id} component="a" href={routeHref(p.id)} leftSection={p.icon} onClick={link(p)}
                className="rail-page" aria-current={props.active === p.id ? 'page' : undefined}>
                {p.label}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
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
