// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Code, Text } from '@mantine/core';
import { Trash } from '../icons';
import { useState } from 'react';
import { api, useApi } from '../api';
import { type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, ListShell, Page, TimeAgo, notify, useGo, useListing } from '../ui';
import { RowMenu } from '../ui/RowMenu';
import { Loading } from '../ui/Loading';

interface App { id: string; name: string; redirect_uris: string[]; created_at: number; last_used_at: number | null; tokens: number }
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

// Apps that registered themselves, such as MCP clients: removing one ends every token it holds
export default function Apps() {
  const go = useGo();
  const view = useApi<{ apps: App[] }>('/admin/console/oauth/apps');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const all = view.data?.apps ?? [];
  const list = useListing(all, { search: (a) => [a.name, a.id], sorts: { created_at: (a) => a.created_at, name: (a) => a.name.toLowerCase() }, sort: ['created_at', 'desc'] });
  const remove = (a: App) => setConfirm({
    title: 'Remove this app?', label: 'Remove', danger: true,
    body: `${a.name} cannot sign anyone in again, and its ${a.tokens} live ${a.tokens === 1 ? 'token stops' : 'tokens stop'} working at once.`,
    run: async () => { await notify(api(`/admin/console/oauth/apps/${a.id}`, 'DELETE'), `Removed ${a.name}`); view.reload(); },
  });
  const columns: Column<App>[] = [
    { key: 'name', title: 'App', sortable: true, render: (a) => <div><Text size="sm" fw={500}>{a.name}</Text><Code>{a.id}</Code></div> },
    { key: 'redirect', title: 'Returns to', render: (a) => <Text size="sm" c="dimmed" truncate maw={260}>{a.redirect_uris.map((u) => new URL(u).host).join(', ')}</Text> },
    { key: 'tokens', title: 'Live tokens', align: 'right', render: (a) => <span className="tabular">{a.tokens}</span> },
    { key: 'last', title: 'Last used', render: (a) => (a.last_used_at ? <Text size="sm" c="dimmed" component="span"><TimeAgo iso={iso(a.last_used_at)} /></Text> : <Text size="sm" c="dimmed">Never</Text>) },
    { key: 'created_at', title: 'Registered', sortable: true, render: (a) => <Text size="sm" c="dimmed" component="span"><TimeAgo iso={iso(a.created_at)} /></Text> },
    { key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 64,
      render: (a) => <RowMenu label={a.name} actions={[{ key: 'remove', label: 'Remove', icon: <Trash size={14} />, danger: true, onClick: () => remove(a) }]} /> },
  ];
  return (
    <Page title="Apps" description="Apps people sign in through.">
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !view.data ? <Loading compact /> : (
        <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
          placeholder="Search apps" empty={{ art: 'marketplace', title: 'No apps yet', description: 'Apps register when people connect.',
            action: <Button variant="default" onClick={() => go('connect')}>Connect an app</Button> }}>
          <DataTable label="Apps" columns={columns} rows={all} listing={list} rowKey={(a) => a.id} />
        </ListShell>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
