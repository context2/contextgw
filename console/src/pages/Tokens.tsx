// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Badge, Button, Group, SegmentedControl, Text } from '@mantine/core';
import { Plus, RefreshCw, Trash } from '../icons';
import { useState } from 'react';
import { api, session, useApi } from '../api';
import {
  type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, Grants, ListShell, Section, TimeAgo, notify, useGo,
  useListing,
} from '../ui';
import { RowMenu } from '../ui/RowMenu';
import { IdpBadge, Permissions, StatusBadge, type Tone } from '../ui/status';
import { Loading } from '../ui/Loading';
import { EXPIRING_SOON_HOURS, neverExpires } from '../ui/lifetimes';
import { useRenewToken } from '../ui/RenewToken';

type Status = 'active' | 'expired' | 'revoked';
interface Issued {
  id: string; subject: string; groups: string[]; act: string | null; issued_at: number; expires_at: number | null; scopes?: string[];
  revoked_at: number | null; renews: string | null; status: Status; source?: 'idp';
  last_used_at?: number | null; last_used_from?: string | null; rate?: number | null;
}

const STATUS: Record<Status, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'success' }, expired: { label: 'Expired', tone: 'neutral' }, revoked: { label: 'Revoked', tone: 'danger' },
};
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
const expiresSoon = (t: Issued) => t.status === 'active' && t.expires_at !== null && !neverExpires(t)
  && t.expires_at * 1000 - Date.now() < EXPIRING_SOON_HOURS * 3_600_000;

