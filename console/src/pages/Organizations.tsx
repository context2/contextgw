// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Group, Progress, Text, Tooltip } from '@mantine/core';
import { useState } from 'react';
import { api, session, useApi } from '../api';
import { Lock, Pencil, Play, Plus, Trash, UserPlus } from '../icons';
import { type Column, Confirm, type ConfirmState, DataTable, EmptyBlock, ErrorBlock, ListShell, Page, Section, notify, relativeTime, useListing } from '../ui';
import { type Invite, InviteDialog } from '../ui/InviteDialog';
import { Loading } from '../ui/Loading';
import { type Draft, type Org, OrgDialog, type Orgs, ORGS_PATH, atCap, capText, limitText, treeOf } from '../ui/OrgDialog';
import { RowMenu } from '../ui/RowMenu';
import { StatusBadge } from '../ui/status';

// A control plane's organizations are fixed, except a tenant's own names and children; values.yaml's always are
const fixed = (o: Org, view: Orgs) => o.declared || ((view.managed || o.managed) && !view.editable);
const canDefault = (o: Org, view: Orgs) => view.platform && o.org_id !== view.default && o.status === 'active' && o.parent === null;
const ROLE = { developer: 'Developer', member: 'Member' } as const;

/** How many organizations the workspace has of what its plan allows, as a small meter. */
function LimitMeter({ view }: { view: Orgs }) {
  const text = limitText(view.limit);
  if (!text || !view.limit?.orgs) return null;
  const pct = Math.min(100, (view.limit.used / view.limit.orgs) * 100);
  return (
    <Tooltip label={capText(view.limit)} multiline maw={260}>
      <Group gap={8} wrap="nowrap" ml="auto" aria-label={text}>
        <Progress value={pct} size="sm" w={96} color={pct >= 100 ? 'yellow' : 'blue'} aria-hidden="true" />
        <Text size="xs" c="dimmed" className="tabular">{text}</Text>
      </Group>
    </Tooltip>
  );
}

