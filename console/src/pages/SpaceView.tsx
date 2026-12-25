// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import {
  ActionIcon, Alert, Badge, Button, Group, Select, Skeleton, Stack, Text, Tooltip,
} from '../ui/kit';
import {
  Braces, Camera, Copy, ExternalLink, Pencil, Plus, RefreshCw, RotateCcw, Trash, Upload,
} from '../icons';
import SpaceGuardrails from './SpaceGuardrails';
import { type ReactNode, useState } from 'react';
import { api, type SourceConfig, type SpaceDetail, useApi, useLive, session } from '../api';
import {
  type Column, Confirm, type ConfirmState, DataTable, EmptyBlock, ErrorBlock, Grants, ListShell, Page,
  Section, TimeAgo, notify, useGo, useListing,
} from '../ui';
import { ConfigDrawer } from '../ui/Entity';
import { DetailsCard, OverflowMenu } from '../ui/DetailParts';
import { IdChip } from '../ui/IdChip';
import { RowMenu } from '../ui/RowMenu';
import { StatusBadge } from '../ui/status';
import { AddSource, CHUNKERS, sourceInfo, sourceSummary, spaceConfig, useConnectorTypes } from './SpaceForm';
import SpaceFiles from './SpaceFiles';
import People from './spaces/People';
import { PluginIcon } from '../ui/PluginIcon';
import { Loading } from '../ui/Loading';
import { PageTabs, type TabItem, useTab } from '../ui/PageTabs';

type Doc = SpaceDetail['documents'][number];

