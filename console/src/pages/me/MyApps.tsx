// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Text } from '@mantine/core';
import { useState } from 'react';
import { api, useApi } from '../../api';
import { Trash } from '../../icons';
import { type Column, type ConfirmState, Confirm, DataTable, ErrorBlock, Grants, Section, TimeAgo, notify } from '../../ui';

interface Allowed { id: string; name: string; scopes: string[]; granted_at: number; expires_at: number; last_used_at: number | null }
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

// The apps this person allowed to use the gateway as them, and a way to take that back
export default function MyApps() {
  const view = useApi<{ apps: Allowed[] }>('/me/apps');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  if (view.error) return <ErrorBlock error={view.error} />;
  if (!view.data) return null;  // My tokens above shows the one loading mark for the page
  const revoke = (a: Allowed) => setConfirm({
    title: `Remove ${a.name}?`, label: 'Remove', danger: true, body: 'It stops working at once. It must ask you again to come back.',
    run: async () => { await notify(api(`/me/apps/${a.id}`, 'DELETE'), 'Removed'); view.reload(); },
  });
  const columns: Column<Allowed>[] = [
    { key: 'name', title: 'App', render: (a) => <Text size="sm" fw={500}>{a.name}</Text> },
    { key: 'scopes', title: 'Allowed', render: (a) => <Grants value={a.scopes} empty="None" /> },
    { key: 'granted', title: 'Allowed on', render: (a) => <Text size="sm" c="dimmed" component="span"><TimeAgo iso={iso(a.granted_at)} /></Text> },
    { key: 'used', title: 'Last used', render: (a) => (a.last_used_at ? <Text size="sm" c="dimmed" component="span"><TimeAgo iso={iso(a.last_used_at)} /></Text> : <Text size="sm" c="dimmed">Never used</Text>) },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 64,
      render: (a) => <Button variant="subtle" color="red" size="compact-sm" leftSection={<Trash size={13} />} onClick={() => revoke(a)}>Remove</Button>,
    },
  ];
  return (
    <Section title="My apps" description="Apps you allowed to use the gateway as you. Remove one to end its access.">
      {view.data.apps.length === 0 ? <Text size="sm" c="dimmed">You have not allowed any app yet.</Text>
        : <DataTable label="My apps" columns={columns} rows={view.data.apps} rowKey={(a) => a.id} />}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Section>
  );
}
