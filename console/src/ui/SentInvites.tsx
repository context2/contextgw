// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Invitations an organization sent that wait for an answer: resend one, or revoke it.
import { Box, Button, IconButton, Popover, Tooltip, Typography } from '@wso2/oxygen-ui';
import { useState } from 'react';
import { api, type useApi } from '../api';
import { RefreshCw, Trash } from '../icons';
import { type Column, DataTable, EmptyBlock, ErrorBlock, Section } from '../ui';
import { ago } from './Invitations';
import type { Invite } from './InviteDialog';
import { Badge, Group, Text } from './kit';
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
  const [asking, setAsking] = useState<HTMLElement | null>(null);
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
    setAsking(null);
    setBusy(true);
    try {
      await api(path(i), 'DELETE');
      notice({ kind: 'success', text: `Revoked the invitation to ${i.email}` });
    } catch (e) { notice({ kind: 'error', text: (e as Error).message }); }
    setBusy(false);
    onDone();
  };
  return (
    <Box sx={{ display: 'flex', gap: 0.5, justifyContent: 'flex-end', width: '100%' }}>
      <Tooltip title="Resend" arrow>
        <span><IconButton size="small" aria-label={`Resend the invitation to ${i.email}`} disabled={busy} onClick={() => void resend()}><RefreshCw size={16} /></IconButton></span>
      </Tooltip>
      <Tooltip title="Revoke" arrow>
        <span><IconButton size="small" aria-label={`Revoke the invitation to ${i.email}`} aria-haspopup="dialog" disabled={busy} onClick={(e) => setAsking(e.currentTarget)}><Trash size={16} /></IconButton></span>
      </Tooltip>
      <Popover open={!!asking} anchorEl={asking} onClose={() => setAsking(null)} anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { role: 'alertdialog', 'aria-label': 'Revoke this invitation?', sx: { mt: 0.75, p: 2, width: 280, maxWidth: 'calc(100vw - 24px)', bgcolor: 'var(--surface-card-raised)',
          backgroundImage: 'none', backdropFilter: 'none', border: 1, borderColor: 'divider', borderRadius: 2.5, boxShadow: '0 12px 32px rgb(0 0 0 / 16%)' } } as never }}>
        <Typography sx={{ fontSize: '0.875rem', fontWeight: 600 }}>Revoke this invitation?</Typography>
        <Typography sx={{ fontSize: '0.8125rem', color: 'text.secondary', mt: 0.5, overflowWrap: 'anywhere' }}>{i.email} can no longer use it to join.</Typography>
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 1.5 }}>
          <Button size="small" variant="outlined" onClick={() => setAsking(null)} autoFocus>Cancel</Button>
          <Button size="small" variant="contained" color="error" onClick={() => void revoke()}>Revoke</Button>
        </Box>
      </Popover>
    </Box>
  );
}

export function SentInvites({ org, list }: { org: { org_id: string }; list: ReturnType<typeof useApi<{ invites: Invite[] }>> }) {
  const rows = (list.data?.invites ?? []).filter((i) => i.org === org.org_id);
  const columns: Column<Invite>[] = [
    { key: 'email', width: '36%', title: 'Email', render: (i) => (
      <Group gap={10} wrap="nowrap"><NameAvatar name={i.email} size={28} /><Text size="sm" truncate>{i.email}</Text></Group>) },
    { key: 'role', width: '15%', title: 'Role', render: (i) => <Text size="sm">{ROLE[i.role] ?? i.role}</Text> },
    { key: 'sent', width: '17%', title: 'Sent', render: (i) => <Text size="sm" c="dimmed">{ago(i.created_at)}</Text> },
    { key: 'status', width: '16%', title: 'Status', render: (i) => <Badge color={STATE[stateOf(i)].color}>{STATE[stateOf(i)].label}</Badge> },
    { key: 'actions', width: '16%', align: 'right' as const, title: <span className="sr-only">Actions</span>, render: (i) => <Actions i={i} onDone={list.reload} /> },
  ];
  return (
    <Section title="Sent invitations" description="People invited who have not joined yet.">
      {list.error ? <ErrorBlock error={list.error} onRetry={list.reload} /> : !list.data ? <Loading compact /> : rows.length === 0
        // copy-ok: Invite people sits in the members card above
        ? <EmptyBlock art="users" title="No sent invitations" description="Waiting invitations appear here." />
        : <DataTable label="Sent invitations" columns={columns} rows={rows} rowKey={(i) => `${i.email}|${i.org}`} minWidth={640} />}
    </Section>
  );
}