export default function SpaceView({ id, tab: opened }: { id: string; tab?: string }) {
  const view = useApi<SpaceDetail>(`/admin/console/spaces/${encodeURIComponent(id)}`);
  const go = useGo();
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
    await notify(api(`/admin/console/spaces/${encodeURIComponent(id)}`, 'PUT', config), 'Uploads turned on');
    view.refresh();
  };
  const reset = () => act(`/admin/console/spaces/${encodeURIComponent(id)}/reset`, 'Reset to the original setup, syncing now');

  const missing = Object.keys(space?.last_sync?.not_installed ?? {}).length;
  const status = !space ? null : (space.last_sync?.failed_connectors?.length ?? 0) > missing
    ? <StatusBadge tone="danger">Last sync failed</StatusBadge> : missing ? <StatusBadge tone="warning">{session.saas() ? 'Not available yet' : 'Needs a module'}</StatusBadge> : space.pinned ? <StatusBadge tone="warning">Pinned</StatusBadge>
      : syncing ? <StatusBadge tone="neutral">Syncing</StatusBadge> : <StatusBadge tone="success">Healthy</StatusBadge>;
  const count = (n?: number) => (n !== undefined ? `${n}` : !view.error && <Skeleton component="span" display="inline-block" height={10} width={16} ml={6} />);

  const name = space?.name ?? (view.error ? id : '');
  const tabs: TabItem[] = [
    { value: 'documents', label: <>Documents<Text span c="dimmed" size="xs">{count(space?.documents.length)}</Text></> },
    { value: 'files', label: 'Files' },
    { value: 'sources', label: <>Connectors<Text span c="dimmed" size="xs">{count(space?.sources.filter((s) => s.type !== 'upload').length)}</Text></> },
    { value: 'guardrails', label: <>Guardrails<Text span c="dimmed" size="xs">{space ? space.guardrails?.length ? `${space.guardrails.length}` : '' : count()}</Text></> },
    { value: 'versions', label: <>Versions<Text span c="dimmed" size="xs">{count(space?.versions.length)}</Text></> },
    { value: 'people', label: 'People' },
    { value: 'access', label: 'Access' },
  ];
  const [tab, setTab] = useTab(tabs, opened);
  const [configOpen, setConfigOpen] = useState(false);
  return (
    <Page title={name} jump={false}
      heading={name ? <span className="detail-title">{name}{status}</span> : undefined}
      crumbs={[{ label: 'Spaces', to: ['spaces'] }, { label: name }]}
      description={space ? space.description || 'No description yet.' : undefined}
      tabs={<PageTabs id="space" tabs={tabs} value={tab} onChange={setTab} />}
      actions={
        <>
          <Button variant="default" leftSection={<RefreshCw size={14} />} disabled={!space || busy}
            onClick={() => notify(api('/admin/console/sync', 'POST', { space_id: id }), 'Syncing in the background')}>
            Sync
          </Button>
          <Button leftSection={<Pencil size={14} />} disabled={!space} onClick={() => go('spaces', `edit:${id}`)}>Edit</Button>
          {space && (
            <OverflowMenu label="More space actions" actions={[
              { key: 'reindex', label: 'Re-index all documents', icon: <RefreshCw size={16} />,
                onClick: () => void notify(api('/admin/console/sync', 'POST', { space_id: id, force: true }), 'Re-indexing in the background') },
              { key: 'snapshot', label: 'Save snapshot', icon: <Camera size={16} />, onClick: () => void act(`/admin/spaces/${encodeURIComponent(id)}/snapshot`, 'Saved a snapshot') },
              { key: 'config', label: 'View configuration', icon: <Braces size={16} />, onClick: () => setConfigOpen(true) },
            ]} />
          )}
        </>
      }>
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      {!space && !view.error && <Loading />}
      {space && (
        <>
          {syncing && <Alert color="gray" variant="light">First sync running. Documents appear soon.</Alert>}
          {space.pinned && (
            <Alert color="yellow" variant="light">
              Pinned to {space.active} after a rollback, so syncs pause. Resume them from Versions.
            </Alert>
          )}
          {Object.keys(space.last_sync?.not_installed ?? {}).length > 0 && (
            <MissingModules missing={space.last_sync?.not_installed ?? {}} onInstalled={() => {
              notify(api('/admin/console/sync', 'POST', { space_id: id }), 'Syncing in the background');
              view.refresh();
            }} />
          )}
          {tab === 'documents' && (
            <>
                <DetailsCard columns rows={[
                  ['Space ID', <IdChip key="id" value={space.space_id} label="space ID" />],
                  ['Documents', space.documents.length.toLocaleString()],
                  ['Passages', space.documents.reduce((n, d) => n + d.chunks, 0).toLocaleString()],
                  [space.pinned ? 'Serving (pinned)' : 'Serving', <span key="v" className="mono">{space.active ?? '\u2014'}</span>],
                  ['Last sync', <TimeAgo key="sync" iso={space.last_sync?.synced_at} />],
                  ['Managed by', space.managed === 'console' ? 'Console' : session.saas() ? 'Gateway' : 'Server settings'],
                ]} />
                <Documents space={space} onFiles={() => setTab('files')} />
            </>
          )}
          {tab === 'files' && <SpaceFiles space={space} onConnect={connectUploads} />}
          {tab === 'sources' && <Sources space={space} onChange={view.refresh} onReset={reset} />}
          {tab === 'guardrails' && <SpaceGuardrails space={space} onSaved={view.refresh} />}
          {tab === 'versions' && <Versions space={space} onChange={view.reload} />}
          {tab === 'people' && <People spaceId={id} />}
          {tab === 'access' && (
            <Access space={space} onEdit={() => go('spaces', `edit:${id}`)} onReset={reset}
              onDelete={async () => {
                if (await notify(api(`/admin/console/spaces/${encodeURIComponent(id)}`, 'DELETE'), `Deleted ${space.name}`)) go('spaces');
              }} />
          )}
          <ConfigDrawer title={`${space.name} configuration`} value={spaceConfig(space)} visible={configOpen} onClose={() => setConfigOpen(false)} />
        </>
      )}
    </Page>
  );
}

