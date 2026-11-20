// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Modal, Radio, Select, Skeleton, Table, Tag, Tooltip, Typography,
} from '@arco-design/web-react';
import type { TableColumnProps } from '@arco-design/web-react';
import { KeyRound, Plus, RefreshCw, Trash } from '../icons';
import { useState } from 'react';
import { api, session, useApi } from '../api';
import { CodeBlock, IconTile, ListShell, relativeTime, useGo, useListing, useNotice } from '../ui';

type Status = 'active' | 'expired' | 'revoked';
interface Issued {
  id: string; subject: string; groups: string[]; act: string | null; issued_at: number; expires_at: number;
  revoked_at: number | null; renews: string | null; status: Status;
}
interface Made { token: string; id: string; subject: string; expires_in: number }

const LIFETIMES = [{ hours: 1, label: '1 hour' }, { hours: 24, label: '1 day' }, { hours: 168, label: '7 days' },
  { hours: 720, label: '30 days' }];
const STATUS: Record<Status, { label: string; color?: string }> = {
  active: { label: 'Active', color: 'green' }, expired: { label: 'Expired' }, revoked: { label: 'Revoked', color: 'red' },
};
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
const muted = { fontSize: 12, color: 'var(--color-text-3)' } as const;

function currentId(): string | null {
  try {
    const payload = session.token().split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)).jti ?? null;
  } catch {
    return null;
  }
}

