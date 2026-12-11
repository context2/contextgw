// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Badge, Button, Group, SegmentedControl, Select, Text } from '@mantine/core';
import { KeyRound, Plus, RefreshCw, Trash } from '../icons';
import { useState } from 'react';
import { api, session, useApi } from '../api';
import {
  Dialog,
  CodeBlock, type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, Grants, ListShell, Section, TimeAgo, notify, useGo,
  useListing,
} from '../ui';
import { RowMenu } from '../ui/RowMenu';
import { IdpBadge, StatusBadge, type Tone } from '../ui/status';
import { SkeletonRows } from '../ui/Skeletons';

type Status = 'active' | 'expired' | 'revoked';
interface Issued {
  id: string; subject: string; groups: string[]; act: string | null; issued_at: number; expires_at: number | null; scopes?: string[];
  revoked_at: number | null; renews: string | null; status: Status; source?: 'idp';
}
interface Made { token: string; id: string; subject: string; expires_in: number }

export const LIFETIMES = [{ value: '1', label: '1 hour' }, { value: '24', label: '1 day' }, { value: '168', label: '7 days' },
  { value: '720', label: '30 days' }];
const STATUS: Record<Status, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'success' }, expired: { label: 'Expired', tone: 'neutral' }, revoked: { label: 'Revoked', tone: 'danger' },
};
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

export function TokensSection() {
  const view = useApi<{ managed: boolean; tokens: Issued[]; identity_provider?: string | null }>('/admin/console/tokens');
  const go = useGo();
  const [self, setSelf] = useState(() => session.claims().jti ?? null);
  const [status, setStatus] = useState<'all' | Status>('active');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [renewing, setRenewing] = useState<Issued | null>(null);
  const [hours, setHours] = useState('24');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);

  const all = view.data?.tokens ?? [];
  const shown = all.filter((t) => status === 'all' || t.status === status);
  const list = useListing(shown, {
    search: (t) => [t.subject, t.act, ...t.groups],
    sorts: { subject: (t) => t.subject.toLowerCase(), issued_at: (t) => t.issued_at, expires_at: (t) => t.expires_at ?? Infinity },
    sort: ['issued_at', 'desc'],
  });
  const count = (s: Status) => all.filter((t) => t.status === s).length;

  const revoke = (t: Issued) => setConfirm({
    title: 'Revoke token?', label: 'Revoke', danger: true,
    body: `${t.subject} can no longer call the gateway with it. This cannot be undone.${t.id === self ? ' This console uses it, so you will be signed out.' : ''}`,
    run: async () => {
      const done = await notify(api(`/admin/console/tokens/${t.id}/revoke`, 'POST'), `Revoked the token for ${t.subject}`);
      if (done && t.id === self) session.signOut();
      else view.reload();
    },
  });
  const renew = async (t: Issued) => {
    setBusy(true);
    const fresh = await notify(api<Made>(`/admin/console/tokens/${t.id}/renew`, 'POST', { ttl_hours: Number(hours) }),
      `Renewed the token for ${t.subject}`);
    setBusy(false);
    setRenewing(null);
    if (fresh) {
      setMade(fresh);
      if (t.id === self) {
        await session.signIn(fresh.token);
        setSelf(fresh.id);
      }
      view.reload();
    }
  };

  const columns: Column<Issued>[] = [
    {
      key: 'subject', title: 'Agent', sortable: true,
      render: (t) => (
        <div>
          <Group gap={6}>
            <Text size="sm" fw={500}>{t.subject}</Text>
            {t.id === self && <Badge variant="outline">You</Badge>}
            {t.renews && <Badge color="gray">Renewed</Badge>}
            {t.source === 'idp' && <IdpBadge name={view.data?.identity_provider} />}
          </Group>
          <Text size="xs" c="dimmed">{t.source === 'idp' ? `An agent at ${view.data?.identity_provider ?? 'your identity provider'}` : t.act ? `Acts for ${t.act}` : 'Acts on its own'}</Text>
        </div>
      ),
    },
    { key: 'groups', title: 'Groups', render: (t) => <Grants value={t.groups} empty="None" /> },
    { key: 'scopes', title: 'Limited to', render: (t) => <Text size="sm" c="dimmed">{t.scopes?.join(', ') || 'No limit'}</Text> },
    { key: 'status', title: 'Status', render: (t) => <StatusBadge tone={STATUS[t.status].tone}>{STATUS[t.status].label}</StatusBadge> },
    { key: 'issued_at', title: 'Issued', sortable: true, render: (t) => <Text size="sm" c="dimmed" component="span"><TimeAgo iso={iso(t.issued_at)} /></Text> },
    {
      key: 'expires_at', title: 'Expires', sortable: true,
      render: (t) => (t.status === 'revoked' ? <Text size="sm" c="dimmed">—</Text>
        : t.expires_at === null ? <Text size="sm" c="dimmed">Set by your provider</Text>
          : <Text size="sm" c="dimmed" component="span"><TimeAgo iso={iso(t.expires_at)} /></Text>),
    },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 96,
      render: (t) => (
        <RowMenu label={`the token for ${t.subject}`} actions={[
          { key: 'renew', label: 'Renew', icon: <RefreshCw size={14} />, disabled: t.status === 'revoked',
            onClick: () => { setHours('24'); setRenewing(t); } },
          { key: 'revoke', label: 'Revoke', icon: <Trash size={14} />, danger: true, disabled: t.status === 'revoked', onClick: () => revoke(t) },
        ]} />
      ),
    },
  ];

  return (
    <Section title="Tokens" description="Tokens issued here, with this gateway's key set or through your identity provider. A revoked token is refused on its next request."
      actions={<Button leftSection={<Plus size={13} />} onClick={() => go('connect')}>Issue token</Button>}>
      {view.error ? <ErrorBlock error={view.error} />
        : !view.data ? <SkeletonRows rows={3} />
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
              {shown.length === 0 ? <Text size="sm" c="dimmed" ta="center" py="xl">No {status === 'all' ? '' : `${status} `}tokens.</Text>
                : <DataTable label="Tokens" columns={columns} rows={shown} listing={list} rowKey={(t) => t.id} />}
            </ListShell>
          )}

      <Dialog opened={!!renewing} onClose={() => setRenewing(null)} busy={busy} icon={<KeyRound size={22} />}
        title={`Renew token for ${renewing?.subject ?? ''}`} subtitle="A new token replaces this one"
        footer={(
          <>
            <Button variant="default" disabled={busy} onClick={() => setRenewing(null)}>Cancel</Button>
            <Button loading={busy} onClick={() => renewing && renew(renewing)}>Renew</Button>
          </>
        )}>
        {renewing?.source === 'idp' ? (
          <Text size="sm" c="dimmed">The agent gets a new secret at your identity provider and a new token from it, with the same groups and limits. Earlier tokens stop working.</Text>
        ) : (
          <>
            <Text size="sm" c="dimmed">A new token with the same agent, user, groups and limits is issued, and this one is revoked.</Text>
            <Select label="Valid for" value={hours} onChange={(v) => v && setHours(v)} data={LIFETIMES} />
          </>
        )}
      </Dialog>

      <Dialog opened={!!made} onClose={() => setMade(null)} size="lg" icon={<KeyRound size={22} />} title="Copy the new token"
        subtitle={made?.subject} footer={<Button onClick={() => setMade(null)}>Done</Button>}>
        <Alert color="yellow" variant="light">Shown only once. The old token no longer works.</Alert>
        {made && <CodeBlock code={made.token} style={{ wordBreak: 'break-all' }} />}
      </Dialog>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Section>
  );
}
