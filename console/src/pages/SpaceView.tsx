// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Grid, Link, Modal, Select, Skeleton, Space, Table, Tabs, Tag, Tooltip, Typography,
} from '@arco-design/web-react';
import type { ColumnProps } from '@arco-design/web-react/es/Table';
import {
  Camera, Copy, Database, ExternalLink, Eye, FileText, History, Layers, Lock, Pencil, Plug, Plus, RefreshCw, RotateCcw, Trash, Users,
} from '../icons';
import { type CSSProperties, type ReactNode, useState } from 'react';
import { api, type SourceConfig, type SpaceDetail, useApi, useLive } from '../api';
import { Accent, EmptyBlock, IconTile, ListShell, Meta, Page, rowAction, TimeAgo, useGo, useListing, useNotice } from '../ui';
import { EntityHeader } from '../ui/Entity';
import { IdChip } from '../ui/IdChip';
import { RowMenu } from '../ui/RowMenu';
import { StatusBadge } from '../ui/status';
import { AddSource, sourceInfo, sourceSummary, spaceConfig } from './SpaceForm';
import SpaceFiles from './SpaceFiles';

type Notify = ReturnType<typeof useNotice>['notify'];
type Doc = SpaceDetail['documents'][number];
type ConfirmState = { title: string; body: string; label: string; run: () => void; danger?: boolean };
const TABS: Record<string, string> = {
  documents: 'Documents', files: 'Files', sources: 'Connectors', versions: 'Versions', access: 'Access',
};
const grant = (g: string) => (g === '*' ? 'Everyone' : g);
const CAPTION: CSSProperties = { fontSize: 12 };
const MONO_LINE: CSSProperties = {
  display: 'block', fontSize: 12, fontFamily: 'var(--cx-mono)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
};

