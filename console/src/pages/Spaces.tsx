// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Avatar, Button, Space, Table, Tag, Tooltip, Typography } from '@arco-design/web-react';
import type { ColumnProps } from '@arco-design/web-react/es/Table';
import { Camera, Database, Eye, Plus, RefreshCw } from '../icons';
import { api, type Status, useApi, useLive } from '../api';
import { ListShell, ACCENT, tint, Page, relativeTime, useGo, useListing, useNotice, rowAction } from '../ui';
import SpaceForm from './SpaceForm';
import DocumentView from './DocumentView';
import SpaceView from './SpaceView';

const path = (id: string, action: string) => `/admin/spaces/${encodeURIComponent(id)}/${action}`;

export default function Spaces({ id }: { id?: string }) {
  if (!id) return <SpaceList />;
  if (id === 'new') return <SpaceForm />;
  if (id.startsWith('edit:')) return <SpaceForm id={id.slice(5)} />;
  if (id.startsWith('doc:')) {
    const [space, ...rest] = id.slice(4).split('/');
    return <DocumentView space={space} document={rest.join('/')} />;
  }
  return <SpaceView id={id} />;
}

type SpaceRow = Status['spaces'][number];

function SpaceList() {
  const status = useApi<Status>('/admin/status');
  const go = useGo();
  const { notify, element } = useNotice();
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

  const columns: ColumnProps<SpaceRow>[] = [
    {
      title: 'Name', key: 'name', dataIndex: 'name', width: '40%', ...list.sortable('name'),
      render: (_, space) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <Avatar shape="square" size={36} style={{ fontSize: 16, backgroundColor: tint(0.12), color: ACCENT, flexShrink: 0 }}>
            {(space.name ?? space.space_id).charAt(0).toUpperCase()}
          </Avatar>
          <div style={{ minWidth: 0 }}>
            <Typography.Text style={{ display: 'block', fontWeight: 500 }}>{space.name ?? space.space_id}</Typography.Text>
            <Typography.Text type="secondary" style={{
              display: 'block', fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>
              {space.description || space.space_id}
            </Typography.Text>
          </div>
        </div>
      ),
    },
    { title: 'Documents', key: 'documents', dataIndex: 'documents', ...list.sortable('documents'), render: (_, space) => space.document_count },
    {
      title: 'Version', key: 'version',
      render: (_, space) => (
        <Space size={4}>
          <Tag size="small" bordered>{space.version ?? 'Unversioned'}</Tag>
          {space.pinned && <Tooltip content="Rolled back; syncs are paused"><Tag size="small" color="orange">Pinned</Tag></Tooltip>}
        </Space>
      ),
    },
    {
      title: 'Last sync', key: 'synced', dataIndex: 'synced', ...list.sortable('synced'),
      render: (_, space) => (space.last_sync?.failed_connectors?.length
        ? <Tooltip content={space.last_sync.failed_connectors.join(', ')}><Tag size="small" color="red">Failed</Tag></Tooltip>
        : relativeTime(space.last_sync?.synced_at)),
    },
    {
      title: <span hidden>Actions</span>, key: 'actions', align: 'right', width: 220,
      render: (_, space) => (
        <div onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <Space size={8}>
            <Button type="outline" size="small" icon={<Camera size={14} />} onClick={() => snapshot(space.space_id)}>Snapshot</Button>
            <Button type="outline" size="small" icon={<Eye size={14} />} onClick={() => go('spaces', space.space_id)}>View</Button>
          </Space>
        </div>
      ),
    },
  ];

  return (
    <Page title="Spaces" icon={<Database size={22} />}
      description="The collections your agents search, with their documents, files, connectors and versions. Updates arrive live."
      actions={
        <>
          <Button type="secondary" icon={<RefreshCw size={16} />}
            onClick={() => notify(api('/admin/console/sync', 'POST', {}), 'Syncing every space in the background')}>
            Sync All
          </Button>
          <Button type="primary" icon={<Plus size={16} />} onClick={() => go('spaces', 'new')}>Create space</Button>
        </>
      }>
      {!!removed.data?.spaces.length && (
        <Alert type="info" content={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span>Removed spaces the gateway started with can be restored with their original setup.</span>
            {removed.data.spaces.map((id) => (
              <Button key={id} size="small" type="outline" onClick={() => restore(id)}>Restore {id}</Button>
            ))}
          </div>
        } />
      )}
      <ListShell state={{ loading: status.loading, error: status.error, count: all.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search spaces"
        empty={{ illustration: <Database size={64} />, title: 'No spaces yet',
          description: 'Create a space, add files or connectors, and choose who may read it.',
          action: <Button type="primary" icon={<Plus size={16} />} onClick={() => go('spaces', 'new')}>Create space</Button> }}>
        <Table rowKey="space_id" columns={columns} {...list.tableProps}
          onRow={(space) => rowAction(() => go('spaces', space.space_id))} />
      </ListShell>
      {element}
    </Page>
  );
}
