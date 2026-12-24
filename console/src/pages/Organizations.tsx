// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Group, Text, Tooltip } from '@mantine/core';
import { lazy, useState } from 'react';
import { api, session, useApi } from '../api';
import { Plus, Trash, UserPlus } from '../icons';
import { type Column, Confirm, type ConfirmState, DataTable, EmptyBlock, ErrorBlock, ListShell, Page, Section, notify, relativeTime, useGo, useListing } from '../ui';
import { type Invite, InviteDialog } from '../ui/InviteDialog';
import { PlanBadge } from '../ui/PlanBadge';
import { Loading } from '../ui/Loading';
import { type Draft, type Org, OrgDialog, type Orgs, ORGS_PATH, ROLE, atCap, capText, limitText, treeOf } from '../ui/OrgDialog';
import { RowMenu } from '../ui/RowMenu';
import { Stat } from '../ui/Stat';
import { StatusBadge } from '../ui/status';

const OrgView = lazy(() => import('./OrgView'));

/** How many organizations the person has created of the ones they may, as a figure. */
function LimitMeter({ view }: { view: Orgs }) {
  const text = limitText(view.limit);
  if (!text || !view.limit?.orgs) return null;
  return (
    <Tooltip label={capText(view.limit)} multiline maw={260}>
      <Group gap={8} wrap="nowrap" ml="auto" aria-label={text}>
        <Stat label="Organizations" used={view.limit.used} cap={view.limit.orgs} />
      </Group>
    </Tooltip>
  );
}

// The organizations a person manages, as a tree; a row opens its own page, where it is edited, suspended or deleted
export default function Organizations({ id }: { id?: string }) {
  if (id) return <OrgView id={id} />;
  return <OrgList />;
}

