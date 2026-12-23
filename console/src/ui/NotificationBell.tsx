// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The bell in the top bar: what the console has told you lately, newest first, with a way back to the page it was about.
import { ActionIcon, Button, Popover, Tooltip } from '@mantine/core';
import { session } from '../api';
import { useState } from 'react';
import { Bell, BellOff, CheckBold, ChevronRight, ClearAll, ExclamationMark, InfoMark, MarkAllRead, XBold } from '../icons';
import { type Notice, clearNotices, isToday, markAllRead, markRead, relative, useNotices } from './notices';

const GLYPH = { success: CheckBold, error: XBold, warning: ExclamationMark, info: InfoMark } as const;

function Row({ n, onOpen }: { n: Notice; onOpen: (n: Notice) => void }) {
  const Glyph = GLYPH[n.kind];
  return (
    <li>
      <button type="button" className="notice-row" data-kind={n.kind} data-unread={!n.read || undefined} onClick={() => onOpen(n)}>
        <span className="toast-ind" aria-hidden="true"><Glyph size={12} /></span>
        <span className="notice-main">
          <span className="notice-line">
            <span className="notice-title">{n.title ?? n.text}</span>
            {!n.read && <span className="notice-unread" role="img" aria-label="Unread" />}
          </span>
          {n.title && <span className="notice-text">{n.text}</span>}
          <span className="notice-foot">
            {n.topic && <span>{n.topic}</span>}
            <time dateTime={new Date(n.at).toISOString()}>{relative(n.at)}</time>
          </span>
        </span>
        {n.page && <ChevronRight className="notice-go" size={14} aria-hidden="true" />}
      </button>
    </li>
  );
}

function Group({ label, items, onOpen }: { label: string; items: Notice[]; onOpen: (n: Notice) => void }) {
  if (!items.length) return null;
  return (
    <section>
      <h3 className="notice-group">{label}</h3>
      <ul className="notice-list">{items.map((n) => <Row key={n.id} n={n} onOpen={onOpen} />)}</ul>
    </section>
  );
}

export function NotificationBell({ onGo }: { onGo: (page: string, id?: string) => void }) {
  const [open, setOpen] = useState(false);
  const [show, setShow] = useState<'all' | 'unread'>('all');
  const all = useNotices();
  const unread = all.filter((n) => !n.read).length;
  const shown = show === 'unread' ? all.filter((n) => !n.read) : all;
  const choose = (n: Notice) => {
    markRead(n.id);
    if (n.page) { setOpen(false); onGo(n.page, n.pageId); }
  };
  return (
    <Popover opened={open} onChange={setOpen} position="bottom-end" width={400} offset={8} withinPortal trapFocus={false}
      classNames={{ dropdown: 'notice-pop' }}>
      <Popover.Target>
        <Tooltip label="Notifications" disabled={open}>
          <ActionIcon aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} aria-haspopup="dialog" aria-expanded={open}
            className="bell" onClick={() => setOpen((o) => !o)}>
            <Bell size={18} />
            {unread > 0 && <span className="bell-dot" aria-hidden="true" />}
          </ActionIcon>
        </Tooltip>
      </Popover.Target>
      <Popover.Dropdown role="dialog" aria-label="Notifications">
        <header className="notice-head">
          <h2>Notifications</h2>
          <span className="notice-tools">
            <Tooltip label="Mark all as read"><ActionIcon aria-label="Mark all as read" disabled={!unread} onClick={markAllRead}><MarkAllRead size={16} /></ActionIcon></Tooltip>
            <Tooltip label="Clear all"><ActionIcon aria-label="Clear all notifications" disabled={!all.length} onClick={clearNotices}><ClearAll size={16} /></ActionIcon></Tooltip>
          </span>
        </header>
        <div className="notice-tabs" role="tablist" aria-label="Show">
          {(['all', 'unread'] as const).map((v) => (
            <button key={v} type="button" role="tab" aria-selected={show === v} onClick={() => setShow(v)}>
              {v === 'all' ? 'All' : 'Unread'}{v === 'unread' && unread > 0 && <span className="notice-count">{unread}</span>}
            </button>
          ))}
        </div>
        <div className="notice-scroll">
          {shown.length ? (
            <>
              <Group label="Today" items={shown.filter((n) => isToday(n.at))} onOpen={choose} />
              <Group label="Earlier" items={shown.filter((n) => !isToday(n.at))} onOpen={choose} />
            </>
          ) : (
            <div className="empty notice-empty">
              <div className="empty-icon" aria-hidden="true"><BellOff size={26} /></div>
              <h3>{show === 'unread' ? 'All caught up' : 'No notifications yet'}</h3>
              <p>{show === 'unread' ? 'Nothing left to read.' : 'Account updates appear here.'}</p>
              {show !== 'unread' && session.can('audit:read') && <Button variant="default" size="xs" mt={8} onClick={() => onGo('audit')}>View activity</Button>}
            </div>
          )}
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}