// The organizations a person manages, as a tree; a tenant shapes its own, the operator's are shown but not changed
export default function Organizations() {
  const view = useApi<Orgs>(ORGS_PATH);
  const tenant = session.tenant();
  const invites = useApi<{ invites: Invite[] }>(tenant ? '/admin/console/invites' : null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [inviting, setInviting] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const all = view.data ? treeOf(view.data) : [];
  const depth = (o: Org): number => o.depth ?? (o.parent && all.some((x) => x.org_id === o.parent) ? 1 + depth(all.find((x) => x.org_id === o.parent) as Org) : 0);
  const list = useListing(all, { search: (o) => [o.name, o.org_id], sorts: {}, sort: ['tree', 'asc'] });  // parents stay above their children
  const named = (id: string) => all.find((o) => o.org_id === id)?.name ?? id;

  const suspend = (o: Org) => notify(api(ORGS_PATH, 'PUT', { org_id: o.org_id, name: o.name, description: o.description, parent: o.parent,
    status: o.status === 'active' ? 'suspended' : 'active' }), o.status === 'active' ? `Suspended ${o.name}` : `Reactivated ${o.name}`).then(() => view.reload());
  const makeDefault = (o: Org) => notify(api(`${ORGS_PATH}/default`, 'PUT', { org_id: o.org_id }), `${o.name} is the default`).then(() => view.reload());
  const remove = (o: Org) => setConfirm({
    title: 'Delete this organization?', label: 'Delete', danger: true,
    body: `${o.name} is removed. It must have no spaces and no organizations inside it.`,
    run: async () => { await notify(api(`${ORGS_PATH}/${o.org_id}`, 'DELETE'), `Deleted ${o.name}`); view.reload(); },
  });
  const revoke = (i: Invite) => setConfirm({
    title: 'Withdraw this invite?', label: 'Withdraw', danger: true, body: `${i.email} will not join ${named(i.org)} when they sign in.`,
    run: async () => { await notify(api(`/admin/console/invites/${encodeURIComponent(i.email)}`, 'DELETE'), `Withdrew the invite for ${i.email}`); invites.reload(); },
  });

  const data = view.data;
  const columns: Column<Org>[] = [
    { key: 'name', title: 'Organization', render: (o) => (
      <div style={{ paddingLeft: depth(o) * 16 }}><Group gap={8}><Text size="sm" fw={500}>{o.name}</Text>
        {o.org_id === data?.current && <Badge variant="light" size="xs">Current</Badge>}
        {o.org_id === data?.default && data?.platform && <Badge variant="light" color="gray" size="xs">Default</Badge>}
        {tenant && o.org_id === tenant.org_id && <Badge variant="light" color="gray" size="xs">Workspace</Badge>}</Group>
        <Text size="xs" c="dimmed">{o.org_id}</Text></div>) },
    { key: 'status', title: 'Status', render: (o) => <StatusBadge tone={o.status === 'active' ? 'success' : 'warning'} upper>{o.status}</StatusBadge> },
    { key: 'plan', title: 'Plan', render: (o) => <Text size="sm" c="dimmed">{o.plan?.name ?? 'Basic'}</Text> },
    { key: 'spaces', title: 'Spaces', align: 'right', render: (o) => <span className="tabular">{o.spaces}</span> },
    ...(tenant ? [] : [{ key: 'source', title: 'Managed by', render: (o: Org) => <Text size="sm" c="dimmed">{o.managed ? (data?.control_plane ?? 'Control plane') : o.declared ? 'Configuration' : 'Console'}</Text> }]),
    { key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 64, render: (o) => {
      const v = data as Orgs;
      const managed = v.managed && !v.platform;  // a tenant's admin, while a control plane owns statuses and top organizations
      const actions = [
        ...(canDefault(o, v) ? [{ key: 'default', label: 'Make default', icon: <Play size={14} />, onClick: () => makeDefault(o) }] : []),
        ...(fixed(o, v) ? [] : [
          { key: 'edit', label: 'Edit', icon: <Pencil size={14} />, onClick: () => setDraft({ org_id: o.org_id, name: o.name, description: o.description, parent: o.parent, editing: true }) },
          ...(managed ? [] : [{ key: 'suspend', label: o.status === 'active' ? 'Suspend' : 'Reactivate', icon: o.status === 'active' ? <Lock size={14} /> : <Play size={14} />, onClick: () => suspend(o) }]),
          ...(managed && o.parent === null ? [] : [{ key: 'delete', label: 'Delete', icon: <Trash size={14} />, danger: true, onClick: () => remove(o) }]),
        ]),
      ];
      return actions.length ? <RowMenu label={o.name} actions={actions} /> : null;
    } },
  ];

  const canCreate = !!data && (!data.managed || !!data.editable);
  const full = atCap(data?.limit);
  const start = () => setDraft({ org_id: '', name: '', description: '', parent: data?.platform ? null : data?.current ?? null, editing: false });
  const create = (label = 'New organization') => (
    <Tooltip label={capText(data?.limit)} disabled={!full} multiline maw={260}>
      <Button leftSection={<Plus size={14} />} disabled={full} data-disabled={full || undefined} onClick={start}>{label}</Button>
    </Tooltip>
  );
  const parents = all.filter((o) => o.org_id !== draft?.org_id).map((o) => ({ value: o.org_id, label: `${' '.repeat(depth(o))}${o.name}` }));
  const alone = !!tenant && all.length <= 1;  // a tenant with only its own workspace has no organizations to list yet
  const empty = { art: 'orgs', title: 'No organizations yet', description: 'Organizations keep a team’s spaces, tokens and agents apart.',
    action: canCreate ? create() : undefined };
  const pending = invites.data?.invites ?? [];
  const inviteColumns: Column<Invite>[] = [
    { key: 'email', title: 'Email', render: (i) => <Text size="sm" fw={500}>{i.email}</Text> },
    { key: 'role', title: 'Role', render: (i) => <Text size="sm" c="dimmed">{ROLE[i.role] ?? i.role}</Text> },
    { key: 'org', title: 'Organization', render: (i) => <Text size="sm" c="dimmed">{named(i.org)}</Text> },
    { key: 'expires', title: 'Expires', render: (i) => <Text size="sm" c="dimmed">{relativeTime(new Date(i.expires_at * 1000).toISOString())}</Text> },
    { key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 64, render: (i) => (
      <RowMenu label={i.email} actions={[{ key: 'revoke', label: 'Withdraw', icon: <Trash size={14} />, danger: true, onClick: () => revoke(i) }]} />) },
  ];
  return (
    <Page title="Organizations" description="Each keeps its own spaces, tokens and agents."
      actions={canCreate && !alone && all.length > 0 ? create() : undefined}>
      {view.error ? <ErrorBlock error={view.error} /> : !data ? <Loading compact /> : alone ? (
        <EmptyBlock {...empty} description={<>{empty.description} Your workspace, {tenant.name}, is the first{data.limit?.orgs ? `; your plan includes ${data.limit.orgs}` : ''}.</>} />
      ) : (
        <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
          placeholder="Search organizations" empty={empty} toolbar={<LimitMeter view={data} />}>
          {data.managed && !data.editable && <Text size="sm" c="dimmed" mb="sm">A control plane manages these organizations{data.control_plane ? `: ${data.control_plane}` : ''}.</Text>}
          <DataTable label="Organizations" columns={columns} rows={all} listing={list} rowKey={(o) => o.org_id} />
        </ListShell>
      )}
      {tenant && data && (
        <Section title="Invites" description="People you invited join their organization when they first sign in."
          actions={<Button variant="default" leftSection={<UserPlus size={14} />} onClick={() => setInviting(true)}>Invite</Button>}>
          {invites.error ? <ErrorBlock error={invites.error} /> : !invites.data ? <Loading compact /> : pending.length === 0
            ? <EmptyBlock art="users" title="No invites waiting" description="Invite a teammate to one of your organizations as a member or developer." />
            : <DataTable label="Invites" columns={inviteColumns} rows={pending} rowKey={(i) => i.email} />}
        </Section>
      )}
      <OrgDialog draft={draft} onChange={setDraft} onClose={() => setDraft(null)} onSaved={() => { setDraft(null); view.reload(); }}
        parents={parents} topLevel={!!data?.platform} />
      <InviteDialog opened={inviting} orgs={all.map((o) => ({ value: o.org_id, label: o.name }))} onClose={() => setInviting(false)} onSent={invites.reload} />
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
