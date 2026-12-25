// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Badge, Button, Group, Text, Tooltip } from '../ui/kit';
import { Camera, Copy, Pencil, Plus, RefreshCw } from '../icons';
import { api, type Status, useApi, useLive } from '../api';
import { type Column, DataTable, ListShell, Page, TimeAgo, notify, useGo, useListing } from '../ui';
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
  if (id.startsWith('doc:')) {
    const [space, ...rest] = id.slice(4).split('/');
    return <DocumentView space={space} document={rest.join('/')} />;
  }
  const [space, tab] = id.split('/');  // spaces/<id>/files opens that tab
  return <SpaceView id={space} tab={tab} />;
}

type SpaceRow = Status['spaces'][number];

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
  const list = useListing(all, {
    search: (s) => [s.space_id, s.name, s.description],
    sorts: { name: (s) => (s.name ?? s.space_id).toLowerCase(), documents: (s) => s.document_count,
      synced: (s) => s.last_sync?.synced_at ?? '' },
    sort: ['name', 'asc'],
  });

  const snapshot = async (id: string) => {
    await notify(api(path(id, 'snapshot'), 'POST'), `Saved a snapshot of ${id}`);
    status.reload();
  };

  const columns: Column<SpaceRow>[] = [
    {
      key: 'name', title: 'Name', sortable: true, width: '44%',
      render: (space) => (
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={500} truncate>{space.name ?? space.space_id}</Text>
          <Text size="xs" c="dimmed" truncate>{space.description || space.space_id}</Text>
        </div>
      ),
    },
    { key: 'documents', title: 'Documents', sortable: true, align: 'right', width: '16%', render: (space) => <span className="tabular">{space.document_count.toLocaleString()}</span> },
    {
      key: 'version', title: 'Version', width: '16%',
      render: (space) => (
        <Group gap={6} wrap="nowrap">
          <span className="mono">{space.version ?? '—'}</span>
          {space.pinned && <Tooltip label="Rolled back; syncs are paused"><Badge color="yellow">Pinned</Badge></Tooltip>}
        </Group>
      ),
    },
    {
      key: 'synced', title: 'Last sync', sortable: true, width: '24%',
      render: (space) => (space.last_sync?.failed_connectors?.length
        ? <Tooltip label={space.last_sync.failed_connectors.join(', ')}><span><StatusBadge tone="danger">Sync failed</StatusBadge></span></Tooltip>
        : <Text size="sm" c="dimmed" component="span"><TimeAgo iso={space.last_sync?.synced_at} /></Text>),
    },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: '16%',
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
      <ListShell state={{ loading: status.loading, error: status.error, count: all.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search spaces" card
        actions={<Button leftSection={<Plus size={14} />} onClick={() => go('spaces', 'new')}>New space</Button>}
        empty={{ art: 'spaces', title: 'No spaces yet',
          description: 'Spaces hold what agents read.',
          action: <Button leftSection={<Plus size={14} />} onClick={() => go('spaces', 'new')}>New space</Button> }}>
        <DataTable label="Spaces" columns={columns.filter((c) => c.key !== 'version' || all.some((x) => x.version || x.pinned))} rows={all} listing={list} rowKey={(s) => s.space_id}
          onRowClick={(s) => go('spaces', s.space_id)} />
      </ListShell>
    </Page>
  );
}
