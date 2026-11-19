// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// One document, as an admin reads it: what it is and where it came from, its content (after the guardrails, as an
// agent would get it), and how it was split into chunks. Uploaded documents can be removed here.
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, Form, Link, Skeleton, Stack, Tab, Tabs,
  Tooltip, Typography,
} from '@wso2/oxygen-ui';
import { Copy, ExternalLink, FileText, Lock, Trash } from '@wso2/oxygen-ui-icons-react';
import { Fragment, type ReactNode, useState } from 'react';
import { api, type DocumentDetail, useApi } from '../api';
import { Accent, Page, relativeTime, useGo, useNotice } from '../ui';

export default function DocumentView({ space, document }: { space: string; document: string }) {
  const view = useApi<DocumentDetail>(`/admin/console/spaces/${encodeURIComponent(space)}/documents/${encodeURIComponent(document)}`);
  const go = useGo();
  const back = () => go('spaces', space);
  const { notify, element } = useNotice();
  const [tab, setTab] = useState('content');
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const d = view.data;

  const remove = async () => {
    setConfirm(false);
    const done = await notify(api(`/admin/console/spaces/${encodeURIComponent(space)}/documents/${encodeURIComponent(document)}`,
      'DELETE'), 'Document removed');
    if (done) back();
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(d?.content ?? '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked: the text is still selectable
    }
  };

  return (
    <Page title={d?.title ?? document} icon={<FileText size={22} />} back={{ label: d?.space_name ?? space, onClick: back }}
      description={d ? `${d.document_id} in ${d.space_name}` : 'Loading the document'}
      actions={d && (
        <Stack direction="row" spacing={1}>
          {d.source_url?.startsWith('http') && (
            <Button variant="outlined" startIcon={<ExternalLink size={16} />} href={d.source_url} target="_blank" rel="noreferrer">
              Open source
            </Button>
          )}
          <Tooltip title={d.removable ? '' : `It comes from the ${d.source} source; a sync would bring it back. Remove it there.`}>
            <span>
              <Button variant="outlined" color="error" startIcon={<Trash size={16} />} disabled={!d.removable}
                onClick={() => setConfirm(true)}>
                Remove
              </Button>
            </span>
          </Tooltip>
        </Stack>
      )}>
      {view.error && <Alert severity="error">{view.error}</Alert>}
      {!d && !view.error && <Skeleton variant="rounded" height={360} />}
      {d && (
        <>
          <Form.Section>
            <Form.Subheader>About</Form.Subheader>
            <Box sx={{ mt: 2, display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '160px minmax(0, 1fr)' }, rowGap: 1.25, columnGap: 2 }}>
              <Fact label="Source"><Chip size="small" variant="outlined" label={d.source ?? 'unknown'} /></Fact>
              {d.path && <Fact label="File"><Typography variant="body2" sx={{ fontFamily: 'monospace' }}>Uploads / {d.path.split('/').join(' / ')}</Typography></Fact>}
              {d.source_url && (
                <Fact label="Location">
                  {d.source_url.startsWith('http')
                    ? <Link href={d.source_url} target="_blank" rel="noreferrer" variant="body2" sx={{ wordBreak: 'break-all' }}>{d.source_url}</Link>
                    : <Typography variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{d.source_url}</Typography>}
                </Fact>
              )}
              <Fact label="Who may read">
                <Stack direction="row" spacing={0.5} useFlexGap sx={{ flexWrap: 'wrap' }}>
                  {d.read.includes('*') ? <Chip size="small" label="Everyone who can read the space" />
                    : d.read.map((g) => <Chip key={g} size="small" variant="outlined" icon={<Lock size={12} />} label={g} />)}
                </Stack>
              </Fact>
              <Fact label="Updated">
                <Tooltip title={d.last_updated ? new Date(d.last_updated).toLocaleString() : ''}>
                  <Typography variant="body2" component="span">{relativeTime(d.last_updated)}</Typography>
                </Tooltip>
              </Fact>
              <Fact label="Size"><Typography variant="body2">{d.chunks.length} chunks · {d.content.length.toLocaleString()} characters</Typography></Fact>
            </Box>
          </Form.Section>

          {d.flags.length > 0 && (
            <Alert severity="info" icon={<Accent><Lock size={18} /></Accent>}>
              Shown as an agent would receive it: the guardrails flagged {d.flags.map((f) => f.replaceAll('_', ' ')).join(', ')}.
            </Alert>
          )}

          <Form.Section>
            <Stack direction="row" sx={{ alignItems: 'center', justifyContent: 'space-between', borderBottom: 1, borderColor: 'divider' }}>
              <Tabs value={tab} onChange={(_e, next) => setTab(next)}>
                <Tab value="content" label="Content" />
                <Tab value="chunks" label={`Chunks (${d.chunks.length})`} />
              </Tabs>
              {tab === 'content' && (
                <Button size="small" variant="text" startIcon={<Copy size={14} />} onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>
              )}
            </Stack>
            {tab === 'content' ? (
              <Box component="pre" sx={{ m: 0, mt: 2, p: 2.5, borderRadius: 1, bgcolor: 'action.hover', maxHeight: 640, overflow: 'auto',
                whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontFamily: 'monospace', fontSize: 13, lineHeight: 1.7 }}>
                {d.content}
              </Box>
            ) : (
              <Stack spacing={1} sx={{ mt: 2 }}>
                {d.chunks.map((c, i) => (
                  <Stack key={c.chunk_id} direction="row" spacing={2} sx={{ alignItems: 'center', px: 2, py: 1.25, border: 1,
                    borderColor: 'divider', borderRadius: 1 }}>
                    <Typography variant="caption" sx={{ fontFamily: 'monospace', color: 'primary.main', minWidth: 28 }}>#{i + 1}</Typography>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" noWrap>
                        {c.heading_path.length ? c.heading_path.map((h, j) => (
                          <Fragment key={j}>{j > 0 && <Box component="span" sx={{ color: 'text.secondary' }}> › </Box>}{h}</Fragment>
                        )) : <Box component="span" sx={{ color: 'text.secondary' }}>No heading</Box>}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontFamily: 'monospace' }}>{c.chunk_id}</Typography>
                    </Box>
                    <Typography variant="caption" color="text.secondary">{c.characters.toLocaleString()} characters</Typography>
                  </Stack>
                ))}
              </Stack>
            )}
          </Form.Section>
        </>
      )}
      <Dialog open={confirm} onClose={() => setConfirm(false)} maxWidth="xs" fullWidth>
        <DialogTitle>Remove this document?</DialogTitle>
        <DialogContent>
          <Typography variant="body2">{d?.path ? 'Its file is deleted too, and agents' : 'Agents'} can no longer find it in {d?.space_name ?? space}.</Typography>
        </DialogContent>
        <DialogActions sx={{ justifyContent: 'flex-start', px: 3, pb: 2 }}>
          <Button variant="contained" color="error" onClick={remove}>Remove</Button>
          <Button variant="outlined" onClick={() => setConfirm(false)}>Cancel</Button>
        </DialogActions>
      </Dialog>
      {element}
    </Page>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <Typography variant="body2" color="text.secondary">{label}</Typography>
      <Box sx={{ minWidth: 0 }}>{children}</Box>
    </>
  );
}
