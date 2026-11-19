// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// A listing page, like Agent Manager's: search above a card table, row actions on hover; a row opens the space.
import { Alert, Avatar, Box, Button, Chip, ListingTable, Stack, Tooltip, Typography } from '@wso2/oxygen-ui';
import { Camera, Database, Eye, Plus } from '@wso2/oxygen-ui-icons-react';
import { api, type Status, useApi, useLive } from '../api';
import { ListShell, ACCENT, tint, Page, relativeTime, useGo, useListing, useNotice, rowAction } from '../ui';
import SpaceForm from './SpaceForm';
import DocumentView from './DocumentView';
import SpaceView from './SpaceView';

const path = (id: string, action: string) => `/admin/spaces/${encodeURIComponent(id)}/${action}`;

/** `id` routes within Spaces: none for the list, `new` to create, `edit:<space>` to edit, or a space to view. */
export default function Spaces({ id }: { id?: string }) {
  if (!id) return <SpaceList />;
  if (id === 'new') return <SpaceForm />;
  if (id.startsWith('edit:')) return <SpaceForm id={id.slice(5)} />;
  if (id.startsWith('doc:')) { // doc:<space>/<document>
    const [space, ...rest] = id.slice(4).split('/');
    return <DocumentView space={space} document={rest.join('/')} />;
  }
  return <SpaceView id={id} />;
}

function SpaceList() {
  const status = useApi<Status>('/admin/status');
  const go = useGo();
  const { notify, element } = useNotice();
  const removed = useApi<{ spaces: string[] }>('/admin/console/spaces-removed');
  useLive(status.refresh); // syncs and writes arrive as server-sent events, so the list stays current by itself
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

  return (
    <Page title="Spaces" icon={<Database size={22} />}
      description="The collections your agents search, with their documents, files, connectors and versions. Updates arrive live."
      actions={<Button variant="contained" startIcon={<Plus size={16} />} onClick={() => go('spaces', 'new')}>Create space</Button>}>
      {!!removed.data?.spaces.length && (
        <Alert severity="info">
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ alignItems: { sm: 'center' } }} useFlexGap>
            <span>Removed spaces the gateway started with can be restored with their original setup.</span>
            {removed.data.spaces.map((id) => (
              <Button key={id} size="small" variant="outlined" onClick={() => restore(id)}>Restore {id}</Button>
            ))}
          </Stack>
        </Alert>
      )}
      <ListShell state={{ loading: status.loading, error: status.error, count: all.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search spaces"
        empty={{ illustration: <Database size={64} />, title: 'No spaces yet',
          description: 'Create a space, add files or connectors, and choose who may read it.',
          action: <Button variant="contained" startIcon={<Plus size={16} />} onClick={() => go('spaces', 'new')}>Create space</Button> }}>
        <ListingTable.Container disablePaper>
          <ListingTable variant="card">
            <ListingTable.Head>
              <ListingTable.Row>
                <ListingTable.Cell width="40%">{list.sortLabel('name', 'Name')}</ListingTable.Cell>
                <ListingTable.Cell>{list.sortLabel('documents', 'Documents')}</ListingTable.Cell>
                <ListingTable.Cell>Version</ListingTable.Cell>
                <ListingTable.Cell>{list.sortLabel('synced', 'Last sync')}</ListingTable.Cell>
                <ListingTable.Cell align="right" width="200px" />
              </ListingTable.Row>
            </ListingTable.Head>
            <ListingTable.Body>
              {list.rows.map((space) => (
                <ListingTable.Row key={space.space_id} variant="card" hover {...rowAction(() => go('spaces', space.space_id))}>
                  <ListingTable.Cell>
                    <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                      <Avatar variant="rounded" sx={{ width: 36, height: 36, fontSize: 16, bgcolor: tint(0.12), color: ACCENT }}>
                        {(space.name ?? space.space_id).charAt(0).toUpperCase()}
                      </Avatar>
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2" fontWeight={500}>{space.name ?? space.space_id}</Typography>
                        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                          {space.description || space.space_id}
                        </Typography>
                      </Box>
                    </Stack>
                  </ListingTable.Cell>
                  <ListingTable.Cell>{space.document_count}</ListingTable.Cell>
                  <ListingTable.Cell>
                    <Stack direction="row" spacing={0.5}>
                      <Chip size="small" variant="outlined" label={space.version ?? 'Unversioned'} />
                      {space.pinned && <Tooltip title="Rolled back; syncs are paused"><Chip size="small" color="warning" label="Pinned" /></Tooltip>}
                    </Stack>
                  </ListingTable.Cell>
                  <ListingTable.Cell>
                    {space.last_sync?.failed_connectors?.length
                      ? <Tooltip title={space.last_sync.failed_connectors.join(', ')}><Chip size="small" color="error" label="Failed" /></Tooltip>
                      : relativeTime(space.last_sync?.synced_at)}
                  </ListingTable.Cell>
                  <ListingTable.Cell align="right" onClick={(e) => e.stopPropagation()}>
                    <ListingTable.RowActions visibility="hover">
                      <Button variant="outlined" size="small" startIcon={<Camera size={14} />}
                        onClick={() => snapshot(space.space_id)}>Snapshot</Button>
                      <Button variant="outlined" size="small" startIcon={<Eye size={14} />}
                        onClick={() => go('spaces', space.space_id)}>View</Button>
                    </ListingTable.RowActions>
                  </ListingTable.Cell>
                </ListingTable.Row>
              ))}
            </ListingTable.Body>
          </ListingTable>
        </ListingTable.Container>
        {list.pagination}
      </ListShell>
      {element}
    </Page>
  );
}
