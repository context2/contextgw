// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Badge, Button, Group, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { Camera, Copy, Pencil, Plus, RefreshCw } from '../icons';
import { useState } from 'react';
import { api, type Status, session, useApi, useLive } from '../api';
import { type Column, DataTable, ListShell, Page, TimeAgo, ViewSwitch, notify, useGo, useListing } from '../ui';
import { Hero } from '../ui/Hero';
import { Orb } from '../ui/Orb';
import { PluginIcon } from '../ui/PluginIcon';
import { RowMenu } from '../ui/RowMenu';
import { StatusBadge } from '../ui/status';
import SpaceForm from './SpaceForm';
import DocumentView from './DocumentView';
import SpaceView from './SpaceView';

const path = (id: string, action: string) => `/admin/spaces/${encodeURIComponent(id)}/${action}`;

export default function Spaces({ id }: { id?: string }) {
  if (!id) return <SpaceList />;
  if (id === 'new') return <SpaceForm />;
  if (id.startsWith('new:')) return <SpaceForm name={id.slice(4)} />;  // spaces/new:My first space opens the form named
  if (id.startsWith('edit:')) return <SpaceForm id={id.slice(5)} />;
  if (id.startsWith('source:')) return <SpaceForm source={id.slice(7)} />;  // a template: the form opens with that connector
  if (id.startsWith('doc:')) {
    const [space, ...rest] = id.slice(4).split('/');
    return <DocumentView space={space} document={rest.join('/')} />;
  }
  const [space, tab] = id.split('/');  // spaces/<id>/files opens that tab
  return <SpaceView id={space} tab={tab} />;
}

type SpaceRow = Status['spaces'][number];
// Where a new space's documents most often come from; never the server's own folder
const TEMPLATES = [{ id: 'upload', label: 'Uploads' }, { id: 'github', label: 'GitHub' }, { id: 'sitemap', label: 'Website' }];

