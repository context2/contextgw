// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Alert, Anchor, Button, Group, Stack, Text, TextInput, Tooltip } from '../ui/kit';
import { Download, Eye, FileText, Folder, FolderPlus, Trash, Upload } from '../icons';
import { useRef, useState } from 'react';
import { Box } from '@wso2/oxygen-ui';
import { api, download, type SpaceDetail, useApi, useLive } from '../api';
import { type Column, Confirm, type ConfirmState, DataTable, EmptyBlock, ErrorBlock, TimeAgo, notify, useGo } from '../ui';
import { StatusBadge } from '../ui/status';
import { Loading } from '../ui/Loading';

interface Entry { name: string; path: string; modified: string }
interface Listing {
  connected: boolean;
  folder: string;
  folders: (Entry & { files: number })[];
  files: (Entry & { size: number; document_id: string; indexed: boolean; supported: boolean })[];
}
type Row = ({ kind: 'folder' } & Listing['folders'][number]) | ({ kind: 'file' } & Listing['files'][number]);
const ACCEPT = '.md,.markdown,.txt,.csv,.html,.htm,.pdf,.docx';
const MAX_MB = 10;
const NAME = /^[\w][\w .()+,'&-]{0,99}$/;

export default function SpaceFiles({ space, onConnect }: { space: SpaceDetail; onConnect: () => void }) {
  const [folder, setFolder] = useState('');
  const base = `/admin/console/spaces/${encodeURIComponent(space.space_id)}`;
  const view = useApi<Listing>(`${base}/files?folder=${encodeURIComponent(folder)}`);
  useLive(view.refresh);
  const go = useGo();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ name: string; error?: string }[]>([]);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const data = view.data;

  if (data && !data.connected) {
    return (
      <EmptyBlock art="uploadsOff" title="Uploads are off"
        description="Turn on uploads to add files."
        action={<Button leftSection={<Upload size={14} />} onClick={onConnect}>Turn on uploads</Button>} />
    );
  }

  const createFolder = async () => {
    const done = await notify(api(`${base}/folders`, 'POST', { folder, name: name.trim() }), `Created ${name.trim()}`);
    if (done) {
      setNaming(false);
      setName('');
      view.refresh();
    }
  };
  const read = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  const upload = async (list: FileList | null) => {
    const chosen = [...(list ?? [])];
    if (!chosen.length) return;
    const big = chosen.filter((f) => f.size > MAX_MB * 1024 * 1024);
    const sent = chosen.filter((f) => !big.includes(f));
    setBusy(true);
    setFailed(big.map((f) => ({ name: f.name, error: `larger than ${MAX_MB} MB` })));
    if (sent.length) {
      const files = await Promise.all(sent.map(async (f) => ({ name: f.name, data: await read(f) })));
      const out = await notify(api<{ files: { name: string; ok: boolean; error?: string }[] }>(`${base}/files`, 'POST',
        { folder, files }), sent.length === 1 ? `Uploaded ${sent[0].name}` : `Uploaded ${sent.length} files`);
      if (out) setFailed((now) => [...now, ...out.files.filter((f) => !f.ok)]);
    }
    setBusy(false);
    view.refresh();
  };
  const remove = (path: string, isFolder: boolean) => setConfirm({
    title: isFolder ? 'Delete folder?' : 'Delete file?', label: 'Delete', danger: true,
    body: isFolder ? `Everything in ${path} is deleted and leaves this space.` : 'The file is deleted and leaves this space.',
    run: async () => {
      await notify(api(`${base}/files?path=${encodeURIComponent(path)}`, 'DELETE'), isFolder ? 'Folder deleted' : 'File deleted');
      view.refresh();
    },
  });
  const save = (path: string, file: string) =>
    notify(download(`${base}/files/download?path=${encodeURIComponent(path)}`, file), `Downloaded ${file}`);
  const open = (f: Row) => (f.kind === 'folder' ? setFolder(f.path)
    : f.indexed ? go('spaces', `doc:${space.space_id}/${f.document_id}`) : undefined);
  const trail = folder ? folder.split('/') : [];
  const nameBad = !!name.trim() && !NAME.test(name.trim());

  const rows: Row[] = data ? [
    ...data.folders.map((f) => ({ ...f, kind: 'folder' as const })),
    ...data.files.map((f) => ({ ...f, kind: 'file' as const })),
  ] : [];
  const columns: Column<Row>[] = [
    {
      key: 'name', title: 'Name', width: '40%',
      render: (f) => (
        <Group gap={10} wrap="nowrap">
          <span style={{ color: 'var(--app-muted)', display: 'flex' }}>{f.kind === 'folder' ? <Folder size={16} /> : <FileText size={16} />}</span>
          <Text size="sm" fw={f.kind === 'folder' ? 500 : 400} truncate>{f.name}</Text>
        </Group>
      ),
    },
    {
      key: 'status', width: '18%', title: 'Status',
      render: (f) => (f.kind === 'folder' ? <Text size="sm" c="dimmed">{f.files === 1 ? '1 file' : `${f.files} files`}</Text>
        : !f.supported ? <StatusBadge tone="neutral">Unsupported type</StatusBadge>
          : f.indexed ? <StatusBadge tone="success">Indexed</StatusBadge> : <StatusBadge tone="neutral">Indexing</StatusBadge>),
    },
    { key: 'size', width: '12%', align: 'right' as const, title: 'Size', render: (f) => <span className="tabular" style={{ whiteSpace: 'nowrap' }}>{f.kind === 'folder' ? '—' : size(f.size)}</span> },
    { key: 'modified', width: '18%', title: 'Modified', render: (f) => <Text size="sm" c="dimmed" component="span"><TimeAgo iso={f.modified} /></Text> },
    {
      key: 'actions', width: '12%', align: 'right' as const, title: <span className="sr-only">Actions</span>,
      render: (f) => (
        <span className="row-actions" role="presentation" onKeyDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
          {f.kind === 'file' && (
            <>
              <Tooltip label={f.indexed ? 'View content and chunks' : 'Viewable once indexed'}>
                <ActionIcon aria-label={`View ${f.name}`} disabled={!f.indexed} onClick={() => open(f)}><Eye size={15} /></ActionIcon>
              </Tooltip>
              <Tooltip label="Download">
                <ActionIcon aria-label={`Download ${f.name}`} onClick={() => save(f.path, f.name)}><Download size={15} /></ActionIcon>
              </Tooltip>
            </>
          )}
          <Tooltip label="Delete">
            <ActionIcon className="row-action-danger" aria-label={`Delete ${f.name}`} onClick={() => remove(f.path, f.kind === 'folder')}>
              <Trash size={15} />
            </ActionIcon>
          </Tooltip>
        </span>
      ),
    },
  ];

  return (
    <Stack gap="md">
      {failed.length > 0 && (
        <Alert color="red" variant="light" withCloseButton onClose={() => setFailed([])}>
          Not uploaded: {failed.map((f) => `${f.name} (${f.error})`).join('; ')}
        </Alert>
      )}
      <div className="list-box grid-card" data-over={over || undefined}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files); }}>
        <div className="toolbar">
          <nav aria-label="Folder" className="folder-trail">
            {['Uploads', ...trail].map((part, i) => {
              const path = trail.slice(0, i).join('/');
              const last = i === trail.length;
              return (
                <span key={i} className="folder-step">
                  {i > 0 && <Text span c="dimmed" size="sm" aria-hidden="true">/</Text>}
                  {last ? <Text span size="sm" fw={500} aria-current="location">{part}</Text>
                    : <Anchor component="button" size="sm" c="dimmed" onClick={() => setFolder(path)}>{part}</Anchor>}
                </span>
              );
            })}
          </nav>
          <div className="toolbar-actions">
            <Button variant="default" leftSection={<FolderPlus size={16} />} onClick={() => setNaming(true)} disabled={naming}>New folder</Button>
            <Button leftSection={<Upload size={16} />} onClick={() => picker.current?.click()} loading={busy}>Upload</Button>
            <Box component="input" ref={picker} type="file" multiple accept={ACCEPT} hidden aria-label="Upload files"
              onChange={(e: React.ChangeEvent<HTMLInputElement>) => { upload(e.target.files); e.target.value = ''; }} />
          </div>
        </div>
        {naming && (
          <div className="toolbar toolbar-sub">
            <TextInput autoFocus placeholder="Folder name" value={name} aria-label="Folder name" size="dense" style={{ flex: 1, maxWidth: 420 }}
              error={nameBad && 'Letters, numbers, spaces and - _ . ( ). No leading dot.'}
              onChange={(e) => setName(e.currentTarget.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && NAME.test(name.trim())) createFolder(); }} />
            <Button disabled={!NAME.test(name.trim())} onClick={createFolder}>Create</Button>
            <Button variant="default" onClick={() => { setNaming(false); setName(''); }}>Cancel</Button>
          </div>
        )}
        {view.error ? <div className="grid-card-body"><ErrorBlock error={view.error} onRetry={view.reload} /></div>
          : !data ? <div className="grid-card-body"><Loading compact /></div>
          : rows.length === 0 ? (
            <div className="grid-card-body">
              <EmptyBlock art="files" title={folder ? 'Empty folder' : 'No files yet'}
                description={folder ? 'Drop files here to add.' : 'Upload your first file.'}
                action={<Button leftSection={<Upload size={16} />} onClick={() => picker.current?.click()}>Upload files</Button>} />
            </div>
          ) : (
            <DataTable label="Files" columns={columns} rows={rows} rowKey={(f) => f.path} onRowClick={open} />
          )}
      </div>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Stack>
  );
}

const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB`
  : `${(bytes / 1048576).toFixed(1)} MB`);
