// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Breadcrumb, Button, Card, Empty, Input, Link, Modal, Skeleton, Space, Table, Tag, Tooltip, Typography,
} from '@arco-design/web-react';
import type { ColumnProps } from '@arco-design/web-react/es/Table';
import { ChevronRight, FileText, Folder, FolderPlus, Trash, Upload } from '../icons';
import { type ReactNode, useRef, useState } from 'react';
import { api, type SpaceDetail, useApi, useLive } from '../api';
import { ACCENT, Accent, IconTile, relativeTime, tint, useGo, useNotice, rowAction } from '../ui';

type Notify = ReturnType<typeof useNotice>['notify'];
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

function DashedEmpty({ illustration, title, description, action }: {
  illustration: ReactNode; title: string; description: string; action?: ReactNode;
}) {
  return (
    <div style={{ border: '1px dashed var(--color-border-2)', borderRadius: 4 }}>
      <Empty icon={<Accent>{illustration}</Accent>} description={
        <Space direction="vertical" size={4} align="center">
          <Typography.Text bold>{title}</Typography.Text>
          <Typography.Text type="secondary">{description}</Typography.Text>
          {action && <div style={{ marginTop: 8 }}>{action}</div>}
        </Space>
      } />
    </div>
  );
}

export default function SpaceFiles({ space, notify, onConnect }: { space: SpaceDetail; notify: Notify; onConnect: () => void }) {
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
  const [removing, setRemoving] = useState<{ path: string; folder: boolean } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const data = view.data;

  if (data && !data.connected) {
    return (
      <DashedEmpty illustration={<Upload size={56} />} title="Add your own files"
        description="Upload Markdown, text, CSV, HTML, PDF or Word files, organised in folders. They are indexed into this space like any connector's documents."
        action={<Button type="primary" icon={<Upload size={16} />} onClick={onConnect}>Enable uploads</Button>} />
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
    setFailed(big.map((f) => ({ name: f.name, error: `Larger than ${MAX_MB} MB` })));
    if (sent.length) {
      const files = await Promise.all(sent.map(async (f) => ({ name: f.name, data: await read(f) })));
      const out = await notify(api<{ files: { name: string; ok: boolean; error?: string }[] }>(`${base}/files`, 'POST',
        { folder, files }), sent.length === 1 ? `Uploaded ${sent[0].name}, indexing now` : `Uploaded ${sent.length} files, indexing now`);
      if (out) setFailed((now) => [...now, ...out.files.filter((f) => !f.ok)]);
    }
    setBusy(false);
    view.refresh();
  };
  const remove = async () => {
    if (!removing) return;
    const target = removing;
    setRemoving(null);
    await notify(api(`${base}/files?path=${encodeURIComponent(target.path)}`, 'DELETE'),
      target.folder ? 'Folder deleted, updating the index' : 'File deleted, updating the index');
    view.refresh();
  };
  const trail = folder ? folder.split('/') : [];
  const nameBad = !!name.trim() && !NAME.test(name.trim());
  const crumb = (label: string, to: string) => (
    <Link href="#" onClick={(e) => { e.preventDefault(); setFolder(to); }}>{label}</Link>
  );

  const rows: Row[] = data ? [
    ...data.folders.map((f) => ({ ...f, kind: 'folder' as const })),
    ...data.files.map((f) => ({ ...f, kind: 'file' as const })),
  ] : [];
  const columns: ColumnProps<Row>[] = [
    {
      title: 'Name', key: 'name', width: '50%',
      render: (_, f) => (f.kind === 'folder' ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <IconTile><Folder size={18} /></IconTile>
          <Typography.Text style={{ fontWeight: 500 }}>{f.name}</Typography.Text>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <IconTile><FileText size={18} /></IconTile>
          <div style={{ minWidth: 0 }}>
            <Typography.Text style={{
              display: 'block', fontWeight: 500, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}>{f.name}</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 12, fontFamily: 'var(--cx-mono)' }}>{f.document_id}</Typography.Text>
          </div>
        </div>
      )),
    },
    {
      title: 'Status', key: 'status',
      render: (_, f) => (f.kind === 'folder' ? <Typography.Text type="secondary">Folder</Typography.Text>
        : !f.supported ? <Tag size="small" bordered>Not indexed: unsupported type</Tag>
          : f.indexed ? <Tag size="small" style={{ color: ACCENT, background: tint(0.12) }}>Indexed</Tag>
            : <Tag size="small" bordered>Indexing</Tag>),
    },
    {
      title: 'Size', key: 'size',
      render: (_, f) => (f.kind === 'folder' ? (f.files === 1 ? '1 file' : `${f.files} files`) : size(f.size)),
    },
    {
      title: 'Modified', key: 'modified',
      render: (_, f) => (f.kind === 'folder' ? relativeTime(f.modified)
        : <Tooltip content={new Date(f.modified).toLocaleString()}><span>{relativeTime(f.modified)}</span></Tooltip>),
    },
    {
      title: <span hidden>Actions</span>, key: 'actions', align: 'right',
      render: (_, f) => (f.kind === 'folder'
        ? <Remove label={`Delete folder ${f.name}`} onClick={() => setRemoving({ path: f.path, folder: true })} />
        : <Remove label={`Delete ${f.name}`} onClick={() => setRemoving({ path: f.path, folder: false })} />),
    },
  ];

  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <nav aria-label="Folder">
          <Breadcrumb separator={<ChevronRight size={14} />}>
            <Breadcrumb.Item>
              {folder ? crumb('Uploads', '') : <Typography.Text bold>Uploads</Typography.Text>}
            </Breadcrumb.Item>
            {trail.map((part, i) => {
              const path = trail.slice(0, i + 1).join('/');
              const last = i === trail.length - 1;
              return (
                <Breadcrumb.Item key={path}>
                  {last ? <Typography.Text bold>{part}</Typography.Text> : crumb(part, path)}
                </Breadcrumb.Item>
              );
            })}
          </Breadcrumb>
        </nav>
        <Space size={8}>
          <Button type="outline" size="small" icon={<FolderPlus size={16} />} onClick={() => setNaming(true)} disabled={naming}>
            New folder
          </Button>
          <Button type="primary" size="small" icon={<Upload size={16} />} onClick={() => picker.current?.click()} disabled={busy}>
            {busy ? 'Uploading…' : 'Upload files'}
          </Button>
          <input ref={picker} type="file" multiple accept={ACCEPT} hidden aria-label="Upload files"
            onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
        </Space>
      </div>

      {naming && (
        <div style={{
          display: 'flex', alignItems: 'flex-start', gap: 8, padding: 12, border: `1px solid ${ACCENT}`, borderRadius: 4,
        }}>
          <span style={{ paddingTop: 6 }}><Accent><Folder size={18} /></Accent></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Input size="small" autoFocus placeholder="Folder name, e.g. Runbooks" value={name} error={nameBad}
              aria-label="Folder name" onChange={setName}
              onPressEnter={() => { if (NAME.test(name.trim())) createFolder(); }} />
            {nameBad && (
              <Typography.Text type="error" style={{ display: 'block', fontSize: 12, marginTop: 4 }}>
                Use letters, numbers, spaces and - _ . ( ), not starting with a dot.
              </Typography.Text>
            )}
          </div>
          <Button type="primary" size="small" disabled={!NAME.test(name.trim())} onClick={createFolder}>Create</Button>
          <Button type="secondary" size="small" onClick={() => { setNaming(false); setName(''); }}>Cancel</Button>
        </div>
      )}

      {failed.length > 0 && (
        <Alert type="error" closable onClose={() => setFailed([])} content={
          <>
            {failed.length === 1 ? 'One file was not uploaded' : `${failed.length} files were not uploaded`}:{' '}
            {failed.map((f) => `${f.name} (${f.error})`).join('; ')}
          </>
        } />
      )}

      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files); }}
        style={{
          borderRadius: 4, outline: over ? `2px dashed ${ACCENT}` : 'none', background: over ? tint(0.05) : 'transparent',
        }}>
        {view.error ? <Alert type="error" content={view.error} /> : !data ? (
          <Card bordered><Skeleton animation text={{ rows: 3 }} /></Card>
        ) : data.folders.length === 0 && data.files.length === 0 ? (
          <DashedEmpty illustration={<Folder size={56} />}
            title={folder ? 'This folder is empty' : 'Nothing uploaded yet'}
            description={`Drop files here, or upload them: Markdown, text, CSV, HTML, PDF or Word, up to ${MAX_MB} MB each. Create folders to keep them organised.`} />
        ) : (
          <Table rowKey="path" columns={columns} data={rows} pagination={false}
            onRow={(f) => (f.kind === 'folder' ? rowAction(() => setFolder(f.path))
              : f.indexed ? rowAction(() => go('spaces', `doc:${space.space_id}/${f.document_id}`)) : {})} />
        )}
      </div>

      <Modal visible={!!removing} onCancel={() => setRemoving(null)} onOk={remove} style={{ width: 440 }}
        title={removing?.folder ? 'Delete this folder?' : 'Delete this file?'}
        okText="Delete" cancelText="Cancel" okButtonProps={{ status: 'danger' }}>
        <Typography.Paragraph style={{ margin: 0 }}>
          {removing?.folder ? `Everything in ${removing.path} is deleted, and its documents leave this space.`
            : 'The file is deleted, and its document leaves this space.'} Agents can no longer find {removing?.folder ? 'them' : 'it'}.
        </Typography.Paragraph>
      </Modal>
    </Space>
  );
}

function Remove({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Tooltip content="Delete" position="top">
      <Button size="small" type="text" aria-label={label} icon={<Trash size={14} />}
        onClick={(e) => { e.stopPropagation(); onClick(); }}
        onKeyDown={(e) => e.stopPropagation()} />
    </Tooltip>
  );
}

const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB`
  : `${(bytes / 1048576).toFixed(1)} MB`);
