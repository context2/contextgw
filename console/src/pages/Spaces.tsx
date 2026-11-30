// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Avatar, Button, Space, Table, Tag, Tooltip, Typography } from '@arco-design/web-react';
import type { ColumnProps } from '@arco-design/web-react/es/Table';
import { Camera, Copy, Database, Eye, Pencil, Plus, RefreshCw } from '../icons';
import { api, type Status, useApi, useLive } from '../api';
import { ListShell, ACCENT, tint, Page, TimeAgo, useGo, useListing, useNotice, rowAction } from '../ui';
import { IdChip } from '../ui/IdChip';
import { RowMenu } from '../ui/RowMenu';
import { StatusBadge } from '../ui/status';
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
      title: 'Name', key: 'name', dataIndex: 'name', width: '32%', ...list.sortable('name'),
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
              {space.description || 'No description'}
            </Typography.Text>
          </div>
        </div>
      ),
    },
    { title: 'ID', key: 'id', width: 200, render: (_, space) => <IdChip value={space.space_id} label="space ID" /> },
    { title: 'Documents', key: 'documents', dataIndex: 'documents', ...list.sortable('documents'), render: (_, space) => space.document_count },
    {
      title: 'Version', key: 'version',
      render: (_, space) => (
        <Space size={4}>
          <Tag size="small" bordered>{space.version ?? 'Unversioned'}</Tag>
          {space.pinned && <Tooltip content="Rolled back; syncs are paused"><span><StatusBadge tone="warning">Pinned</StatusBadge></span></Tooltip>}
        </Space>
      ),
    },
    {
      title: 'Last sync', key: 'synced', dataIndex: 'synced', ...list.sortable('synced'),
      render: (_, space) => (space.last_sync?.failed_connectors?.length
        ? <Tooltip content={space.last_sync.failed_connectors.join(', ')}><span><StatusBadge tone="danger">Failed</StatusBadge></span></Tooltip>
        : <TimeAgo iso={space.last_sync?.synced_at} />),
    },
    {
      title: <span hidden>Actions</span>, key: 'actions', align: 'right', width: 64,
      render: (_, space) => (
        <RowMenu label={space.name ?? space.space_id} actions={[
          { key: 'view', label: 'View', icon: <Eye size={14} />, onClick: () => go('spaces', space.space_id) },
          { key: 'edit', label: 'Edit', icon: <Pencil size={14} />, onClick: () => go('spaces', `edit:${space.space_id}`) },
          { key: 'snapshot', label: 'Save a snapshot', icon: <Camera size={14} />, onClick: () => snapshot(space.space_id) },
          { key: 'copy', label: 'Copy ID', icon: <Copy size={14} />, onClick: () => void navigator.clipboard.writeText(space.space_id) },
        ]} />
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
        search={list.search} onSearch={list.setSearch} placeholder="Search spaces" onRefresh={status.refresh}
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
