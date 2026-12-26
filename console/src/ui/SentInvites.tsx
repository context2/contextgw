// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Invitations an organization sent that wait for an answer: resend one, or revoke it.
import { useState } from 'react';
import { api, type useApi } from '../api';
import { RefreshCw, Trash } from '../icons';
import { type Column, DataTable, EmptyBlock, ErrorBlock, Section } from '../ui';
import { ago } from './Invitations';
import type { Invite } from './InviteDialog';
import { ActionIcon, Badge, Button, Group, Popover, Text, Tooltip } from './kit';
import { Loading } from './Loading';
import { NameAvatar } from './NameAvatar';
import { notice } from './notices';
import { ROLE } from './OrgDialog';

// The gateway lists invitations still waiting; accepted and declined ones leave the list, so only these two show
type State = 'pending' | 'expired' | 'accepted' | 'declined';
const STATE: Record<State, { label: string; color: string }> = {
  pending: { label: 'Pending', color: 'blue' }, expired: { label: 'Expired', color: 'gray' },
  accepted: { label: 'Accepted', color: 'green' }, declined: { label: 'Declined', color: 'red' },
};
const stateOf = (i: Invite): State => (i.expires_at * 1000 <= Date.now() ? 'expired' : 'pending');
const path = (i: Invite) => `/admin/console/invites/${encodeURIComponent(i.email)}?org=${encodeURIComponent(i.org)}`;

function Actions({ i, onDone }: { i: Invite; onDone: () => void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const resend = async () => {
    setBusy(true);
    try {
      if (stateOf(i) === 'pending') await api(path(i), 'DELETE');
      await api('/admin/console/invites', 'POST', { email: i.email, org_id: i.org, role: i.role });
      notice({ kind: 'success', text: `Sent the invitation to ${i.email} again` });
    } catch (e) { notice({ kind: 'error', text: (e as Error).message }); }
    setBusy(false);
    onDone();
  };
  const revoke = async () => {
    setAsking(false);
    setBusy(true);
    try {
      await api(path(i), 'DELETE');
      notice({ kind: 'success', text: `Revoked the invitation to ${i.email}` });
    } catch (e) { notice({ kind: 'error', text: (e as Error).message }); }
    setBusy(false);
    onDone();
  };
  return (
    <div className="flex w-full justify-end gap-1">
      <Tooltip label="Resend">
        <ActionIcon size="xs" aria-label={`Resend the invitation to ${i.email}`} disabled={busy} onClick={() => void resend()}><RefreshCw size={16} /></ActionIcon>
      </Tooltip>
      <Popover opened={asking} onChange={setAsking} width={280} position="bottom-end">
        <Popover.Target>
          <Tooltip label="Revoke">
            <ActionIcon size="xs" aria-label={`Revoke the invitation to ${i.email}`} disabled={busy}><Trash size={16} /></ActionIcon>
          </Tooltip>
        </Popover.Target>
        <Popover.Dropdown role="alertdialog" aria-label="Revoke this invitation?" p="md">
          <p className="m-0 text-sm font-semibold text-kumo-default">Revoke this invitation?</p>
          <p className="m-0 mt-1 text-[0.8125rem] text-kumo-subtle [overflow-wrap:anywhere]">{i.email} can no longer use it to join.</p>
          <div className="mt-3 flex justify-end gap-2">
            <Button size="xs" variant="default" onClick={() => setAsking(false)}>Cancel</Button>
            <Button size="xs" color="red" onClick={() => void revoke()}>Revoke</Button>
          </div>
        </Popover.Dropdown>
      </Popover>
    </div>
  );
}

export function SentInvites({ org, list }: { org: { org_id: string }; list: ReturnType<typeof useApi<{ invites: Invite[] }>> }) {
  const rows = (list.data?.invites ?? []).filter((i) => i.org === org.org_id);
  const columns: Column<Invite>[] = [
    { key: 'email', title: 'Email', render: (i) => (
      <Group gap={10} wrap="nowrap"><NameAvatar name={i.email} size={28} /><Text size="sm" truncate>{i.email}</Text></Group>) },
    { key: 'role', title: 'Role', render: (i) => <Text size="sm">{ROLE[i.role] ?? i.role}</Text> },
    { key: 'sent', title: 'Sent', render: (i) => <Text size="sm" c="dimmed">{ago(i.created_at)}</Text> },
    { key: 'status', title: 'Status', render: (i) => <Badge color={STATE[stateOf(i)].color}>{STATE[stateOf(i)].label}</Badge> },
    { key: 'actions', title: <span className="sr-only">Actions</span>, render: (i) => <Actions i={i} onDone={list.reload} /> },
  ];
  return (
    <Section title="Sent Invitations" description="People invited who have not joined yet.">
      {list.error ? <ErrorBlock error={list.error} onRetry={list.reload} /> : !list.data ? <Loading compact /> : rows.length === 0
        // copy-ok: Invite people sits in the members card above
        ? <EmptyBlock art="users" title="No sent invitations" description="Waiting invitations appear here." />
        : <DataTable label="Sent invitations" columns={columns} rows={rows} rowKey={(i) => `${i.email}|${i.org}`} minWidth={640} />}
    </Section>
  );
}