function SpaceList() {
  const status = useApi<Status>('/admin/status');
  const go = useGo();
  const removed = useApi<{ spaces: string[] }>('/admin/console/spaces-removed');
  useLive(status.refresh);
  const restore = async (id: string) => {
    await notify(api(`/admin/console/spaces/${encodeURIComponent(id)}/reset`, 'POST'), `Restored ${id}, syncing now`);
    removed.refresh();
    status.refresh();
  };
  const all = status.data?.spaces ?? [];
  const canCreate = session.can('spaces:create');  // with no spaces the hero is the empty state
  const list = useListing(all, {
    search: (s) => [s.space_id, s.name, s.description],
    sorts: { name: (s) => (s.name ?? s.space_id).toLowerCase(), documents: (s) => s.document_count,
      synced: (s) => s.last_sync?.synced_at ?? '' },
    sort: ['name', 'asc'],
  });

  const [view, setView] = useState('cards');
  const snapshot = async (id: string) => {
    await notify(api(path(id, 'snapshot'), 'POST'), `Saved a snapshot of ${id}`);
    status.reload();
  };

  const columns: Column<SpaceRow>[] = [
    {
      key: 'name', title: 'Name', sortable: true, width: '38%',
      render: (space) => (
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={500} truncate>{space.name ?? space.space_id}</Text>
          <Text size="xs" c="dimmed" truncate>{space.description || space.space_id}</Text>
        </div>
      ),
    },
    { key: 'documents', title: 'Documents', sortable: true, align: 'right', render: (space) => <span className="tabular">{space.document_count.toLocaleString()}</span> },
    {
      key: 'version', title: 'Version',
      render: (space) => (
        <Group gap={6} wrap="nowrap">
          <span className="mono">{space.version ?? '—'}</span>
          {space.pinned && <Tooltip label="Rolled back; syncs are paused"><Badge color="yellow">Pinned</Badge></Tooltip>}
        </Group>
      ),
    },
    {
      key: 'synced', title: 'Last sync', sortable: true,
      render: (space) => (space.last_sync?.failed_connectors?.length
        ? <Tooltip label={space.last_sync.failed_connectors.join(', ')}><span><StatusBadge tone="danger">Sync failed</StatusBadge></span></Tooltip>
        : <Text size="sm" c="dimmed" component="span"><TimeAgo iso={space.last_sync?.synced_at} /></Text>),
    },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 120,
      render: (space) => (
        <RowMenu label={space.name ?? space.space_id} actions={[
          { key: 'edit', label: 'Edit', icon: <Pencil size={14} />, onClick: () => go('spaces', `edit:${space.space_id}`) },
          { key: 'snapshot', label: 'Save snapshot', icon: <Camera size={14} />, onClick: () => snapshot(space.space_id) },
          { key: 'copy', label: 'Copy ID', icon: <Copy size={14} />, onClick: () => void notify(navigator.clipboard.writeText(space.space_id), 'Space ID copied') },
        ]} />
      ),
    },
  ];

  return (
    <Page title="Spaces" description="Documents your agents can search."
      actions={
        <>
          <Button variant="default" leftSection={<RefreshCw size={14} />}
            onClick={() => notify(api('/admin/console/sync', 'POST', {}), 'Syncing every space in the background')}>
            Sync all
          </Button>
          <Button leftSection={<Plus size={14} />} onClick={() => go('spaces', 'new')}>New space</Button>
        </>
      }>
      {!!removed.data?.spaces.length && (
        <Alert color="gray" variant="light">
          <Group gap={8}>
            <Text size="sm">Removed spaces can be restored.</Text>
            {removed.data.spaces.map((id) => (
              <Button key={id} variant="default" onClick={() => restore(id)}>Restore {id}</Button>
            ))}
          </Group>
        </Alert>
      )}
      {canCreate && (
        <Hero title="Create a space for your agents" text="Add documents agents can search, in minutes."
          action={{ label: 'Create space', onClick: () => go('spaces', 'new') }}
          link={all.length > 0 ? { label: `${all.length} ${all.length === 1 ? 'space' : 'spaces'}`,
            onClick: () => document.getElementById('space-list')?.scrollIntoView({ behavior: 'smooth' }) } : undefined}
          sideLabel="Start with a template"
          tiles={TEMPLATES.map((t) => ({ id: t.id, label: t.label, onClick: () => go('spaces', `source:${t.id}`),
            icon: <PluginIcon name={t.id} kind="connector" size={28} /> }))} />
      )}
      {all.length === 0 && canCreate && !status.loading && !status.error ? null : (
      <div id="space-list">
      <ListShell state={{ loading: status.loading, error: status.error, count: all.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search spaces"
        toolbar={<ViewSwitch value={view} onChange={setView} />}
        empty={{ art: 'spaces', title: 'No spaces yet',
          description: 'Spaces hold what agents read.',
          action: <Button leftSection={<Plus size={14} />} onClick={() => go('spaces', 'new')}>New space</Button> }}>
        {view === 'table' ? (
          <DataTable label="Spaces" columns={columns} rows={all} listing={list} rowKey={(s) => s.space_id}
            onRowClick={(s) => go('spaces', s.space_id)} />
        ) : (
          <div className="cards">
            {list.filtered.map((s) => (
              <article key={s.space_id} className="card beam">
                <UnstyledButton className="card-body" onClick={() => go('spaces', s.space_id)}>
                  <Group gap={12} wrap="nowrap">
                    <Orb name={s.space_id} size={44} />
                    <div style={{ minWidth: 0 }}>
                      <Text fw={600} truncate>{s.name ?? s.space_id}</Text>
                      <Text size="xs" c="dimmed" className="mono" truncate>{s.space_id}</Text>
                    </div>
                  </Group>
                  <Text size="sm" c="dimmed" lineClamp={2} mih={44}>{s.description}</Text>
                  <Group justify="space-between">
                    <Text size="sm"><b className="card-figure">{s.document_count.toLocaleString()}</b> documents</Text>
                    {s.last_sync?.failed_connectors?.length ? <StatusBadge tone="danger">Sync failed</StatusBadge>
                      : <Text size="xs" c="dimmed">Synced <TimeAgo iso={s.last_sync?.synced_at} /></Text>}
                  </Group>
                </UnstyledButton>
                <div className="card-foot">
                  <Button variant="subtle" leftSection={<Pencil size={14} />} onClick={() => go('spaces', `edit:${s.space_id}`)}>Edit</Button>
                  <Button variant="subtle" leftSection={<Camera size={14} />} onClick={() => snapshot(s.space_id)}>Snapshot</Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </ListShell>
      </div>
      )}
    </Page>
  );
}