function Heading({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
      <div style={{ flex: 1, minWidth: 240 }}>
        <Typography.Title heading={6} style={{ margin: '0 0 4px' }}>{title}</Typography.Title>
        <Typography.Text type="secondary">{children}</Typography.Text>
      </div>
      {actions && <div className="cx-actions" style={{ flexShrink: 0 }}>{actions}</div>}
    </div>
  );
}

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

  const status = !space ? null : space.last_sync?.failed_connectors?.length
    ? <StatusBadge tone="danger">Last sync failed</StatusBadge> : space.pinned ? <StatusBadge tone="warning">Pinned</StatusBadge>
      : syncing ? <StatusBadge tone="neutral">Syncing</StatusBadge> : <StatusBadge tone="success">Healthy</StatusBadge>;

  return (
    <Page title={space?.name ?? id} icon={<Database size={22} />}
      crumbs={[{ label: 'Spaces', to: ['spaces'] }, { label: space?.name ?? id }, { label: TABS[tab] }]}
      description={space?.description || 'A space your agents search.'}
      tabs={(
        <Tabs className="cx-tabs-only" activeTab={tab} onChange={setTab} aria-label="Space sections">
          <Tabs.TabPane key="documents" title={`Documents${space ? ` (${space.documents.length})` : ''}`} />
          <Tabs.TabPane key="files" title="Files" />
          <Tabs.TabPane key="sources" title={`Connectors${space ? ` (${space.sources.filter((s) => s.type !== 'upload').length})` : ''}`} />
          <Tabs.TabPane key="versions" title={`Versions${space ? ` (${space.versions.length})` : ''}`} />
          <Tabs.TabPane key="access" title="Access" />
        </Tabs>
      )}
      actions={
        <>
          <Button type="secondary" icon={<RefreshCw size={16} />} disabled={!space || busy}
            onClick={async () => {
              await notify(api('/admin/console/sync', 'POST', { space_id: id }), 'Syncing in the background');
            }}>
            Sync Now
          </Button>
          <Button type="primary" icon={<Pencil size={16} />} disabled={!space}
            onClick={() => go('spaces', `edit:${id}`)}>
            Edit
          </Button>
          <RowMenu label={space?.name ?? id} actions={[
            { key: 'reindex', label: 'Re-index every document', icon: <RefreshCw size={14} />, disabled: !space || busy,
              onClick: () => notify(api('/admin/console/sync', 'POST', { space_id: id, force: true }), 'Re-indexing in the background') },
            { key: 'snapshot', label: 'Save a snapshot', icon: <Camera size={14} />, disabled: !space || busy,
              onClick: () => act(`/admin/spaces/${encodeURIComponent(id)}/snapshot`, 'Saved a snapshot') },
          ]} />
        </>
      }>
      {view.error && <Alert type="error" content={view.error} />}
      {!space && !view.error && <Card bordered><Skeleton animation text={{ rows: 6 }} /></Card>}
      {space && (
        <>
          {syncing && (
            <Alert type="info" icon={<Accent><RefreshCw size={18} /></Accent>}
              content="Syncing this space for the first time. Documents appear here as soon as it finishes." />
          )}
          {space.pinned && (
            <Alert type="warning" content={`This space is pinned to ${space.active} after a rollback, so syncs leave it alone. Resume syncs from the Versions tab.`} />
          )}
          <EntityHeader status={status} config={spaceConfig(space)} configTitle={`${space.name} configuration`} facts={[
            ['Space ID', <IdChip key="id" value={space.space_id} label="space ID" />],
            ['Documents', space.documents.length.toLocaleString()],
            ['Chunks', space.documents.reduce((n, d) => n + d.chunks, 0).toLocaleString()],
            [space.pinned ? 'Serving version (pinned)' : 'Serving version', space.active ?? 'Unversioned'],
            ['Last sync', <TimeAgo key="sync" iso={space.last_sync?.synced_at} />],
            ['Managed by', space.managed === 'console' ? 'This console' : 'Gateway configuration'],
          ]} />
          <Card bordered bodyStyle={{ padding: 24 }}>
            {tab === 'documents' && <Documents space={space} onRefresh={view.refresh} />}
            {tab === 'files' && <SpaceFiles space={space} notify={notify} onConnect={connectUploads} />}
            {tab === 'sources' && <Sources space={space} notify={notify} onChange={view.refresh} onReset={reset} />}
            {tab === 'versions' && <Versions space={space} notify={notify} onChange={view.reload} />}
            {tab === 'access' && (
              <Access space={space} onEdit={() => go('spaces', `edit:${id}`)} onReset={reset}
                onDelete={async () => {
                  if (await notify(api(`/admin/console/spaces/${encodeURIComponent(id)}`, 'DELETE'), `Deleted ${space.name}`)) go('spaces');
                }} />
            )}
          </Card>
        </>
      )}
      {element}
    </Page>
  );
}

