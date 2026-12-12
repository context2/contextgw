// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Badge, Button, Group, Text, TextInput } from '@mantine/core';
import { useEffect, useState } from 'react';
import { Check, Pencil, Plus, Switch, Trash } from '../icons';
import { api, orgChoice, useApi } from '../api';
import { type Column, Confirm, type ConfirmState, DataTable, Dialog, ListShell, Page, notify, useGo, useListing } from '../ui';
import { RowMenu } from '../ui/RowMenu';

interface Org { org_id: string; name: string; spaces: number; default: boolean }

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export default function Organizations({ id }: { id?: string }) {
  const view = useApi<{ orgs: Org[] }>('/admin/console/orgs');
  const go = useGo();
  const [form, setForm] = useState<{ org?: Org } | null>(id === 'new' ? {} : null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  useEffect(() => { if (id === 'new') setForm({}); }, [id]);

  const all = view.data?.orgs ?? [];
  const current = orgChoice.get();
  const list = useListing(all, {
    search: (o) => [o.org_id, o.name],
    sorts: { name: (o) => o.name.toLowerCase(), spaces: (o) => o.spaces },
    sort: ['name', 'asc'],
  });
  const close = () => { setForm(null); if (id) go('organizations'); };
  const makeDefault = (o: Org) => setConfirm({
    title: 'Make this the default?', label: 'Make default',
    body: `${o.name} becomes the default organization. Tokens with no org claim, and new spaces, belong to it from now on.`,
    run: async () => {
      await notify(api(`/admin/console/orgs/${o.org_id}/default`, 'PUT'), `${o.name} is the default organization`);
      view.reload();
    },
  });
  const remove = (o: Org) => setConfirm({
    title: 'Delete organization?', label: 'Delete', danger: true,
    body: `${o.name} is removed. Tokens that name it can no longer see anything. Its spaces must be moved or deleted first.`,
    run: async () => {
      await notify(api(`/admin/console/orgs/${o.org_id}`, 'DELETE'), `Deleted ${o.name}`);
      if (current === o.org_id) orgChoice.set('root');
      else view.reload();
    },
  });

  const columns: Column<Org>[] = [
    {
      key: 'name', title: 'Name', sortable: true, width: '40%',
      render: (o) => (
        <Group gap={8}>
          <div>
            <Text size="sm" fw={500}>{o.name}</Text>
            <Text size="xs" c="dimmed" className="mono">{o.org_id}</Text>
          </div>
          {o.default && <Badge color="gray">Default</Badge>}
          {current === o.org_id && <Badge variant="outline">Selected</Badge>}
        </Group>
      ),
    },
    { key: 'spaces', title: 'Spaces', sortable: true, align: 'right', render: (o) => <span className="tabular">{o.spaces}</span> },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 120,
      render: (o) => (
        <RowMenu label={o.name} actions={[
          { key: 'switch', label: 'Switch to it', icon: <Switch size={14} />, onClick: () => orgChoice.set(o.org_id) },
          ...(o.default ? [] : [{ key: 'default', label: 'Make default', icon: <Check size={14} />, onClick: () => makeDefault(o) }]),
          { key: 'rename', label: 'Rename', icon: <Pencil size={14} />, onClick: () => setForm({ org: o }) },
          ...(o.default ? [] : [{ key: 'delete', label: 'Delete', icon: <Trash size={14} />, onClick: () => remove(o) }]),
        ]} />
      ),
    },
  ];

  return (
    <Page title="Organizations" description="Each organization has its own spaces, agents and tokens. Admins reach all of them; every other token belongs to one."
      actions={<Button leftSection={<Plus size={14} />} onClick={() => setForm({})}>New organization</Button>}>
      <ListShell state={{ loading: view.loading, error: view.error, count: all.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search organizations"
        empty={{ art: 'spaces', title: 'No organizations', description: 'Create an organization to keep a team apart.' }}>
        <DataTable label="Organizations" columns={columns} rows={all} listing={list} rowKey={(o) => o.org_id} />
      </ListShell>
      {form && <OrgForm org={form.org} onClose={close} onSaved={() => { close(); view.reload(); }} />}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

function OrgForm({ org, onClose, onSaved }: { org?: Org; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(org?.name ?? '');
  const [orgId, setOrgId] = useState(org?.org_id ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const shownId = org ? org.org_id : orgId || slug(name);
  const valid = name.trim().length > 0 && ID.test(shownId);
  const save = async () => {
    setBusy(true);
    setError('');
    try {
      const body = { org_id: shownId, name: name.trim() };
      await (org ? api(`/admin/console/orgs/${org.org_id}`, 'PUT', body) : api('/admin/console/orgs', 'POST', body));
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog opened onClose={onClose} busy={busy} error={error} title={org ? 'Rename organization' : 'New organization'}
      footer={(
        <>
          <Button variant="default" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button loading={busy} disabled={!valid} onClick={save}>{org ? 'Save' : 'Create'}</Button>
        </>
      )}>
      <TextInput label="Name" data-autofocus value={name} placeholder="Acme" onChange={(e) => setName(e.currentTarget.value)} />
      <TextInput label="ID" value={shownId} disabled={!!org} placeholder="acme" className="mono"
        description="Tokens name it in their org claim. Lowercase letters, numbers and dashes."
        error={shownId && !ID.test(shownId) ? 'Lowercase letters, numbers and dashes, up to 40' : undefined}
        onChange={(e) => setOrgId(e.currentTarget.value)} />
    </Dialog>
  );
}
