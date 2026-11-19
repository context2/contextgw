// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Form, Grid,
  IconButton, Link, ListingTable, MenuItem, Skeleton, Stack, Tab, Tabs, TextField, Tooltip, Typography,
} from '@wso2/oxygen-ui';
import {
  Camera, Database, FileText, History, Layers, Lock, Pencil, Plug, Plus, RefreshCw, RotateCcw, Trash, Users,
} from '@wso2/oxygen-ui-icons-react';
import { type ReactNode, useState } from 'react';
import { api, type SourceConfig, type SpaceDetail, useApi, useLive } from '../api';
import { IconTile, ListShell, Accent, Page, relativeTime, Stat, useGo, useListing, useNotice } from '../ui';
import { AddSource, sourceInfo, sourceSummary, spaceConfig } from './SpaceForm';
import SpaceFiles from './SpaceFiles';

type Notify = ReturnType<typeof useNotice>['notify'];
const grant = (g: string) => (g === '*' ? 'Everyone' : g);

export default function SpaceView({ id }: { id: string }) {
  const view = useApi<SpaceDetail>(`/admin/console/spaces/${encodeURIComponent(id)}`);
  const go = useGo();
  const [tab, setTab] = useState('documents');
  const { notify, element } = useNotice();
  const space = view.data;
  const syncing = !!space && !space.last_sync;
  useLive(view.refresh);
  const [busy, setBusy] = useState(false);
  const act = async (path: string, success: string) => {
    setBusy(true);
    try { await notify(api(path, 'POST'), success); } finally { setBusy(false); }
    view.refresh();
  };
  const connectUploads = async () => {
    if (!space) return;
    const config = { ...spaceConfig(space), sources: [...space.editable_sources, { type: 'upload' as const }] };
    await notify(api(`/admin/console/spaces/${encodeURIComponent(id)}`, 'PUT', config), 'Connected an Upload source');
    view.refresh();
  };
  const reset = () => act(`/admin/console/spaces/${encodeURIComponent(id)}/reset`, 'Reset to the original setup, syncing now');

  return (
    <Page title={space?.name ?? id} icon={<Database size={22} />} back={{ label: 'Spaces', onClick: () => go('spaces') }}
      description={space?.description || 'A space your agents search.'}
      actions={
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" startIcon={<RefreshCw size={16} />} disabled={!space || busy}
            onClick={async () => {
              await notify(api('/admin/console/sync', 'POST', { space_id: id }), 'Syncing in the background');
            }}>
            Sync Now
          </Button>
          <Tooltip title="Re-index every document, even unchanged ones">
            <span>
              <Button variant="outlined" disabled={!space || busy}
                onClick={() => notify(api('/admin/console/sync', 'POST', { space_id: id, force: true }), 'Re-indexing in the background')}>
                Re-index
              </Button>
            </span>
          </Tooltip>
          <Button variant="outlined" startIcon={<Camera size={16} />} disabled={!space || busy}
            onClick={() => act(`/admin/spaces/${encodeURIComponent(id)}/snapshot`, 'Saved a snapshot')}>
            Snapshot
          </Button>
          <Button variant="contained" startIcon={<Pencil size={16} />} disabled={!space}
            onClick={() => go('spaces', `edit:${id}`)}>
            Edit
          </Button>
        </Stack>
      }>
      {view.error && <Alert severity="error">{view.error}</Alert>}
      {!space && !view.error && <Skeleton variant="rounded" height={320} />}
      {space && (
        <>
          {syncing && (
            <Alert severity="info" icon={<Accent><RefreshCw size={18} /></Accent>}>
              Syncing this space for the first time. Documents appear here as soon as it finishes.
            </Alert>
          )}
          {space.pinned && (
            <Alert severity="warning">
              This space is pinned to {space.active} after a rollback, so syncs leave it alone. Resume syncs from the
              Versions tab.
            </Alert>
          )}
          <Grid container spacing={2}>
            <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
              <Stat label="Documents" value={space.documents.length} icon={<FileText size={22} />} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
              <Stat label="Chunks" value={space.documents.reduce((n, d) => n + d.chunks, 0)} icon={<Layers size={22} />} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
              <Stat label={space.pinned ? 'Serving version (pinned)' : 'Serving version'} value={space.active ?? 'Unversioned'}
                icon={<History size={22} />} />
            </Grid>
            <Grid size={{ xs: 12, sm: 6, lg: 3 }}>
              <Stat label={space.last_sync?.failed_connectors?.length ? 'Last sync (a source failed)' : 'Last sync'}
                value={relativeTime(space.last_sync?.synced_at)} icon={<RefreshCw size={22} />} />
            </Grid>
          </Grid>
          <Card variant="outlined">
            <Tabs value={tab} onChange={(_e, value) => setTab(value)} sx={{ px: 2, borderBottom: 1, borderColor: 'divider' }}>
              <Tab value="documents" label={`Documents (${space.documents.length})`} />
              <Tab value="files" label="Files" />
              <Tab value="sources" label={`Connectors (${space.sources.filter((s) => s.type !== 'upload').length})`} />
              <Tab value="versions" label={`Versions (${space.versions.length})`} />
              <Tab value="access" label="Access" />
            </Tabs>
            <CardContent sx={{ p: 3 }}>
              {tab === 'documents' && <Documents space={space} />}
              {tab === 'files' && <SpaceFiles space={space} notify={notify} onConnect={connectUploads} />}
              {tab === 'sources' && <Sources space={space} notify={notify} onChange={view.refresh} onReset={reset} />}
              {tab === 'versions' && <Versions space={space} notify={notify} onChange={view.reload} />}
              {tab === 'access' && <Access space={space} onEdit={() => go('spaces', `edit:${id}`)} onReset={reset}
                onDelete={async () => {
                  if (await notify(api(`/admin/console/spaces/${encodeURIComponent(id)}`, 'DELETE'), `Deleted ${space.name}`)) go('spaces');
                }} />}
            </CardContent>
          </Card>
        </>
      )}
      {element}
    </Page>
  );
}

