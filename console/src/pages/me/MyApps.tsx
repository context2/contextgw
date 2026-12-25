// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Text } from '../../ui/kit';
import { Box } from '@wso2/oxygen-ui';
import { DetailsList } from '../../ui/FormRows';
import { useState } from 'react';
import { api, useApi } from '../../api';
import { Trash } from '../../icons';
import { Loading } from '../../ui/Loading';
import { stamp } from '../../ui/stamp';
import { type Column, type ConfirmState, Confirm, DataTable, ErrorBlock, RowCaret, Grants, Section, notify } from '../../ui';

interface Allowed { id: string; name: string; scopes: string[]; granted_at: number; expires_at: number; last_used_at: number | null }
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

// The apps this person allowed to use the gateway as them, and a way to take that back
export default function MyApps() {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const view = useApi<{ apps: Allowed[] }>('/me/apps');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  if (view.error) return <ErrorBlock error={view.error} onRetry={view.reload} />;
  if (!view.data) return <Loading compact />;
  const revoke = (a: Allowed) => setConfirm({
    title: `Remove ${a.name}?`, label: 'Remove', danger: true, body: 'It stops working at once. It must ask you again to come back.',
    run: async () => { await notify(api(`/me/apps/${a.id}`, 'DELETE'), 'Removed'); view.reload(); },
  });
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  const columns: Column<Allowed>[] = [
    { key: 'caret', width: '5%', title: <span className="sr-only">Details</span>,
      render: (a) => <RowCaret rowKey={a.id} name={a.name} open={open.has(a.id)} onToggle={() => toggle(a.id)} /> },
    { key: 'name', width: '55%', title: 'App', render: (a) => <Text size="sm" fw={500}>{a.name}</Text> },
    { key: 'used', width: '40%', title: 'Last used',
      render: (a) => (a.last_used_at ? <span className="mono" style={{ whiteSpace: 'nowrap' }}>{stamp(iso(a.last_used_at), 'local')}</span> : <Text size="sm" c="dimmed">Never used</Text>) },
  ];
  const details = (a: Allowed) => (
    <Box sx={{ pt: 1.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
      <DetailsList label="App details" items={[
        ['Allowed', <Grants key="g" value={a.scopes} empty="None" />],
        ['Allowed on', <span key="o" className="mono">{stamp(iso(a.granted_at), 'local')}</span>],
      ]} />
      <Group><Button variant="default" className="btn-danger" leftSection={<Trash size={14} />} onClick={() => revoke(a)}>Remove app</Button></Group>
    </Box>
  );
  return (
    <Section title="My apps" description="Apps you let act for you.">
      {view.data.apps.length === 0 ? <Text size="sm" c="dimmed">No apps act for you yet.</Text>
        : <DataTable label="My apps" columns={columns} rows={view.data.apps} rowKey={(a) => a.id} onRowClick={(a) => toggle(a.id)}
          expanded={(a) => (open.has(a.id) ? details(a) : null)} />}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Section>
  );
}