function OrgList() {
  const view = useApi<Orgs>(ORGS_PATH);
  const tenant = session.tenant();
  const go = useGo();
  const members = new Map(session.memberships().map((m) => [m.org_id, m]));
  const invites = useApi<{ invites: Invite[] }>(tenant ? '/admin/console/invites' : null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [inviting, setInviting] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const all = view.data ? treeOf(view.data) : [];
  const depth = (o: Org): number => o.depth ?? (o.parent && all.some((x) => x.org_id === o.parent) ? 1 + depth(all.find((x) => x.org_id === o.parent) as Org) : 0);
  const list = useListing(all, { search: (o) => [o.name, o.org_id], sorts: {}, sort: ['tree', 'asc'] });  // parents stay above their children
  const named = (org: string) => all.find((o) => o.org_id === org)?.name ?? org;
  const revoke = (i: Invite) => setConfirm({
    title: 'Withdraw this invitation?', label: 'Withdraw', danger: true, body: `${i.email} will not join ${named(i.org)}.`,
    run: async () => {
      await notify(api(`/admin/console/invites/${encodeURIComponent(i.email)}?org=${encodeURIComponent(i.org)}`, 'DELETE'), `Withdrew the invitation for ${i.email}`);
      invites.reload();
    },
  });

  const data = view.data;
  const columns: Column<Org>[] = [
    { key: 'name', width: '52%', title: 'Organization', render: (o) => (
      <div style={{ paddingLeft: depth(o) * 16 }}>
        <Group gap={8} wrap="nowrap"><Text size="sm" fw={600} truncate>{o.name}</Text>
          {o.org_id === data?.current && <Badge variant="light" size="xs">Current</Badge>}
          {members.get(o.org_id)?.relation === 'member' && <Badge variant="light" color="teal" size="xs">Member</Badge>}
          {o.org_id === data?.default && data?.platform && <Badge variant="light" color="gray" size="xs">Default</Badge>}</Group>
        {o.org_id.toLowerCase() !== o.name.trim().toLowerCase() && <Text size="xs" c="dimmed" className="mono">{o.org_id}</Text>}</div>) },
    { key: 'plan', width: '24%', title: 'Plan', render: (o) => <PlanBadge name={o.plan?.name ?? 'Standard'} /> },
    { key: 'status', width: '24%', title: 'Status', render: (o) => <StatusBadge tone={o.status === 'active' ? 'success' : 'warning'} upper>{o.status}</StatusBadge> },
  ];
  const claims = session.claims();
  const owner = claims.email || claims.name || claims.sub;  // the account is its owner, never an organization row
  const account = tenant && data && (
    <Group justify="space-between" wrap="wrap" gap="sm" mb="sm" className="org-account">
      <div><Text size="xs" c="dimmed">Account</Text><Text size="sm" fw={600}>{owner}</Text></div>
      <LimitMeter view={data} />
    </Group>
  );

  const canCreate = !!data && (!data.managed || !!data.editable);
  const full = atCap(data?.limit);
  const beside = !!data?.platform || !!tenant;  // a person's new organization sits beside their others
  const start = () => setDraft({ org_id: '', name: '', description: '', parent: beside ? null : data?.current ?? null, editing: false });
  const create = () => (
    <Tooltip label={capText(data?.limit)} disabled={!full} multiline maw={260}>
      <Button leftSection={<Plus size={14} />} disabled={full} data-disabled={full || undefined} onClick={start}>New organization</Button>
    </Tooltip>
  );
  const parents = all.filter((o) => o.org_id !== draft?.org_id).map((o) => ({ value: o.org_id, label: `${' '.repeat(depth(o))}${o.name}` }));
  const alone = all.length === 0;  // nothing to list yet
  const empty = { art: 'orgs', title: 'No organizations yet', description: 'Keep each team’s work apart.', action: canCreate ? create() : undefined };
  const pending = invites.data?.invites ?? [];
  const inviteButton = <Button variant="default" leftSection={<UserPlus size={14} />} onClick={() => setInviting(true)}>Invite people</Button>;
  const inviteColumns: Column<Invite>[] = [
    { key: 'email', width: '30%', title: 'Email', render: (i) => <Text size="sm" fw={500}>{i.email}</Text> },
    { key: 'role', width: '15%', title: 'Role', render: (i) => <Text size="sm" c="dimmed">{ROLE[i.role] ?? i.role}</Text> },
    { key: 'org', width: '25%', title: 'Organization', render: (i) => <Text size="sm" c="dimmed">{named(i.org)}</Text> },
    { key: 'expires', width: '18%', title: 'Expires', render: (i) => <Text size="sm" c="dimmed">{relativeTime(new Date(i.expires_at * 1000).toISOString())}</Text> },
    { key: 'actions', width: '12%', align: 'right' as const, title: <span className="sr-only">Actions</span>, render: (i) => (
      <RowMenu label={i.email} actions={[{ key: 'revoke', label: 'Withdraw', icon: <Trash size={14} />, danger: true, onClick: () => revoke(i) }]} />) },
  ];
  return (
    <Page title="Organizations" description="Each keeps its own spaces and agents."
      actions={canCreate && !alone && all.length > 0 ? create() : undefined}>
      {account}
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !data ? <Loading compact /> : alone ? <EmptyBlock {...empty} /> : (
        <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
          placeholder="Search organizations" empty={empty} toolbar={tenant ? undefined : <LimitMeter view={data} />}>
          {data.managed && !data.editable && (
            <Text size="sm" c="dimmed" mb="sm">{session.saas() ? 'Your account manages these organizations.'
              : `A control plane manages these organizations${data.control_plane ? `: ${data.control_plane}` : ''}.`}</Text>
          )}
          <DataTable label="Organizations" columns={columns} rows={all} listing={list} rowKey={(o) => o.org_id} onRowClick={(o) => go('orgs', o.org_id)} />
        </ListShell>
      )}
      {tenant && data && (
        <Section title="Invitations" description="People join once they accept." actions={inviteButton}>
          {invites.error ? <ErrorBlock error={invites.error} onRetry={invites.reload} /> : !invites.data ? <Loading compact /> : pending.length === 0
            ? <EmptyBlock art="users" title="No invitations waiting" description="Invite a teammate to join." action={inviteButton} />
            : <DataTable label="Invitations" columns={inviteColumns} rows={pending} rowKey={(i) => `${i.email}|${i.org}`} />}
        </Section>
      )}
      <OrgDialog draft={draft} onChange={setDraft} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); view.reload(); }}
        parents={parents} topLevel={beside} />
      <InviteDialog opened={inviting} orgs={all.map((o) => ({ value: o.org_id, label: o.name }))} onClose={() => setInviting(false)} onSent={invites.reload} />
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