function Documents({ space }: { space: SpaceDetail }) {
  const go = useGo();
  const [source, setSource] = useState('all');
  const sources = [...new Set(space.documents.map((d) => d.source ?? 'unknown'))].sort();
  const chosen = space.documents.filter((d) => source === 'all' || (d.source ?? 'unknown') === source);
  const list = useListing(chosen, {
    search: (d) => [d.title, d.document_id, d.source, ...d.read],
    sorts: { title: (d) => d.title.toLowerCase(), chunks: (d) => d.chunks, updated: (d) => d.last_updated ?? '' },
    sort: ['title', 'asc'],
  });
  const open = (d: { document_id: string }) => go('spaces', `doc:${space.space_id}/${d.document_id}`);
  return (
    <ListShell state={{ loading: false, count: space.documents.length, filtered: list.filtered.length }}
      search={list.search} onSearch={list.setSearch} placeholder="Search documents"
      empty={{ illustration: <FileText size={64} />, title: 'No documents yet',
        description: 'Upload files from the Files tab, or add a connector; documents appear here as soon as they are indexed.' }}
      toolbar={
        <Stack direction="row" spacing={1}>
          <TextField select size="small" value={source} onChange={(e) => setSource(e.target.value)}
            slotProps={{ htmlInput: { 'aria-label': 'Source' } }} sx={{ minWidth: 160 }}>
            <MenuItem value="all">All sources</MenuItem>
            {sources.map((s) => <MenuItem key={s} value={s}>{s}</MenuItem>)}
          </TextField>
        </Stack>
      }>
      <ListingTable.Container disablePaper>
        <ListingTable variant="card">
          <ListingTable.Head>
            <ListingTable.Row>
              <ListingTable.Cell width="40%">{list.sortLabel('title', 'Document')}</ListingTable.Cell>
              <ListingTable.Cell>Source</ListingTable.Cell>
              <ListingTable.Cell>Who may read</ListingTable.Cell>
              <ListingTable.Cell>{list.sortLabel('chunks', 'Chunks')}</ListingTable.Cell>
              <ListingTable.Cell align="right">{list.sortLabel('updated', 'Updated')}</ListingTable.Cell>
            </ListingTable.Row>
          </ListingTable.Head>
          <ListingTable.Body>
            {list.rows.map((d) => (
              <ListingTable.Row key={d.document_id} variant="card" hover onClick={() => open(d)} sx={{ cursor: 'pointer' }}>
                <ListingTable.Cell>
                  <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                    <IconTile><FileText size={18} /></IconTile>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography variant="body2" fontWeight={500}>{d.title}</Typography>
                      {d.source_url?.startsWith('http')
                        ? <Link href={d.source_url} target="_blank" rel="noreferrer" variant="caption"
                          onClick={(e) => e.stopPropagation()}>{d.document_id}</Link>
                        : <Typography variant="caption" color="text.secondary">{d.document_id}</Typography>}
                    </Box>
                  </Stack>
                </ListingTable.Cell>
                <ListingTable.Cell><Chip size="small" variant="outlined" label={d.source ?? 'unknown'} /></ListingTable.Cell>
                <ListingTable.Cell>
                  <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
                    {d.read.includes('*') ? <Chip size="small" label="Everyone" />
                      : d.read.map((g) => <Chip key={g} size="small" color="warning" variant="outlined" icon={<Lock size={12} />} label={g} />)}
                  </Stack>
                </ListingTable.Cell>
                <ListingTable.Cell>{d.chunks}</ListingTable.Cell>
                <ListingTable.Cell align="right">
                  <Tooltip title={d.last_updated ? new Date(d.last_updated).toLocaleString() : ''}>
                    <span>{relativeTime(d.last_updated)}</span>
                  </Tooltip>
                </ListingTable.Cell>
              </ListingTable.Row>
            ))}
          </ListingTable.Body>
        </ListingTable>
      </ListingTable.Container>
      {list.pagination}
    </ListShell>
  );
}

