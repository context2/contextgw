// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Group, Modal, Select, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { api, useApi } from '../api';
import { Lock, Pencil, Play, Plus, Trash } from '../icons';
import { type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, ListShell, Page, notify, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { RowMenu } from '../ui/RowMenu';
import { StatusBadge } from '../ui/status';

interface Org {
  org_id: string; name: string; description: string; parent: string | null; status: 'active' | 'suspended';
  managed: boolean; declared: boolean; spaces: number; children: string[]; plan: { name?: string; id?: string };
}
interface Orgs { orgs: Org[]; current: string; default: string; managed: boolean; control_plane: string | null; platform: boolean }
interface Draft { org_id: string; name: string; description: string; parent: string | null; editing: boolean }

const HANDLE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const fixed = (o: Org, view: Orgs) => view.managed || o.managed || o.declared;
const canDefault = (o: Org, view: Orgs) => view.platform && o.org_id !== view.default && o.status === 'active' && o.parent === null;

// The organizations a person manages, as a tree; a control plane's and values.yaml's are shown but not changed
export default function Organizations() {
  const view = useApi<Orgs>('/admin/console/orgs');
  const [draft, setDraft] = useState<Draft | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const all = view.data?.orgs ?? [];
  const depth = (o: Org): number => (o.parent && all.some((x) => x.org_id === o.parent) ? 1 + depth(all.find((x) => x.org_id === o.parent) as Org) : 0);
  const list = useListing(all, { search: (o) => [o.name, o.org_id], sorts: { name: (o) => o.name.toLowerCase(), spaces: (o) => o.spaces }, sort: ['name', 'asc'] });

  const save = async () => {
    if (!draft) return;
    const done = await notify(api('/admin/console/orgs', 'PUT', { org_id: draft.org_id, name: draft.name.trim(), description: draft.description,
      parent: draft.parent }), draft.editing ? `Saved ${draft.name.trim()}` : `Created ${draft.name.trim()}`);
    if (done) { setDraft(null); view.reload(); }
  };
  const suspend = (o: Org) => notify(api('/admin/console/orgs', 'PUT', { org_id: o.org_id, name: o.name, description: o.description, parent: o.parent,
    status: o.status === 'active' ? 'suspended' : 'active' }), o.status === 'active' ? `Suspended ${o.name}` : `Reactivated ${o.name}`).then(() => view.reload());
  const makeDefault = (o: Org) => notify(api('/admin/console/orgs/default', 'PUT', { org_id: o.org_id }), `${o.name} is the default`).then(() => view.reload());
  const remove = (o: Org) => setConfirm({
    title: 'Delete this organization?', label: 'Delete', danger: true,
    body: `${o.name} is removed. It must have no spaces and no organizations inside it.`,
    run: async () => { await notify(api(`/admin/console/orgs/${o.org_id}`, 'DELETE'), `Deleted ${o.name}`); view.reload(); },
  });

  const columns: Column<Org>[] = [
    { key: 'name', title: 'Organization', sortable: true, render: (o) => (
      <div style={{ paddingLeft: depth(o) * 16 }}><Group gap={8}><Text size="sm" fw={500}>{o.name}</Text>
        {o.org_id === view.data?.current && <Badge variant="light" size="xs">Current</Badge>}
        {o.org_id === view.data?.default && <Badge variant="light" color="gray" size="xs">Default</Badge>}</Group>
        <Text size="xs" c="dimmed">{o.org_id}</Text></div>) },
    { key: 'status', title: 'Status', render: (o) => <StatusBadge tone={o.status === 'active' ? 'success' : 'warning'} upper>{o.status}</StatusBadge> },
    { key: 'plan', title: 'Plan', render: (o) => <Text size="sm" c="dimmed">{o.plan?.name ?? o.plan?.id ?? 'None'}</Text> },
    { key: 'spaces', title: 'Spaces', sortable: true, align: 'right', render: (o) => <span className="tabular">{o.spaces}</span> },
    { key: 'source', title: 'Managed by', render: (o) => <Text size="sm" c="dimmed">{o.managed ? (view.data?.control_plane ?? 'Control plane') : o.declared ? 'Configuration' : 'Console'}</Text> },
    { key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 64, render: (o) => (fixed(o, view.data as Orgs) && !canDefault(o, view.data as Orgs) ? null : (
      <RowMenu label={o.name} actions={[
        ...(canDefault(o, view.data as Orgs) ? [{ key: 'default', label: 'Make default', icon: <Play size={14} />, onClick: () => makeDefault(o) }] : []),
        ...(fixed(o, view.data as Orgs) ? [] : [
        { key: 'edit', label: 'Edit', icon: <Pencil size={14} />, onClick: () => setDraft({ org_id: o.org_id, name: o.name, description: o.description, parent: o.parent, editing: true }) },
        { key: 'suspend', label: o.status === 'active' ? 'Suspend' : 'Reactivate', icon: o.status === 'active' ? <Lock size={14} /> : <Play size={14} />, onClick: () => suspend(o) },
        { key: 'delete', label: 'Delete', icon: <Trash size={14} />, danger: true, onClick: () => remove(o) },
      ])]} />)) },
  ];

  const canCreate = view.data && !view.data.managed;
  const parents = all.filter((o) => o.org_id !== draft?.org_id).map((o) => ({ value: o.org_id, label: o.name }));
  return (
    <Page title="Organizations" description="Each keeps its own spaces, tokens and agents."
      actions={canCreate ? <Button leftSection={<Plus size={14} />} onClick={() => setDraft({ org_id: '', name: '', description: '', parent: view.data?.platform ? null : view.data?.current ?? null, editing: false })}>New organization</Button> : undefined}>
      {view.error ? <ErrorBlock error={view.error} /> : !view.data ? <Loading compact /> : (
        <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
          placeholder="Search organizations" empty={{ art: 'marketplace', title: 'No organizations yet', description: 'Create one to keep a team’s spaces and tokens apart.' }}>
          {view.data.managed && <Text size="sm" c="dimmed" mb="sm">A control plane manages these organizations{view.data.control_plane ? `: ${view.data.control_plane}` : ''}.</Text>}
          <DataTable label="Organizations" columns={columns} rows={all} listing={list} rowKey={(o) => o.org_id} />
        </ListShell>
      )}
      <Modal opened={draft !== null} onClose={() => setDraft(null)} title={draft?.editing ? 'Edit organization' : 'New organization'}>
        {draft && (
          <Stack gap="sm">
            <TextInput label="Name" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.currentTarget.value })} data-autofocus />
            <TextInput label="Handle" description="Lower case letters, digits and hyphens" value={draft.org_id} disabled={draft.editing}
              onChange={(e) => setDraft({ ...draft, org_id: e.currentTarget.value })} error={draft.org_id && !HANDLE.test(draft.org_id) ? 'Not a valid handle' : undefined} />
            <Select label="Inside" data={parents} value={draft.parent} clearable={view.data?.platform} placeholder="Top level" onChange={(v) => setDraft({ ...draft, parent: v })} />
            <TextInput label="Description" value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.currentTarget.value })} />
            <Group justify="flex-end" gap={8}>
              <Button variant="default" onClick={() => setDraft(null)}>Cancel</Button>
              <Button disabled={!draft.name.trim() || !HANDLE.test(draft.org_id)} onClick={save}>{draft.editing ? 'Save' : 'Create'}</Button>
            </Group>
          </Stack>
        )}
      </Modal>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