function Documents({ space, onRefresh }: { space: SpaceDetail; onRefresh: () => void }) {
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
  const columns: ColumnProps<Doc>[] = [
    {
      title: 'Document', key: 'title', dataIndex: 'title', width: '32%', ...list.sortable('title'),
      render: (_, d) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <IconTile><FileText size={18} /></IconTile>
          <div style={{ minWidth: 0 }}>
            <Typography.Text style={{ display: 'block', fontWeight: 500 }}>{d.title}</Typography.Text>
            {d.source_url?.startsWith('http') && (
              <Link href={d.source_url} target="_blank" rel="noreferrer" style={{ ...CAPTION, padding: 0 }}
                onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>Open source</Link>
            )}
          </div>
        </div>
      ),
    },
    { title: 'ID', key: 'id', width: 200, render: (_, d) => <IdChip value={d.document_id} label="document ID" /> },
    { title: 'Source', key: 'source', render: (_, d) => <Tag size="small" bordered>{d.source ?? 'unknown'}</Tag> },
    {
      title: 'Who may read', key: 'read',
      render: (_, d) => (
        <Space size={4} wrap>
          {d.read.includes('*') ? <Tag size="small">Everyone</Tag>
            : d.read.map((g) => <Tag key={g} size="small" bordered icon={<Lock size={12} />}>{g}</Tag>)}
        </Space>
      ),
    },
    { title: 'Chunks', key: 'chunks', dataIndex: 'chunks', ...list.sortable('chunks') },
    { title: 'Updated', key: 'updated', dataIndex: 'updated', ...list.sortable('updated'), render: (_, d) => <TimeAgo iso={d.last_updated} /> },
    {
      title: <span hidden>Actions</span>, key: 'actions', align: 'right', width: 64,
      render: (_, d) => (
        <RowMenu label={d.title} actions={[
          { key: 'open', label: 'View', icon: <Eye size={14} />, onClick: () => open(d) },
          { key: 'copy', label: 'Copy ID', icon: <Copy size={14} />, onClick: () => void navigator.clipboard.writeText(d.document_id) },
          { key: 'source', label: 'Open source', icon: <ExternalLink size={14} />, disabled: !d.source_url?.startsWith('http'),
            onClick: () => window.open(d.source_url!, '_blank', 'noreferrer') },
        ]} />
      ),
    },
  ];
  return (
    <ListShell state={{ loading: false, count: space.documents.length, filtered: list.filtered.length }}
      search={list.search} onSearch={list.setSearch} placeholder="Search documents" onRefresh={onRefresh}
      empty={{ illustration: <FileText size={64} />, title: 'No documents yet',
        description: 'Upload files from the Files tab, or add a connector; documents appear here as soon as they are indexed.' }}
      toolbar={
        <Select value={source} onChange={setSource} aria-label="Source" style={{ width: 200 }}>
          <Select.Option value="all">All sources</Select.Option>
          {sources.map((s) => <Select.Option key={s} value={s}>{s}</Select.Option>)}
        </Select>
      }>
      <Table rowKey="document_id" columns={columns} {...list.tableProps} onRow={(d) => rowAction(() => open(d))} />
    </ListShell>
  );
}