function Versions({ space, notify, onChange }: { space: SpaceDetail; notify: Notify; onChange: () => void }) {
  const [confirm, setConfirm] = useState<{ title: string; body: string; label: string; run: () => void } | null>(null);
  const path = (action: string) => `/admin/spaces/${encodeURIComponent(space.space_id)}/${action}`;
  const act = async (action: string, success: string) => {
    await notify(api(path(action), 'POST'), success);
    onChange();
  };
  const list = [...space.versions].reverse();
  return (
    <Form.Section>
      <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'flex-start', mb: 2 }}>
        <Stack spacing={0.5}>
          <Form.Subheader>Versions</Form.Subheader>
          <Typography variant="body2" color="text.secondary">
            Each sync that changes the space builds a version, served only if every source succeeded. Rolling back
            serves an earlier one and pauses syncs. Labelled snapshots are never pruned.
          </Typography>
        </Stack>
        {space.pinned && <Button variant="contained" size="small" onClick={() => act('resume', 'Syncs resumed')}>Resume syncs</Button>}
      </Stack>
      {list.length === 0 ? (
        <Box sx={{ border: '1px dashed', borderColor: 'divider', borderRadius: 1 }}>
          <ListingTable.EmptyState illustration={<Accent><History size={48} /></Accent>} title="No versions yet"
            description="The next sync that changes this space creates the first version." />
        </Box>
      ) : (
        <Stack spacing={1.25}>
          {list.map((v) => {
            const serving = v.version === space.active;
            return (
              <Card key={v.version} variant="outlined" sx={{ display: 'flex', alignItems: 'center', gap: 2, px: 2, py: 1.5,
                borderColor: serving ? 'primary.main' : undefined }}>
                <IconTile><History size={18} /></IconTile>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                    <Typography variant="body2" fontWeight={600}>{v.version}</Typography>
                    {v.label && <Chip size="small" label={v.label} />}
                    {serving && <Chip size="small" color="primary" label="Serving" />}
                  </Stack>
                  <Typography variant="caption" color="text.secondary">
                    {v.documents} documents · created {relativeTime(v.created)}
                  </Typography>
                </Box>
                {!serving && (
                  <Button size="small" variant="outlined" startIcon={<RotateCcw size={14} />}
                    onClick={() => setConfirm({
                      title: `Roll back to ${v.version}?`, label: 'Roll back',
                      body: 'Agents are served this version at once, and syncs pause until you resume them.',
                      run: () => act(`rollback?to=${v.version}`, `Serving ${v.version}; syncs are paused`),
                    })}>
                    Roll back
                  </Button>
                )}
              </Card>
            );
          })}
        </Stack>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Form.Section>
  );
}