export function TokensSection() {
  const view = useApi<{ managed: boolean; tokens: Issued[] }>('/admin/console/tokens');
  const { notify, element } = useNotice();
  const go = useGo();
  const [self, setSelf] = useState(currentId);
  const [status, setStatus] = useState<'all' | Status>('active');
  const [revoking, setRevoking] = useState<Issued | null>(null);
  const [renewing, setRenewing] = useState<Issued | null>(null);
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);

  const all = view.data?.tokens ?? [];
  const shown = all.filter((t) => status === 'all' || t.status === status);
  const list = useListing(shown, {
    search: (t) => [t.subject, t.act, ...t.groups],
    sorts: { subject: (t) => t.subject.toLowerCase(), issued_at: (t) => t.issued_at, expires_at: (t) => t.expires_at },
    sort: ['issued_at', 'desc'],
  });
  const count = (s: Status) => all.filter((t) => t.status === s).length;

  const revoke = async (t: Issued) => {
    setBusy(true);
    const done = await notify(api(`/admin/console/tokens/${t.id}/revoke`, 'POST'), `Revoked the token for ${t.subject}`);
    setBusy(false);
    setRevoking(null);
    if (done && t.id === self) session.signOut();
    else view.reload();
  };
  const renew = async (t: Issued) => {
    setBusy(true);
    const fresh = await notify(api<Made>(`/admin/console/tokens/${t.id}/renew`, 'POST', { ttl_hours: hours }),
      `Renewed the token for ${t.subject}`);
    setBusy(false);
    setRenewing(null);
    if (fresh) {
      setMade(fresh);
      if (t.id === self) {
        session.signIn(fresh.token);
        setSelf(fresh.id);
      }
      view.reload();
    }
  };

  const columns: TableColumnProps<Issued>[] = [
    {
      title: 'Agent', dataIndex: 'subject', ...list.sortable('subject'),
      render: (_: unknown, t: Issued) => (
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, color: 'var(--color-text-1)' }}>{t.subject}</span>
            {t.id === self && <Tag size="small" color="orange">This session</Tag>}
          </div>
          <div style={{ ...muted, display: 'flex', alignItems: 'center', gap: 8 }}>
            {t.act ? `Acts for ${t.act}` : 'Acts on its own'}
            {t.renews && <Tag size="small" bordered>Renewed</Tag>}
          </div>
        </div>
      ),
    },
    {
      title: 'Groups', dataIndex: 'groups',
      render: (_: unknown, t: Issued) => (t.groups.length
        ? <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>{t.groups.map((g) => <Tag key={g} size="small" bordered>{g}</Tag>)}</div>
        : <span style={muted}>None</span>),
    },
    {
      title: 'Status', dataIndex: 'status', width: 110,
      render: (_: unknown, t: Issued) => <Tag size="small" color={STATUS[t.status].color} bordered>{STATUS[t.status].label}</Tag>,
    },
    {
      title: 'Issued', dataIndex: 'issued_at', width: 140, ...list.sortable('issued_at'),
      render: (_: unknown, t: Issued) => <Tooltip content={new Date(t.issued_at * 1000).toLocaleString()}><span>{relativeTime(iso(t.issued_at))}</span></Tooltip>,
    },
    {
      title: 'Expires', dataIndex: 'expires_at', width: 140, ...list.sortable('expires_at'),
      render: (_: unknown, t: Issued) => (
        <Tooltip content={new Date(t.expires_at * 1000).toLocaleString()}>
          <span style={t.status === 'active' ? undefined : muted}>
            {t.status === 'revoked' ? '—' : relativeTime(iso(t.expires_at))}
          </span>
        </Tooltip>
      ),
    },
    {
      title: '', dataIndex: 'actions', width: 220, align: 'right',
      render: (_: unknown, t: Issued) => t.status !== 'revoked' && (
        <div className="cx-actions" style={{ justifyContent: 'flex-end', gap: 4, flexWrap: 'nowrap' }}>
          <Button size="small" type="text" icon={<RefreshCw size={14} />} onClick={() => { setHours(24); setRenewing(t); }}>
            Renew
          </Button>
          <Button size="small" type="text" status="danger" icon={<Trash size={14} />} onClick={() => setRevoking(t)}>
            Revoke
          </Button>
        </div>
      ),
    },
  ];

  return (
    <Card bordered bodyStyle={{ padding: 0 }}>
      <div className="cx-layer-head">
        <IconTile size={44}><KeyRound size={22} /></IconTile>
        <div style={{ flex: 1, minWidth: 220 }}>
          <Typography.Title heading={6} style={{ margin: 0 }}>Tokens</Typography.Title>
          <Typography.Text type="secondary">
            Every token issued with this gateway's key set. A revoked token is refused from its next request.
          </Typography.Text>
        </div>
        <Button type="primary" icon={<Plus size={16} />} onClick={() => go('connect')}>Issue token</Button>
      </div>
      <div style={{ padding: '0 24px 24px' }}>
        {view.error ? <Alert type="error" content={view.error} />
          : !view.data ? <Skeleton animation text={{ rows: 4 }} />
            : !view.data.managed ? (
              <Alert type="info" content="This gateway verifies tokens from your identity provider, so list, renew and revoke them there." />
            ) : (
              <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }}
                search={list.search} onSearch={list.setSearch} placeholder="Search agents, users or groups"
                empty={{ illustration: <KeyRound size={48} />, title: 'No tokens issued yet',
                  description: 'Tokens issued on the Connect page or with cx token appear here.',
                  action: <Button type="primary" onClick={() => go('connect')}>Issue a token</Button> }}
                toolbar={(
                  <Radio.Group type="button" value={status} onChange={(v: 'all' | Status) => setStatus(v)} aria-label="Status">
                    <Radio value="active">Active ({count('active')})</Radio>
                    <Radio value="expired">Expired ({count('expired')})</Radio>
                    <Radio value="revoked">Revoked ({count('revoked')})</Radio>
                    <Radio value="all">All ({all.length})</Radio>
                  </Radio.Group>
                )}>
                <Table rowKey="id" columns={columns} {...list.tableProps} border={false}
                  noDataElement={<span style={muted}>No {status === 'all' ? '' : `${status} `}tokens.</span>} />
              </ListShell>
            )}
      </div>

      <Modal visible={!!revoking} title="Revoke this token?" onCancel={() => setRevoking(null)}
        style={{ width: 460, maxWidth: 'calc(100vw - 32px)' }}
        footer={(
          <>
            <Button type="secondary" onClick={() => setRevoking(null)}>Cancel</Button>
            <Button type="primary" status="danger" loading={busy} onClick={() => revoking && revoke(revoking)}>Revoke</Button>
          </>
        )}>
        <Typography.Paragraph type="secondary" style={{ margin: 0 }}>
          {revoking?.subject} can no longer call the gateway with it. This cannot be undone.
          {revoking?.id === self && ' It is the token this console is signed in with, so you will be signed out.'}
        </Typography.Paragraph>
      </Modal>

      <Modal visible={!!renewing} title={`Renew the token for ${renewing?.subject ?? ''}`} onCancel={() => setRenewing(null)}
        style={{ width: 480, maxWidth: 'calc(100vw - 32px)' }}
        footer={(
          <>
            <Button type="secondary" onClick={() => setRenewing(null)}>Cancel</Button>
            <Button type="primary" loading={busy} onClick={() => renewing && renew(renewing)}>Renew</Button>
          </>
        )}>
        <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
          A new token with the same agent, user and groups is issued, and this one is revoked. To change its groups,
          issue a new token on the Connect page and revoke this one.
        </Typography.Paragraph>
        <div style={{ fontWeight: 500, marginBottom: 8 }}>Valid for</div>
        <Select value={hours} onChange={(v: number) => setHours(v)} aria-label="Valid for">
          {LIFETIMES.map((l) => <Select.Option key={l.hours} value={l.hours}>{l.label}</Select.Option>)}
        </Select>
      </Modal>

      <Modal visible={!!made} title="Copy the new token" onCancel={() => setMade(null)}
        style={{ width: 560, maxWidth: 'calc(100vw - 32px)' }}
        footer={<Button type="primary" onClick={() => setMade(null)}>Done</Button>}>
        <Alert type="warning" style={{ marginBottom: 16 }}
          content="This is the only time the token is shown. Give it to the agent now; the old token no longer works." />
        {made && <CodeBlock code={made.token} style={{ wordBreak: 'break-all' }} />}
      </Modal>
      {element}
    </Card>
  );
}