function Documents({ space, onFiles }: { space: SpaceDetail; onFiles: () => void }) {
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
  const columns: Column<Doc>[] = [
    {
      key: 'title', title: 'Document', sortable: true, width: '36%',
      render: (d) => (
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={500} truncate>{d.title}</Text>
          <Text size="xs" c="dimmed" truncate className="mono">{d.document_id}</Text>
        </div>
      ),
    },
    { key: 'source', width: '12%', title: 'Source', render: (d) => <Text size="sm" c="dimmed">{d.source ?? 'unknown'}</Text> },
    { key: 'read', width: '18%', title: 'Readable by', render: (d) => <Grants value={d.read} /> },
    { key: 'chunks', width: '10%', align: 'right' as const, title: 'Passages', sortable: true, render: (d) => <span className="tabular">{d.chunks}</span> },
    { key: 'updated', width: '16%', title: 'Updated', sortable: true, render: (d) => <Text size="sm" c="dimmed" component="span"><TimeAgo iso={d.last_updated} /></Text> },
    {
      key: 'actions', width: '10%', align: 'right' as const, title: <span className="sr-only">Actions</span>,
      render: (d) => (
        <RowMenu label={d.title} actions={[
          { key: 'copy', label: 'Copy ID', icon: <Copy size={14} />, onClick: () => void notify(navigator.clipboard.writeText(d.document_id), 'Document ID copied') },
          { key: 'source', label: 'Open original', icon: <ExternalLink size={14} />, disabled: !d.source_url?.startsWith('http'),
            onClick: () => window.open(d.source_url!, '_blank', 'noreferrer') },
        ]} />
      ),
    },
  ];
  return (
    <ListShell state={{ loading: false, count: space.documents.length, filtered: list.filtered.length }}
      search={list.search} onSearch={list.setSearch} placeholder="Search documents" card
      actions={<Button variant="default" leftSection={<Upload size={14} />} onClick={onFiles}>Upload</Button>}
      empty={{ art: 'documents', title: 'No documents yet', description: 'Upload files or add connectors.',
        action: <Button leftSection={<Upload size={14} />} onClick={onFiles}>Upload files</Button> }}
      toolbar={sources.length > 1 && (
        <Select value={source} onChange={(v) => v && setSource(v)} aria-label="Source" w={170} size="dense" className="grid-select"
          data={[{ value: 'all', label: 'All sources' }, ...sources.map((s) => ({ value: s, label: s }))]} />
      )}>
      <DataTable label="Documents" columns={columns} rows={chosen} listing={list} rowKey={(d) => d.document_id} onRowClick={open} />
    </ListShell>
  );
}