function Sources({ space, notify, onChange, onReset }: {
  space: SpaceDetail; notify: Notify; onChange: () => void; onReset: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<{ title: string; body: string; label: string; run: () => void } | null>(null);
  const failed = space.last_sync?.failed_connectors ?? [];
  const kept = space.inherited_sources.filter((s) => s.kept).map((s) => s.index);
  const connectors = space.editable_sources.map((s, i) => ({ s, i })).filter(({ s }) => s.type !== 'upload');
  const total = kept.length + connectors.length;

  const save = async (change: { inherited?: number[]; sources?: SourceConfig[] }, success: string) => {
    const config = { ...spaceConfig(space), inherited: kept, sources: space.editable_sources, ...change };
    await notify(api(`/admin/console/spaces/${encodeURIComponent(space.space_id)}`, 'PUT', config), success);
    onChange();
  };
  const disconnect = (label: string, run: () => void) => setConfirm({
    title: `Disconnect ${label}?`, label: 'Disconnect', run,
    body: 'The documents that came from it are removed from this space at once. The source itself is not touched.',
  });

  return (
    <Form.Section>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'flex-start', mb: 2 }}>
        <Stack spacing={0.5}>
          <Form.Subheader>Connectors</Form.Subheader>
          <Typography variant="body2" color="text.secondary">
            External systems this space syncs documents from: GitHub, Confluence or a JSON API. Each change
            syncs the space, and a version is served only when every connector succeeds.
          </Typography>
        </Stack>
        <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
          {space.overridden && (
            <Button variant="outlined" size="small" startIcon={<RotateCcw size={16} />} onClick={() => setConfirm({
              title: 'Reset to the original setup?', label: 'Reset', run: onReset,
              body: 'Access, chunking and sources go back to how this space started, and it syncs again.',
            })}>
              Reset to original
            </Button>
          )}
          <Button variant="contained" size="small" startIcon={<Plus size={16} />} onClick={() => setAdding(true)} disabled={adding}>
            Add connector
          </Button>
        </Stack>
      </Stack>
      <Box sx={{ mb: adding ? 2 : 0, '& > section': { mt: 0 } }}>
        <AddSource open={adding} onClose={() => setAdding(false)} notify={notify}
          onAdd={(s) => { setAdding(false); save({ sources: [...space.editable_sources, s] }, `Connected ${sourceInfo(s.type).label}, syncing now`); }} />
      </Box>
      {failed.length > 0 && (
        <Alert severity="error" sx={{ mb: 2 }}>The last sync could not read {failed.join(', ')}.</Alert>
      )}
      {total === 0 && space.inherited_sources.length === 0 ? (adding ? null : (
        <Box sx={{ border: '1px dashed', borderColor: 'divider', borderRadius: 1 }}>
          <ListingTable.EmptyState illustration={<Accent><Plug size={48} /></Accent>} title="No connectors yet"
            description="Connect a GitHub repository, Confluence space or JSON API. To add your own files, use the Files tab."
            action={<Button variant="contained" startIcon={<Plus size={16} />} onClick={() => setAdding(true)}>Add connector</Button>} />
        </Box>
      )) : (
        <Stack spacing={1.25}>
          {space.inherited_sources.map((s) => (
            <SourceRow key={`original-${s.index}`} type={s.type} target={s.target ?? '—'} origin="Original"
              failed={failed.includes(s.type)} disconnected={!s.kept}
              onDisconnect={() => disconnect(sourceInfo(s.type).label, () =>
                save({ inherited: kept.filter((i) => i !== s.index) }, 'Disconnected, syncing now'))}
              onReconnect={() => save({ inherited: [...kept, s.index] }, 'Reconnected, syncing now')} />
          ))}
          {connectors.map(({ s, i }) => (
            <SourceRow key={`console-${i}`} type={s.type} target={sourceSummary(s)} origin="Added"
              failed={failed.includes(s.type === 'json' ? s.name : s.type)}
              onDisconnect={() => disconnect(sourceInfo(s.type).label, () =>
                save({ sources: space.editable_sources.filter((_, j) => j !== i) }, 'Disconnected, syncing now'))} />
          ))}
        </Stack>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Form.Section>
  );
}

function SourceRow(props: {
  type: string; target: string; origin: string; failed?: boolean; disconnected?: boolean;
  onDisconnect: () => void; onReconnect?: () => void; action?: ReactNode;
}) {
  const info = sourceInfo(props.type);
  return (
    <Card variant="outlined" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.5,
      opacity: props.disconnected ? 0.6 : 1 }}>
      <IconTile size={36}>{info.icon}</IconTile>
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
          <Typography variant="body2" fontWeight={600}>{info.label}</Typography>
          <Chip size="small" variant="outlined" label={props.origin} />
        </Stack>
        <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontFamily: 'monospace' }}>
          {props.target}
        </Typography>
      </Box>
      {props.disconnected ? (
        <>
          <Chip size="small" variant="outlined" label="Disconnected" />
          <Button size="small" variant="outlined" onClick={props.onReconnect}>Reconnect</Button>
        </>
      ) : (
        <>
          {props.action}
          <Chip size="small" variant="outlined" color={props.failed ? 'error' : 'default'} label={props.failed ? 'Failed' : 'Connected'} />
          <Tooltip title="Disconnect" placement="top" arrow>
            <IconButton size="small" aria-label={`Disconnect ${info.label} source`} onClick={props.onDisconnect}>
              <Accent><Trash size={14} /></Accent>
            </IconButton>
          </Tooltip>
        </>
      )}
    </Card>
  );
}

