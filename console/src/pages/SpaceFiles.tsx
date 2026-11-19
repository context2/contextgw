// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// A space's uploaded files, as a folder browser: breadcrumbs, new folder, upload (button or drop), and each folder and
// file with whether it is indexed yet. Uploading is the space's Upload data source, so this needs one connected.
import {
  Alert, Box, Breadcrumbs, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Link,
  ListingTable, Skeleton, Stack, TextField, Tooltip, Typography,
} from '@wso2/oxygen-ui';
import { ChevronRight, FileText, Folder, FolderPlus, Trash, Upload } from '@wso2/oxygen-ui-icons-react';
import { useRef, useState } from 'react';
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
const ACCEPT = '.md,.markdown,.txt,.csv,.html,.htm,.pdf,.docx';
const MAX_MB = 10;
const NAME = /^[\w][\w .()+,'&-]{0,99}$/;

export default function SpaceFiles({ space, notify, onConnect }: { space: SpaceDetail; notify: Notify; onConnect: () => void }) {
  const [folder, setFolder] = useState('');
  const base = `/admin/console/spaces/${encodeURIComponent(space.space_id)}`;
  const view = useApi<Listing>(`${base}/files?folder=${encodeURIComponent(folder)}`);
  useLive(view.refresh); // a file shows as indexed when the resync after an upload lands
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
      <Box sx={{ border: '1px dashed', borderColor: 'divider', borderRadius: 1 }}>
        <ListingTable.EmptyState illustration={<Accent><Upload size={56} /></Accent>} title="No uploads yet"
          description="Connect an Upload source to this space, then create folders and upload Markdown, text, CSV, HTML, PDF or Word files into them."
          action={<Button variant="contained" startIcon={<Upload size={16} />} onClick={onConnect}>Connect an Upload source</Button>} />
      </Box>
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

  return (
    <Stack spacing={2}>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ alignItems: { md: 'center' }, justifyContent: 'space-between' }}>
        <Breadcrumbs separator={<ChevronRight size={14} />} aria-label="Folder">
          <Link component="button" variant="body2" underline="hover" onClick={() => setFolder('')}
            sx={{ fontWeight: folder ? 400 : 600, color: folder ? 'primary.main' : 'text.primary' }}>
            Uploads
          </Link>
          {trail.map((part, i) => {
            const path = trail.slice(0, i + 1).join('/');
            const last = i === trail.length - 1;
            return last ? <Typography key={path} variant="body2" fontWeight={600}>{part}</Typography> : (
              <Link key={path} component="button" variant="body2" underline="hover" onClick={() => setFolder(path)}>{part}</Link>
            );
          })}
        </Breadcrumbs>
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" size="small" startIcon={<FolderPlus size={16} />} onClick={() => setNaming(true)} disabled={naming}>
            New folder
          </Button>
          <Button variant="contained" size="small" startIcon={<Upload size={16} />} onClick={() => picker.current?.click()} disabled={busy}>
            {busy ? 'Uploading…' : 'Upload files'}
          </Button>
          <input ref={picker} type="file" multiple accept={ACCEPT} hidden aria-label="Upload files"
            onChange={(e) => { upload(e.target.files); e.target.value = ''; }} />
        </Stack>
      </Stack>

      {naming && (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start', p: 1.5, border: 1, borderColor: ACCENT, borderRadius: 1 }}>
          <Accent><Folder size={18} /></Accent>
          <TextField size="small" autoFocus fullWidth placeholder="Folder name, e.g. Runbooks" value={name}
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && NAME.test(name.trim()) && createFolder()}
            error={!!name.trim() && !NAME.test(name.trim())}
            helperText={name.trim() && !NAME.test(name.trim()) ? 'Use letters, numbers, spaces and - _ . ( ), not starting with a dot.' : undefined} />
          <Button variant="contained" size="small" disabled={!NAME.test(name.trim())} onClick={createFolder}>Create</Button>
          <Button variant="outlined" size="small" onClick={() => { setNaming(false); setName(''); }}>Cancel</Button>
        </Stack>
      )}

      {failed.length > 0 && (
        <Alert severity="error" onClose={() => setFailed([])}>
          {failed.length === 1 ? 'One file was not uploaded' : `${failed.length} files were not uploaded`}:{' '}
          {failed.map((f) => `${f.name} (${f.error})`).join('; ')}
        </Alert>
      )}

      <Box onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files); }}
        sx={{ borderRadius: 1, outline: over ? `2px dashed` : 'none', outlineColor: ACCENT, bgcolor: over ? tint(0.05) : 'transparent' }}>
        {view.error ? <Alert severity="error">{view.error}</Alert> : !data ? (
          <Stack spacing={1}>{[0, 1, 2].map((i) => <Skeleton key={i} variant="rounded" height={52} />)}</Stack>
        ) : data.folders.length === 0 && data.files.length === 0 ? (
          <Box sx={{ border: '1px dashed', borderColor: 'divider', borderRadius: 1 }}>
            <ListingTable.EmptyState illustration={<Accent><Folder size={56} /></Accent>}
              title={folder ? 'This folder is empty' : 'Nothing uploaded yet'}
              description={`Drop files here, or upload them: Markdown, text, CSV, HTML, PDF or Word, up to ${MAX_MB} MB each. Create folders to keep them organised.`} />
          </Box>
        ) : (
          <ListingTable.Container disablePaper>
            <ListingTable variant="card">
              <ListingTable.Head>
                <ListingTable.Row>
                  <ListingTable.Cell width="50%">Name</ListingTable.Cell>
                  <ListingTable.Cell>Status</ListingTable.Cell>
                  <ListingTable.Cell>Size</ListingTable.Cell>
                  <ListingTable.Cell>Modified</ListingTable.Cell>
                  <ListingTable.Cell align="right"><span hidden>Actions</span></ListingTable.Cell>
                </ListingTable.Row>
              </ListingTable.Head>
              <ListingTable.Body>
                {data.folders.map((f) => (
                  <ListingTable.Row key={f.path} variant="card" hover {...rowAction(() => setFolder(f.path))}>
                    <ListingTable.Cell>
                      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                        <IconTile><Folder size={18} /></IconTile>
                        <Typography variant="body2" fontWeight={500}>{f.name}</Typography>
                      </Stack>
                    </ListingTable.Cell>
                    <ListingTable.Cell><Typography variant="body2" color="text.secondary">Folder</Typography></ListingTable.Cell>
                    <ListingTable.Cell>{f.files === 1 ? '1 file' : `${f.files} files`}</ListingTable.Cell>
                    <ListingTable.Cell>{relativeTime(f.modified)}</ListingTable.Cell>
                    <ListingTable.Cell align="right">
                      <Remove label={`Delete folder ${f.name}`} onClick={() => setRemoving({ path: f.path, folder: true })} />
                    </ListingTable.Cell>
                  </ListingTable.Row>
                ))}
                {data.files.map((f) => (
                  <ListingTable.Row key={f.path} variant="card" hover
                    {...(f.indexed ? rowAction(() => go('spaces', `doc:${space.space_id}/${f.document_id}`)) : {})}>
                    <ListingTable.Cell>
                      <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                        <IconTile><FileText size={18} /></IconTile>
                        <Box sx={{ minWidth: 0 }}>
                          <Typography variant="body2" fontWeight={500} noWrap>{f.name}</Typography>
                          <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{f.document_id}</Typography>
                        </Box>
                      </Stack>
                    </ListingTable.Cell>
                    <ListingTable.Cell>
                      {!f.supported ? <Chip size="small" variant="outlined" label="Not indexed: unsupported type" />
                        : f.indexed ? <Chip size="small" color="primary" label="Indexed" />
                          : <Chip size="small" variant="outlined" label="Indexing" />}
                    </ListingTable.Cell>
                    <ListingTable.Cell>{size(f.size)}</ListingTable.Cell>
                    <ListingTable.Cell>
                      <Tooltip title={new Date(f.modified).toLocaleString()}><span>{relativeTime(f.modified)}</span></Tooltip>
                    </ListingTable.Cell>
                    <ListingTable.Cell align="right">
                      <Remove label={`Delete ${f.name}`} onClick={() => setRemoving({ path: f.path, folder: false })} />
                    </ListingTable.Cell>
                  </ListingTable.Row>
                ))}
              </ListingTable.Body>
            </ListingTable>
          </ListingTable.Container>
        )}
      </Box>

      <Dialog open={!!removing} onClose={() => setRemoving(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{removing?.folder ? 'Delete this folder?' : 'Delete this file?'}</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            {removing?.folder ? `Everything in ${removing.path} is deleted, and its documents leave this space.`
              : 'The file is deleted, and its document leaves this space.'} Agents can no longer find {removing?.folder ? 'them' : 'it'}.
          </Typography>
        </DialogContent>
        <DialogActions sx={{ justifyContent: 'flex-start', px: 3, pb: 2 }}>
          <Button variant="contained" color="error" onClick={remove}>Delete</Button>
          <Button variant="outlined" onClick={() => setRemoving(null)}>Cancel</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}

function Remove({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Tooltip title="Delete" placement="top" arrow>
      <IconButton size="small" aria-label={label} onClick={(e) => { e.stopPropagation(); onClick(); }}>
        <Accent><Trash size={14} /></Accent>
      </IconButton>
    </Tooltip>
  );
}

const size = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${(bytes / 1024).toFixed(1)} KB`
  : `${(bytes / 1048576).toFixed(1)} MB`);