function Versions({ space, onChange }: { space: SpaceDetail; onChange: () => void }) {
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const path = (action: string) => `/admin/spaces/${encodeURIComponent(space.space_id)}/${action}`;
  const act = async (action: string, success: string) => {
    await notify(api(path(action), 'POST'), success);
    onChange();
  };
  const list = [...space.versions].sort((a, b) => b.created.localeCompare(a.created));
  type V = (typeof list)[number];
  const rollback = (v: V) => setConfirm({
    title: `Roll back to ${v.version}?`, label: 'Roll back',
    body: 'Agents get this version at once. Syncs pause until you resume them.',
    run: () => act(`rollback?to=${v.version}`, `Serving ${v.version}; syncs paused`),
  });
  const columns: Column<V>[] = [
    { key: 'version', width: '22%', title: 'Version', render: (v) => (
      <Group gap={8} wrap="nowrap"><span className="mono">{v.version}</span>{v.version === space.active && <Badge color="gray">Serving</Badge>}</Group>
    ) },
    { key: 'label', width: '22%', title: 'Label', render: (v) => (v.label ? <Text size="sm">{v.label}</Text> : <Text size="sm" c="dimmed">None</Text>) },
    { key: 'documents', width: '16%', align: 'right', title: 'Documents', render: (v) => <span className="tabular">{v.documents.toLocaleString()}</span> },
    { key: 'created', width: '24%', title: 'Created', render: (v) => <Text size="sm" c="dimmed" component="span"><TimeAgo iso={v.created} /></Text> },
    { key: 'actions', width: '16%', align: 'right', title: <span className="sr-only">Actions</span>, render: (v) => (v.version === space.active ? null : (
      <RowMenu label={v.version} actions={[{ key: 'rollback', label: 'Roll back', icon: <RotateCcw size={16} />, onClick: () => rollback(v) }]} />
    )) },
  ];
  return (
    <Section title="Versions"
      description="Past copies of this space."
      actions={space.pinned && <Button onClick={() => act('resume', 'Syncs resumed')}>Resume syncs</Button>}>
      {list.length === 0 ? (
        <EmptyBlock art="versions" title="No versions yet" description="The next sync makes one."
          action={<Button variant="default" onClick={async () => { await notify(api('/admin/console/sync', 'POST', { space_id: space.space_id }), 'Syncing in the background'); onChange(); }}>Sync now</Button>} />
      ) : (
        <DataTable label="Versions" columns={columns} rows={list} rowKey={(v) => v.version} />
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Section>
  );
}

function Sources({ space, onChange, onReset }: {
  space: SpaceDetail; onChange: () => void; onReset: () => void;
}) {
  useConnectorTypes();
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
    body: 'Its documents leave this space at once. The external system is not touched.',
  });

  return (
    <Section title="Connectors" description="External systems this space syncs from."
      actions={
        <Group gap={8}>
          {space.overridden && (
            <Button variant="default" leftSection={<RotateCcw size={13} />} onClick={() => setConfirm({
              title: 'Reset to the original setup?', label: 'Reset', run: onReset,
              body: 'Access, chunking and sources return to how this space started, then it syncs.',
            })}>
              Reset
            </Button>
          )}
          <Button leftSection={<Plus size={13} />} onClick={() => setAdding(true)} disabled={adding}>Add connector</Button>
        </Group>
      }>
      <Stack gap="md">
        {adding && (
          <AddSource open={adding} onClose={() => setAdding(false)}
            onAdd={(s) => { setAdding(false); save({ sources: [...space.editable_sources, s] }, `Connected ${sourceInfo(s.type).label}, syncing now`); }} />
        )}
        {failed.length > 0 && <Alert color="red" variant="light">The last sync could not read {failed.join(', ')}.</Alert>}
        {total === 0 && space.inherited_sources.length === 0 ? (adding ? null : (
          <EmptyBlock art="connectors" title="No connectors yet"
            description="Sync from GitHub or Confluence."
            action={<Button leftSection={<Plus size={13} />} onClick={() => setAdding(true)}>Add connector</Button>} />
        )) : (
          <div className="table-wrap">
            {space.inherited_sources.map((s) => (
              <SourceRow key={`original-${s.index}`} type={s.type} target={s.target ?? '—'} origin={session.saas() ? 'Gateway' : 'values.yaml'}
                failed={failed.includes(s.type)} disconnected={!s.kept}
                onDisconnect={() => disconnect(sourceInfo(s.type).label, () =>
                  save({ inherited: kept.filter((i) => i !== s.index) }, 'Disconnected, syncing now'))}
                onReconnect={() => save({ inherited: [...kept, s.index] }, 'Reconnected, syncing now')} />
            ))}
            {connectors.map(({ s, i }) => (
              <SourceRow key={`console-${i}`} type={s.type} target={sourceSummary(s)} origin="Console"
                failed={failed.includes(s.type === 'json' ? s.name : s.type)}
                onDisconnect={() => disconnect(sourceInfo(s.type).label, () =>
                  save({ sources: space.editable_sources.filter((_, j) => j !== i) }, 'Disconnected, syncing now'))} />
            ))}
          </div>
        )}
      </Stack>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Section>
  );
}

function SourceRow(props: {
  type: string; target: string; origin: string; failed?: boolean; disconnected?: boolean;
  onDisconnect: () => void; onReconnect?: () => void;
}) {
  const info = sourceInfo(props.type);
  return (
    <Group px="md" py={12} gap="md" wrap="nowrap" className="row-divided" style={{ opacity: props.disconnected ? 0.55 : 1 }}>
      <PluginIcon name={props.type} kind="connector" size={36} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <Group gap={8} wrap="nowrap">
          <Text size="sm" fw={500}>{info.label}</Text>
          <Text size="xs" c="dimmed" truncate>{props.origin}</Text>
        </Group>
        <Text size="xs" c="dimmed" className="mono" truncate>{props.target}</Text>
      </div>
      {props.disconnected ? (
        <Button variant="default" onClick={props.onReconnect}>Reconnect</Button>
      ) : (
        <>
          <StatusBadge tone={props.failed ? 'danger' : 'success'}>{props.failed ? 'Failed' : 'Connected'}</StatusBadge>
          <Tooltip label="Disconnect">
            <ActionIcon aria-label={`Disconnect ${info.label}`} onClick={props.onDisconnect}><Trash size={14} /></ActionIcon>
          </Tooltip>
        </>
      )}
    </Group>
  );
}