function Versions({ space, notify, onChange }: { space: SpaceDetail; notify: Notify; onChange: () => void }) {
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const path = (action: string) => `/admin/spaces/${encodeURIComponent(space.space_id)}/${action}`;
  const act = async (action: string, success: string) => {
    await notify(api(path(action), 'POST'), success);
    onChange();
  };
  const list = [...space.versions].reverse();
  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Heading title="Versions"
        actions={space.pinned && <Button type="primary" size="small" onClick={() => act('resume', 'Syncs resumed')}>Resume syncs</Button>}>
        Each sync that changes the space builds a version, served only if every source succeeded. Rolling back
        serves an earlier one and pauses syncs. Labelled snapshots are never pruned.
      </Heading>
      {list.length === 0 ? (
        <EmptyBlock plain illustration={<History size={48} />} title="No versions yet"
          description="The next sync that changes this space creates the first version." />
      ) : (
        <Space direction="vertical" size={10} style={{ width: '100%' }}>
          {list.map((v) => {
            const serving = v.version === space.active;
            return (
              <Card key={v.version} bordered style={{ borderColor: serving ? 'rgb(var(--cx-success))' : undefined }}
                bodyStyle={{ display: 'flex', alignItems: 'center', gap: 16, padding: '12px 16px' }}>
                <IconTile><History size={18} /></IconTile>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <Space size={8} align="center">
                    <Typography.Text bold>{v.version}</Typography.Text>
                    {v.label && <Tag size="small">{v.label}</Tag>}
                    {serving && <StatusBadge tone="success">Serving</StatusBadge>}
                  </Space>
                  <Typography.Text type="secondary" style={{ ...CAPTION, display: 'block' }}>
                    <Meta items={[`${v.documents} documents`, <TimeAgo key="c" iso={v.created} action="Created" size="small" />]} />
                  </Typography.Text>
                </div>
                {!serving && (
                  <Button size="small" type="outline" icon={<RotateCcw size={14} />}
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
        </Space>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Space>
  );
}

function Sources({ space, notify, onChange, onReset }: {
  space: SpaceDetail; notify: Notify; onChange: () => void; onReset: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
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
    title: `Disconnect ${label}?`, label: 'Disconnect', run, danger: true,
    body: 'The documents that came from it are removed from this space at once. The source itself is not touched.',
  });

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <Heading title="Connectors" actions={
        <>
          {space.overridden && (
            <Button type="outline" size="small" icon={<RotateCcw size={16} />} onClick={() => setConfirm({
              title: 'Reset to the original setup?', label: 'Reset', run: onReset,
              body: 'Access, chunking and sources go back to how this space started, and it syncs again.',
            })}>
              Reset to original
            </Button>
          )}
          <Button type="primary" size="small" icon={<Plus size={16} />} onClick={() => setAdding(true)} disabled={adding}>
            Add connector
          </Button>
        </>
      }>
        External systems this space syncs documents from: GitHub, Confluence or a JSON API. Each change
        syncs the space, and a version is served only when every connector succeeds.
      </Heading>
      {adding && (
        <div style={{ marginTop: -16 }}>
          <AddSource open={adding} onClose={() => setAdding(false)} notify={notify}
            onAdd={(s) => { setAdding(false); save({ sources: [...space.editable_sources, s] }, `Connected ${sourceInfo(s.type).label}, syncing now`); }} />
        </div>
      )}
      {failed.length > 0 && (
        <Alert type="error" content={`The last sync could not read ${failed.join(', ')}.`} />
      )}
      {total === 0 && space.inherited_sources.length === 0 ? (adding ? null : (
        <EmptyBlock plain illustration={<Plug size={48} />} title="No connectors yet"
          description="Connect a GitHub repository, Confluence space or JSON API. To add your own files, use the Files tab."
          action={<Button type="primary" icon={<Plus size={16} />} onClick={() => setAdding(true)}>Add connector</Button>} />
      )) : (
        <Space direction="vertical" size={10} style={{ width: '100%' }}>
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
        </Space>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Space>
  );
}

function SourceRow(props: {
  type: string; target: string; origin: string; failed?: boolean; disconnected?: boolean;
  onDisconnect: () => void; onReconnect?: () => void; action?: ReactNode;
}) {
  const info = sourceInfo(props.type);
  return (
    <Card bordered style={{ opacity: props.disconnected ? 0.6 : 1 }}
      bodyStyle={{ display: 'flex', alignItems: 'center', gap: 12, padding: '12px 16px' }}>
      <IconTile size={36}>{info.icon}</IconTile>
      <div style={{ flex: 1, minWidth: 0 }}>
        <Space size={8} align="center">
          <Typography.Text bold>{info.label}</Typography.Text>
          <Tag size="small" bordered>{props.origin}</Tag>
        </Space>
        <Typography.Text type="secondary" style={MONO_LINE}>{props.target}</Typography.Text>
      </div>
      {props.disconnected ? (
        <>
          <Tag size="small" bordered>Disconnected</Tag>
          <Button size="small" type="outline" onClick={props.onReconnect}>Reconnect</Button>
        </>
      ) : (
        <>
          {props.action}
          <StatusBadge tone={props.failed ? 'danger' : 'success'}>{props.failed ? 'Failed' : 'Connected'}</StatusBadge>
          <Tooltip content="Disconnect" position="top">
            <Button size="small" type="text" aria-label={`Disconnect ${info.label} source`} icon={<Trash size={14} />}
              onClick={props.onDisconnect} />
          </Tooltip>
        </>
      )}
    </Card>
  );
}

function Confirm({ state, onClose }: { state: ConfirmState | null; onClose: () => void }) {
  return (
    <Modal visible={!!state} title={state?.title} onCancel={onClose} style={{ width: 440 }}
      onOk={() => { onClose(); state?.run(); }} okText={state?.label} cancelText="Cancel"
      okButtonProps={state?.danger ? { status: 'danger' } : undefined}>
      <Typography.Paragraph style={{ margin: 0 }}>{state?.body}</Typography.Paragraph>
    </Modal>
  );
}

function Access({ space, onEdit, onDelete, onReset }: {
  space: SpaceDetail; onEdit: () => void; onDelete: () => void; onReset: () => void;
}) {
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const original = space.managed === 'config';
  const none = (text: string) => <Typography.Text type="secondary">{text}</Typography.Text>;
  return (
    <Space direction="vertical" size={24} style={{ width: '100%' }}>
      <Heading title="Access" actions={
        <>
          {space.overridden && (
            <Button type="outline" size="small" icon={<RotateCcw size={16} />} onClick={() => setConfirm({
              title: 'Reset to the original setup?', label: 'Reset', run: onReset,
              body: 'Access, chunking and sources go back to how this space started, and it syncs again.',
            })}>
              Reset to original
            </Button>
          )}
          <Button type="primary" size="small" icon={<Pencil size={16} />} onClick={onEdit}>Edit access</Button>
        </>
      }>
        {original && space.overridden
          ? 'Changed since the gateway started. Changes apply at once, and you can reset to the original setup at any time.'
          : 'Changes apply at once.'}
      </Heading>
      <Grid.Row gutter={[16, 16]}>
        <Grid.Col xs={24} md={8}>
          <Fact icon={<Users size={18} />} title="Who May Read" hint="Documents can narrow this further">
            {space.read.length ? space.read.map((g) => <Tag key={g} size="small">{grant(g)}</Tag>) : none('No one')}
          </Fact>
        </Grid.Col>
        <Grid.Col xs={24} md={8}>
          <Fact icon={<Lock size={18} />} title="Who May Write" hint="Ingest and delete documents">
            {space.write.length ? space.write.map((g) => <Tag key={g} size="small">{grant(g)}</Tag>)
              : none('No one, so it only changes through sync')}
          </Fact>
        </Grid.Col>
        <Grid.Col xs={24} md={8}>
          <Fact icon={<Layers size={18} />} title="Chunking" hint="How documents are split for search">
            <Tag size="small">
              {{ headings: 'By heading', whole: 'Whole document', code: 'By definition' }[space.chunker] ?? space.chunker}
            </Tag>
            {space.chunk_effective.size != null && (
              <Tag size="small" bordered>
                {`${space.chunk_effective.size.toLocaleString()} characters, ${(space.chunk_effective.overlap ?? 0).toLocaleString()} overlap${space.chunk_size == null && space.chunk_overlap == null ? ' (default)' : ''}`}
              </Tag>
            )}
          </Fact>
        </Grid.Col>
      </Grid.Row>
      <Card bordered>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <div>
            <Typography.Text bold style={{ display: 'block' }}>Delete This Space</Typography.Text>
            <Typography.Text type="secondary">
              Removes the space and every document in it. Agents lose access at once.
            </Typography.Text>
          </div>
          <Button type="outline" status="danger" icon={<Trash size={16} />} onClick={() => setConfirm({
            title: `Delete ${space.name}?`, label: 'Delete space', run: onDelete, danger: true,
            body: `Its ${space.documents.length} documents are removed from CXT2. The connected systems themselves are not touched.${
              original ? ' You can restore it later from the Spaces page.' : ''}`,
          })}>
            Delete space
          </Button>
        </div>
      </Card>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Space>
  );
}

function Fact(props: { icon: ReactNode; title: string; hint: string; children: ReactNode }) {
  return (
    <Card bordered style={{ height: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
        <IconTile size={32}>{props.icon}</IconTile>
        <div>
          <Typography.Text bold style={{ display: 'block' }}>{props.title}</Typography.Text>
          <Typography.Text type="secondary" style={CAPTION}>{props.hint}</Typography.Text>
        </div>
      </div>
      <Space size={6} wrap>{props.children}</Space>
    </Card>
  );
}
