// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, Table, TableBody, TableCell, TableHead,
  TableRow, Tooltip,
} from '@wso2/oxygen-ui';
import { Camera, History, RefreshCw } from '@wso2/oxygen-ui-icons-react';
import { useState } from 'react';
import { api, type Status, useApi, type Versions } from '../api';
import { Loaded, Page, Section, useNotice, when } from '../ui';

export default function Spaces() {
  const status = useApi<Status>('/admin/status');
  const [open, setOpen] = useState<string | null>(null);
  const { notify, element } = useNotice();
  const space = (id: string, action: string) => `/admin/spaces/${encodeURIComponent(id)}/${action}`;

  const sync = async () => {
    await notify(api('/admin/sync', 'POST'), 'Every space is synced');
    status.reload();
  };
  const snapshot = async (id: string) => {
    await notify(api(space(id, 'snapshot'), 'POST'), `Saved a snapshot of ${id}`);
    status.reload();
  };

  return (
    <Page title="Spaces" subtitle="Knowledge spaces, their sync state and their versions."
      actions={<Button variant="contained" startIcon={<RefreshCw size={16} />} onClick={sync}>Sync now</Button>}>
      <Loaded state={status}>
        {(s) => (
          <Section title="All spaces">
            <Table>
              <TableHead>
                <TableRow>
                  <TableCell>Space</TableCell><TableCell>Documents</TableCell><TableCell>Version</TableCell>
                  <TableCell>Last sync</TableCell><TableCell align="right">Actions</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {s.spaces.map((sp) => (
                  <TableRow key={sp.space_id}>
                    <TableCell>{sp.space_id}</TableCell>
                    <TableCell>{sp.document_count}</TableCell>
                    <TableCell>
                      {sp.last_sync?.pinned ? <Chip size="small" color="warning" label="Pinned" />
                        : sp.last_sync?.version ?? '—'}
                    </TableCell>
                    <TableCell>{when(sp.last_sync?.synced_at)}</TableCell>
                    <TableCell align="right">
                      <Tooltip title="Save a snapshot">
                        <IconButton aria-label={`Snapshot ${sp.space_id}`} onClick={() => snapshot(sp.space_id)}>
                          <Camera size={18} />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title="Versions">
                        <IconButton aria-label={`Versions of ${sp.space_id}`} onClick={() => setOpen(sp.space_id)}>
                          <History size={18} />
                        </IconButton>
                      </Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Section>
        )}
      </Loaded>
      {open && <VersionsDialog space={open} path={space} notify={notify}
        onClose={() => { setOpen(null); status.reload(); }} />}
      {element}
    </Page>
  );
}

function VersionsDialog(props: {
  space: string; path: (id: string, action: string) => string;
  notify: <T>(work: Promise<T>, success: string) => Promise<T | undefined>; onClose: () => void;
}) {
  const versions = useApi<Versions>(props.path(props.space, 'versions'));
  const act = async (action: string, success: string) => {
    await props.notify(api(props.path(props.space, action), 'POST'), success);
    versions.reload();
  };
  return (
    <Dialog open onClose={props.onClose} fullWidth maxWidth="sm">
      <DialogTitle>Versions of {props.space}</DialogTitle>
      <DialogContent>
        <Loaded state={versions}>
          {(v) => (
            <Table size="small">
              <TableBody>
                {v.versions.map((ver) => (
                  <TableRow key={ver.version}>
                    <TableCell>{ver.version} {ver.label && <Chip size="small" label={ver.label} />}</TableCell>
                    <TableCell>{ver.documents} documents</TableCell>
                    <TableCell>{when(ver.created)}</TableCell>
                    <TableCell align="right">
                      {ver.version === v.active ? <Chip size="small" color="primary" label="Serving" />
                        : <Button size="small" variant="outlined"
                          onClick={() => act(`rollback?to=${ver.version}`, `Serving ${ver.version}; syncs are paused`)}>
                          Roll back
                        </Button>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </Loaded>
      </DialogContent>
      <DialogActions sx={{ justifyContent: 'flex-start', px: 3, pb: 2 }}>
        {versions.data?.pinned && (
          <Button variant="contained" onClick={() => act('resume', 'Syncs resumed')}>Resume syncs</Button>
        )}
        <Button variant="outlined" onClick={props.onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