function Confirm({ state, onClose }: {
  state: { title: string; body: string; label: string; run: () => void } | null; onClose: () => void;
}) {
  return (
    <Dialog open={!!state} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{state?.title}</DialogTitle>
      <DialogContent><Typography variant="body2">{state?.body}</Typography></DialogContent>
      <DialogActions sx={{ justifyContent: 'flex-start', px: 3, pb: 2 }}>
        <Button variant="contained" onClick={() => { onClose(); state?.run(); }}>{state?.label}</Button>
        <Button variant="outlined" onClick={onClose}>Cancel</Button>
      </DialogActions>
    </Dialog>
  );
}

function Access({ space, onEdit, onDelete, onReset }: {
  space: SpaceDetail; onEdit: () => void; onDelete: () => void; onReset: () => void;
}) {
  const [confirm, setConfirm] = useState<{ title: string; body: string; label: string; run: () => void } | null>(null);
  const original = space.managed === 'config';
  return (
    <Stack spacing={3}>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Stack spacing={0.5}>
          <Form.Subheader>Access</Form.Subheader>
          <Typography variant="body2" color="text.secondary">
            {original && space.overridden
              ? 'Changed since the gateway started. Changes apply at once, and you can reset to the original setup at any time.'
              : 'Changes apply at once.'}
          </Typography>
        </Stack>
        <Stack direction="row" spacing={1} sx={{ flexShrink: 0 }}>
          {space.overridden && (
            <Button variant="outlined" size="small" startIcon={<RotateCcw size={16} />} onClick={() => setConfirm({
              title: 'Reset to the original setup?', label: 'Reset', run: onReset,
              body: 'Access, chunking and sources go back to how this space started, and it syncs again.',
            })}>
              Reset to original
            </Button>
          )}
          <Button variant="contained" size="small" startIcon={<Pencil size={16} />} onClick={onEdit}>Edit access</Button>
        </Stack>
      </Stack>
      <Grid container spacing={2}>
        <Grid size={{ xs: 12, md: 4 }}>
          <Fact icon={<Users size={18} />} title="Who May Read" hint="Documents can narrow this further">
            {space.read.length ? space.read.map((g) => <Chip key={g} size="small" label={grant(g)} />)
              : <Typography variant="body2" color="text.secondary">No one</Typography>}
          </Fact>
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <Fact icon={<Lock size={18} />} title="Who May Write" hint="Ingest and delete documents">
            {space.write.length ? space.write.map((g) => <Chip key={g} size="small" label={grant(g)} />)
              : <Typography variant="body2" color="text.secondary">No one, so it only changes through sync</Typography>}
          </Fact>
        </Grid>
        <Grid size={{ xs: 12, md: 4 }}>
          <Fact icon={<Layers size={18} />} title="Chunking" hint="How documents are split for search">
            <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <Chip size="small" label={{ headings: 'By heading', whole: 'Whole document', code: 'By definition' }[space.chunker] ?? space.chunker} />
              {space.chunk_effective.size != null && (
                <Chip size="small" variant="outlined"
                  label={`${space.chunk_effective.size.toLocaleString()} chars · ${(space.chunk_effective.overlap ?? 0).toLocaleString()} overlap${space.chunk_size == null && space.chunk_overlap == null ? ' (default)' : ''}`} />
              )}
            </Stack>
          </Fact>
        </Grid>
      </Grid>
      <Card variant="outlined">
        <CardContent>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'center' }, justifyContent: 'space-between' }}>
            <Box>
              <Typography variant="subtitle2" fontWeight={600}>Delete This Space</Typography>
              <Typography variant="body2" color="text.secondary">
                Removes the space and every document in it. Agents lose access at once.
              </Typography>
            </Box>
            <Button variant="outlined" startIcon={<Trash size={16} />} onClick={() => setConfirm({
              title: `Delete ${space.name}?`, label: 'Delete space', run: onDelete,
              body: `Its ${space.documents.length} documents are removed from CX. The connected systems themselves are not touched.${
                original ? ' You can restore it later from the Spaces page.' : ''}`,
            })}>
              Delete space
            </Button>
          </Stack>
        </CardContent>
      </Card>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Stack>
  );
}

function Fact(props: { icon: React.ReactNode; title: string; hint: string; children: React.ReactNode }) {
  return (
    <Card variant="outlined" sx={{ height: '100%' }}>
      <CardContent>
        <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 1.5 }}>
          <IconTile size={32}>{props.icon}</IconTile>
          <Box>
            <Typography variant="subtitle2" fontWeight={600}>{props.title}</Typography>
            <Typography variant="caption" color="text.secondary">{props.hint}</Typography>
          </Box>
        </Stack>
        <Stack direction="row" spacing={0.75} useFlexGap sx={{ flexWrap: 'wrap' }}>{props.children}</Stack>
      </CardContent>
    </Card>
  );
}
