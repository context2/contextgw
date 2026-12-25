// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Text } from '../ui/kit';
import { Box } from '@wso2/oxygen-ui';
import { DetailsList } from '../ui/FormRows';
import { Trash } from '../icons';
import { useState } from 'react';
import { api, useApi } from '../api';
import { type Column, Confirm, type ConfirmState, CopyButton, DataTable, ErrorBlock, RowCaret, ListShell, Page, notify, useGo, useListing } from '../ui';
import { stamp } from '../ui/stamp';
import { Loading } from '../ui/Loading';

interface App { id: string; name: string; redirect_uris: string[]; created_at: number; last_used_at: number | null; tokens: number }
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

// Apps that registered themselves, such as MCP clients: removing one ends every token it holds
export default function Apps() {
  const go = useGo();
  const view = useApi<{ apps: App[] }>('/admin/console/oauth/apps');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  const all = view.data?.apps ?? [];
  const list = useListing(all, { search: (a) => [a.name, a.id], sorts: { created_at: (a) => a.created_at, name: (a) => a.name.toLowerCase() }, sort: ['created_at', 'desc'] });
  const remove = (a: App) => setConfirm({
    title: 'Remove this app?', label: 'Remove', danger: true,
    body: `${a.name} cannot sign anyone in again, and its ${a.tokens} live ${a.tokens === 1 ? 'token stops' : 'tokens stop'} working at once.`,
    run: async () => { await notify(api(`/admin/console/oauth/apps/${a.id}`, 'DELETE'), `Removed ${a.name}`); view.reload(); },
  });
  const columns: Column<App>[] = [
    { key: 'caret', width: '5%', title: <span className="sr-only">Details</span>,
      render: (a) => <RowCaret rowKey={a.id} name={a.name} open={open.has(a.id)} onToggle={() => toggle(a.id)} /> },
    { key: 'name', width: '45%', title: 'App', sortable: true,
      render: (a) => <div style={{ minWidth: 0 }}><Text size="sm" fw={500}>{a.name}</Text><Text size="xs" c="dimmed" className="mono">{a.id}</Text></div> },
    { key: 'tokens', width: '18%', align: 'right' as const, title: 'Live tokens', render: (a) => <span className="tabular">{a.tokens}</span> },
    { key: 'last', width: '32%', title: 'Last used',
      render: (a) => (a.last_used_at ? <span className="mono" style={{ whiteSpace: 'nowrap' }}>{stamp(iso(a.last_used_at), 'local')}</span> : <Text size="sm" c="dimmed">Never</Text>) },
  ];
  const details = (a: App) => (
    <Box sx={{ pt: 1.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
      <DetailsList label="App details" items={[
        ['App ID', <Group key="id" gap={4} wrap="nowrap"><span className="mono">{a.id}</span><CopyButton value={a.id} label="Copy app ID" /></Group>],
        ['Redirect addresses', <div key="r">{a.redirect_uris.map((u) => <div key={u} className="mono">{u}</div>)}</div>],
        ['Registered', <span key="c" className="mono">{stamp(iso(a.created_at), 'local')}</span>],
      ]} />
      <Group><Button variant="default" className="btn-danger" leftSection={<Trash size={14} />} onClick={() => remove(a)}>Remove app</Button></Group>
    </Box>
  );
  return (
    <Page title="Apps" description="Apps people sign in through.">
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !view.data ? <Loading compact /> : (
        <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
          placeholder="Search apps" empty={{ art: 'marketplace', title: 'No apps yet', description: 'Apps register when people connect.',
            action: <Button variant="default" onClick={() => go('connect')}>Connect an app</Button> }}>
          <DataTable label="Apps" columns={columns} rows={all} listing={list} rowKey={(a) => a.id} onRowClick={(a) => toggle(a.id)}
            expanded={(a) => (open.has(a.id) ? details(a) : null)} />
        </ListShell>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
