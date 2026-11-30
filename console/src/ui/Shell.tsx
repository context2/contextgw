// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Avatar, Button, Dropdown, Popover, Tag, Tooltip } from '@arco-design/web-react';
import { type ReactNode, useEffect } from 'react';
import { type Health, session, useApi } from '../api';
import { BookOpen, LogOut, PanelLeftClose, PanelLeftOpen } from '../icons';
import { ACCENT, Logo } from '../ui';
import type { Tone } from './status';

export interface NavPage { id: string; label: string; icon: ReactNode; group: string }
export interface NavGroup { id: string; label: string }

export function Sidebar(props: {
  groups: NavGroup[]; pages: NavPage[]; active: string; collapsed: boolean; overlay: boolean;
  onGo: (page: string) => void; onToggle: () => void;
}) {
  const { collapsed } = props;
  const label = collapsed ? 'Expand menu' : 'Collapse menu';
  return (
    <div className="cx-side-slot">
      <aside className={`cx-side${collapsed ? ' cx-side-collapsed' : ''}${props.overlay ? ' cx-side-open' : ''}`}>
        <a className="cx-side-brand" href="#/overview" aria-label="CXT2 home">
          <Logo size={18} color="#fff" />
        </a>
        <nav className="cx-side-nav" aria-label="Console">
          {props.groups.map((group) => (
            <div key={group.id} className="cx-side-group" role="group" aria-label={group.label || 'Home'}>
              {group.label && !collapsed && <h2 className="cx-side-heading">{group.label}</h2>}
              {group.label && collapsed && <div className="cx-side-divider" role="separator" />}
              {props.pages.filter((p) => p.group === group.id).map((p) => {
                const link = (
                  <a key={p.id} href={`#/${p.id}`} className={`cx-side-item${props.active === p.id ? ' cx-side-active' : ''}`}
                    aria-current={props.active === p.id ? 'page' : undefined} aria-label={collapsed ? p.label : undefined}
                    onClick={(e) => { e.preventDefault(); props.onGo(p.id); }}>
                    {p.icon}{!collapsed && p.label}
                  </a>
                );
                return collapsed ? <Tooltip key={p.id} content={p.label} position="right" mini>{link}</Tooltip> : link;
              })}
            </div>
          ))}
        </nav>
        <div className="cx-side-foot">
          <Tooltip content={label} position="right" disabled={!collapsed} mini>
            <button type="button" className="cx-side-item" aria-label={label} aria-expanded={!collapsed} onClick={props.onToggle}>
              {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}{!collapsed && 'Collapse'}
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
    <Popover trigger="click" position="bl" title="Gateway status" content={(
      <div style={{ minWidth: 220, display: 'grid', gap: 8, fontSize: 13 }}>
        {health.error ? <span>{health.error}</span> : h && (
          <>
            <span>Version <b className="cx-mono">{h.version}</b></span>
            {Object.entries(h.components).map(([name, state]) => <span key={name}>{name}: <b>{String(state)}</b></span>)}
          </>
        )}
      </div>
    )}>
      <button type="button" className={`cx-pill cx-tone-${tone}`} aria-label={`Gateway status: ${text}`}>
        <i aria-hidden="true" />{text}
      </button>
    </Popover>
  );
}

export function DocsLink({ compact }: { compact: boolean }) {
  return (
    <Tooltip content="Documentation">
      <Button type="text" href="https://github.com/thev1ndu/cx/blob/main/docs/reference.md" target="_blank" rel="noreferrer"
        aria-label="Documentation" icon={<BookOpen size={18} />} style={{ color: 'var(--color-text-2)' }}>
        {!compact && 'Docs'}
      </Button>
    </Tooltip>
  );
}

export function AccountMenu({ compact }: { compact: boolean }) {
  const claims = session.claims();
  const subject = claims.sub ?? 'Administrator';
  const groups = [...(claims.groups ?? []), ...(claims.roles ?? [])];
  return (
    <Dropdown position="br" trigger="click" droplist={
      <div className="cx-account arco-dropdown-menu" style={{ background: 'var(--color-bg-popup)' }}>
        <div style={{ fontWeight: 600, wordBreak: 'break-all' }}>{subject}</div>
        {claims.act?.sub && <div className="cx-muted">Acting for {claims.act.sub}</div>}
        <div className="cx-account-groups">
          {groups.length ? groups.map((g) => <Tag key={g} size="small" bordered>{g}</Tag>) : <span className="cx-muted">No groups</span>}
        </div>
        <Button long type="outline" size="small" icon={<LogOut size={14} />} style={{ marginTop: 16 }} onClick={session.signOut}>
          Sign out
        </Button>
      </div>
    }>
      <Button type="text" aria-label="Account menu" style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--color-text-1)' }}>
        <Avatar size={28} style={{ backgroundColor: ACCENT }}>{subject.charAt(0).toUpperCase()}</Avatar>
        {!compact && <span style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis' }}>{subject}</span>}
      </Button>
    </Dropdown>
  );
}