export function TokensSection() {
  const view = useApi<{ managed: boolean; tokens: Issued[]; identity_provider?: string | null }>('/admin/console/tokens');
  const go = useGo();
  const self = session.claims().jti ?? null;
  const renewal = useRenewToken(view.reload);
  const [status, setStatus] = useState<'all' | Status>('active');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);

  const all = view.data?.tokens ?? [];
  const shown = all.filter((t) => status === 'all' || t.status === status);
  const list = useListing(shown, {
    search: (t) => [t.subject, t.act, ...t.groups],
    sorts: { subject: (t) => t.subject.toLowerCase(), issued_at: (t) => t.issued_at, expires_at: (t) => t.expires_at ?? Infinity, last_used_at: (t) => t.last_used_at ?? 0 },
    sort: ['issued_at', 'desc'],
  });
  const count = (s: Status) => all.filter((t) => t.status === s).length;
  const soon = all.filter(expiresSoon);

  const revoke = (t: Issued) => setConfirm({
    title: 'Revoke token?', label: 'Revoke', danger: true,
    body: `${t.subject} can no longer call the gateway with it. This cannot be undone.${t.id === self ? ' This console uses it, so you will be signed out.' : ''}`,
    run: async () => {
      const done = await notify(api(`/admin/console/tokens/${t.id}/revoke`, 'POST'), `Revoked the token for ${t.subject}`);
      if (done && t.id === self) session.signOut();
      else view.reload();
    },
  });
  const columns: Column<Issued>[] = [
    {
      key: 'subject', title: 'Agent', sortable: true,
      render: (t) => (
        <div>
          <Group gap={6}>
            <Text size="sm" fw={500}>{t.subject}</Text>
            {t.id === self && <Badge variant="outline">You</Badge>}
            {t.renews && <Badge color="gray">Renewed</Badge>}
            {expiresSoon(t) && <Badge color="yellow">Expires soon</Badge>}
            {t.source === 'idp' && <IdpBadge name={view.data?.identity_provider} />}
          </Group>
          <Text size="xs" c="dimmed">{t.source === 'idp' ? `An agent at ${view.data?.identity_provider ?? 'your identity provider'}` : t.act ? `Acts for ${t.act}` : 'Acts on its own'}{t.rate ? `, ${t.rate} requests a minute` : ''}</Text>
        </div>
      ),
    },
    { key: 'groups', title: 'Groups', render: (t) => <Grants value={t.groups} empty="None" /> },
    { key: 'scopes', title: 'Permissions', render: (t) => <Permissions value={t.scopes ?? []} /> },
    { key: 'status', title: 'Status', render: (t) => <StatusBadge tone={STATUS[t.status].tone}>{STATUS[t.status].label}</StatusBadge> },
    { key: 'issued_at', title: 'Issued', sortable: true, render: (t) => <Text size="sm" c="dimmed" component="span"><TimeAgo iso={iso(t.issued_at)} /></Text> },
    {
      key: 'last_used_at', title: 'Last used', sortable: true,
      render: (t) => (t.source === 'idp' ? <Text size="sm" c="dimmed">—</Text> : t.last_used_at
        ? (
          <div>
            <Text size="sm" c="dimmed" component="span"><TimeAgo iso={iso(t.last_used_at)} /></Text>
            {t.last_used_from && <Text size="xs" c="dimmed" className="mono">{t.last_used_from}</Text>}
          </div>
        ) : <Text size="sm" c="dimmed">Never used</Text>),
    },
    {
      key: 'expires_at', title: 'Expires', sortable: true,
      render: (t) => (t.status === 'revoked' ? <Text size="sm" c="dimmed">—</Text>
        : t.expires_at === null ? <Text size="sm" c="dimmed">Set by your provider</Text>
          : neverExpires(t) ? <Text size="sm" c="dimmed">Never expires</Text>
          : <Text size="sm" c="dimmed" component="span"><TimeAgo iso={iso(t.expires_at)} /></Text>),
    },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 96,
      render: (t) => (
        <RowMenu label={`the token for ${t.subject}`} actions={[
          { key: 'renew', label: 'Renew', icon: <RefreshCw size={14} />, disabled: t.status === 'revoked',
            onClick: () => renewal.open(t) },
          { key: 'revoke', label: 'Revoke', icon: <Trash size={14} />, danger: true, disabled: t.status === 'revoked', onClick: () => revoke(t) },
        ]} />
      ),
    },
  ];

  return (
    <Section title="Tokens" description="Tokens issued here, with this gateway's key set or through your identity provider. A revoked token is refused on its next request."
      actions={<Button leftSection={<Plus size={13} />} onClick={() => go('connect')}>Issue token</Button>}>
      {view.error ? <ErrorBlock error={view.error} />
        : !view.data ? <Loading compact />
          : !view.data.managed ? (
            <Alert color="gray" variant="light">Tokens come from your identity provider. Manage them there.</Alert>
          ) : (
            <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }}
              search={list.search} onSearch={list.setSearch} placeholder="Search agents, users or groups"
              empty={{ art: 'tokens', title: 'No tokens issued yet',
                description: 'Tokens issued on Connect or with cx token appear here.',
                action: <Button onClick={() => go('connect')}>Issue token</Button> }}
              toolbar={(
                <SegmentedControl value={status} onChange={(v) => setStatus(v as 'all' | Status)} aria-label="Status"
                  data={[
                    { value: 'active', label: `Active ${count('active')}` }, { value: 'expired', label: `Expired ${count('expired')}` },
                    { value: 'revoked', label: `Revoked ${count('revoked')}` }, { value: 'all', label: `All ${all.length}` },
                  ]} />
              )}>
              {soon.length > 0 && (
                <Alert color="yellow" variant="light" mb="sm">
                  {soon.length === 1 ? `The token for ${soon[0].subject} expires` : `${soon.length} tokens expire`} within {EXPIRING_SOON_HOURS / 24} days.
                  Renew {soon.length === 1 ? 'it' : 'them'} from the row's menu so the agents using {soon.length === 1 ? 'it' : 'them'} keep working.
                </Alert>
              )}
              {shown.length === 0 ? <Text size="sm" c="dimmed" ta="center" py="xl">No {status === 'all' ? '' : `${status} `}tokens.</Text>
                : <DataTable label="Tokens" columns={columns} rows={shown} listing={list} rowKey={(t) => t.id} />}
            </ListShell>
          )}

      {renewal.dialogs}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Section>
  );
}
