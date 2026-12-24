// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Text } from '@mantine/core';
import { useState } from 'react';
import { api, useApi } from '../../api';
import { ChevronRight, Trash } from '../../icons';
import { stamp } from '../../ui/stamp';
import { type Column, type ConfirmState, Confirm, DataTable, ErrorBlock, Grants, Section, notify } from '../../ui';

interface Allowed { id: string; name: string; scopes: string[]; granted_at: number; expires_at: number; last_used_at: number | null }
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

// The apps this person allowed to use the gateway as them, and a way to take that back
export default function MyApps() {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const view = useApi<{ apps: Allowed[] }>('/me/apps');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  if (view.error) return <ErrorBlock error={view.error} onRetry={view.reload} />;
  if (!view.data) return null;  // My tokens above shows the one loading mark for the page
  const revoke = (a: Allowed) => setConfirm({
    title: `Remove ${a.name}?`, label: 'Remove', danger: true, body: 'It stops working at once. It must ask you again to come back.',
    run: async () => { await notify(api(`/me/apps/${a.id}`, 'DELETE'), 'Removed'); view.reload(); },
  });
  const toggle = (id: string) => setOpen((o) => { const n = new Set(o); if (!n.delete(id)) n.add(id); return n; });
  const columns: Column<Allowed>[] = [
    { key: 'caret', width: '4%', title: <span className="sr-only">Details</span>,
      render: (a) => <span className="row-caret" data-open={open.has(a.id) || undefined} aria-hidden="true"><ChevronRight size={14} /></span> },
    { key: 'name', width: '56%', title: 'App', render: (a) => <Text size="sm" fw={500}>{a.name}</Text> },
    { key: 'used', width: '40%', title: 'Last used',
      render: (a) => (a.last_used_at ? <span className="mono" style={{ whiteSpace: 'nowrap' }}>{stamp(iso(a.last_used_at), 'local')}</span> : <Text size="sm" c="dimmed">Never used</Text>) },
  ];
  const details = (a: Allowed) => (
    <dl className="kv" style={{ padding: '12px 0 0' }}>
      <dt>Allowed</dt>
      <dd><Grants value={a.scopes} empty="None" /></dd>
      <dt>Allowed on</dt>
      <dd className="mono">{stamp(iso(a.granted_at), 'local')}</dd>
      <dt />
      <dd><Button variant="outline" color="red" size="compact-sm" leftSection={<Trash size={13} />} onClick={() => revoke(a)}>Remove</Button></dd>
    </dl>
  );
  return (
    <Section title="My apps" description="Apps you let act for you.">
      {view.data.apps.length === 0 ? <Text size="sm" c="dimmed">You have not allowed any app yet.</Text>
        : <DataTable label="My apps" columns={columns} rows={view.data.apps} rowKey={(a) => a.id} onRowClick={(a) => toggle(a.id)}
          expanded={(a) => (open.has(a.id) ? details(a) : null)} />}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Section>
  );
}