function Access({ space, onEdit, onDelete, onReset }: {
  space: SpaceDetail; onEdit: () => void; onDelete: () => void; onReset: () => void;
}) {
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const original = space.managed === 'config';
  const size = space.chunk_effective.size;
  type Rule = { key: string; what: string; who: ReactNode; means: string };
  const rules: Rule[] = [
    { key: 'read', what: 'Read', who: <Grants value={space.read} />, means: 'Search and read. Documents can narrow it.' },
    { key: 'write', what: 'Write', who: <Grants value={space.write} empty="No one (sync only)" />, means: 'Upload, change and delete documents.' },
  ];
  const columns: Column<Rule>[] = [
    { key: 'what', width: '16%', title: 'Permission', render: (r) => <Text size="sm" fw={500}>{r.what}</Text> },
    { key: 'who', width: '42%', title: 'Who', render: (r) => r.who },
    { key: 'means', width: '42%', title: 'Allows', render: (r) => <Text size="sm" c="dimmed">{r.means}</Text> },
  ];
  return (
    <Stack gap={32}>
      <Section title="Access"
        description={original && space.overridden ? 'Changed here. You can reset it.' : 'Changes apply at once.'}
        actions={
          <Group gap={8}>
            {space.overridden && (
              <Button variant="default" leftSection={<RotateCcw size={14} />} onClick={() => setConfirm({
                title: 'Reset to the original setup?', label: 'Reset', run: onReset,
                body: 'Access, chunking and sources return to how this space started, then it syncs.',
              })}>
                Reset
              </Button>
            )}
            <Button variant="default" leftSection={<Pencil size={14} />} onClick={onEdit}>Edit</Button>
          </Group>
        }>
        <DataTable label="Access" columns={columns} rows={rules} rowKey={(r) => r.key} />
      </Section>
      <DetailsCard title="Indexing" rows={[
        ['Chunking', CHUNKERS.find((c) => c.value === space.chunker)?.label ?? space.chunker],
        ['Chunk size', size != null ? `${size.toLocaleString()} characters` : 'Default'],
        ['Overlap', `${(space.chunk_effective.overlap ?? 0).toLocaleString()} characters`],
      ]} />
      <Section title="Danger zone" description="Actions here cannot be undone.">
        <Group justify="space-between" gap="md" wrap="wrap">
          <div>
            <Text size="sm" fw={500}>Delete space</Text>
            <Text size="sm" c="dimmed">Removes the space and its documents.</Text>
          </div>
          <Button variant="default" className="btn-danger" leftSection={<Trash size={14} />} onClick={() => setConfirm({
            title: `Delete ${space.name}?`, label: 'Delete', run: onDelete, danger: true,
            body: `Its ${space.documents.length} documents are removed. Connected systems are not touched.${
              original ? ' You can restore it later from Spaces.' : ''}`,
          })}>
            Delete
          </Button>
        </Group>
      </Section>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Stack>
  );
}

// operator-only below: a customer gets the one line at its start
function MissingModules({ missing, onInstalled }: { missing: Record<string, string>; onInstalled: () => void }) {  // operator-only
  const [installing, setInstalling] = useState<string | null>(null);
  const modules = [...new Set(Object.values(missing))];  // operator-only
  const install = async (module: string) => {  // operator-only
    setInstalling(module);  // operator-only
    const done = await notify(api('/admin/console/modules/install', 'POST', { extra: module }), `Installed the ${module} module`);  // operator-only
    setInstalling(null);
    if (done) onInstalled();
  };
  if (session.saas()) return <Alert color="yellow" variant="light">Some sources are not available yet.</Alert>;
  return (
    <Alert color="yellow" variant="light" title={`This space needs ${modules.length === 1 ? 'a module' : 'modules'} installed`}>{/* operator-only */}
      <Stack gap={8}>
        <Text size="sm">
          {Object.entries(missing).map(([source, module]) => `${source} needs the ${module} module`).join('; ')}.{' '}{/* operator-only */}
          Until it is installed, that source does not sync, and the documents it indexed before stay as they were.
        </Text>
        <Group gap={6}>
          {modules.map((module) => (  /* operator-only */
            <Button key={module} variant="default" loading={installing === module}  /* operator-only */
              disabled={!!installing && installing !== module} onClick={() => install(module)}>{/* operator-only */}
              Install {module}{/* operator-only */}
            </Button>
          ))}
        </Group>
      </Stack>
    </Alert>
  );
}
