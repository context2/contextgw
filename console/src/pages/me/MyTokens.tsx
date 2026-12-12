// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, Checkbox, Group, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { api, useApi } from '../../api';
import { KeyRound, Plus, Trash } from '../../icons';
import { type Column, CodeBlock, Confirm, type ConfirmState, DataTable, Dialog, ErrorBlock, Grants, Page, Section, TimeAgo, notify } from '../../ui';
import { LifetimeField } from '../../ui/LifetimeField';
import { Loading } from '../../ui/Loading';
import { StatusBadge, type Tone } from '../../ui/status';

interface Mine {
  id: string; label: string | null; groups: string[]; scopes: string[]; issued_at: number; expires_at: number;
  last_used_at: number | null; last_used_from: string | null; status: 'active' | 'expired' | 'revoked';
}
interface Listing { tokens: Mine[]; may: { groups: string[]; scopes: string[]; max_hours: number } }
interface Made { token: string; label: string; expires_in: number }

const TONE: Record<Mine['status'], Tone> = { active: 'success', expired: 'neutral', revoked: 'danger' };
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

// Tokens that are you, for tools that call the gateway on your behalf: your groups or fewer, shown once
export default function MyTokens() {
  const view = useApi<Listing>('/me/tokens');
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState('');
  const [groups, setGroups] = useState<string[] | null>(null);
  const [hours, setHours] = useState('168');
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const may = view.data?.may;
  const chosen = groups ?? may?.groups ?? [];

  const create = async () => {
    setBusy(true);
    const out = await notify(api<Made>('/me/tokens', 'POST', { label: label.trim(), groups: chosen, ttl_hours: Number(hours) }), 'Token created');
    setBusy(false);
    if (!out) return;
    setCreating(false);
    setLabel('');
    setGroups(null);
    setMade(out);
    view.reload();
  };
  const revoke = (t: Mine) => setConfirm({
    title: 'Revoke this token?', label: 'Revoke', danger: true, body: `${t.label ?? 'This token'} stops working at once.`,
    run: async () => { await notify(api(`/me/tokens/${t.id}`, 'DELETE'), 'Revoked'); view.reload(); },
  });
  const columns: Column<Mine>[] = [
    { key: 'label', title: 'Token', render: (t) => <Text size="sm" fw={500}>{t.label}</Text> },
    { key: 'groups', title: 'Groups', render: (t) => <Grants value={t.groups} empty="None" /> },
    { key: 'status', title: 'Status', render: (t) => <StatusBadge tone={TONE[t.status]}>{t.status === 'active' ? 'Active' : t.status === 'expired' ? 'Expired' : 'Revoked'}</StatusBadge> },
    { key: 'used', title: 'Last used', render: (t) => (t.last_used_at ? <Text size="sm" c="dimmed" component="span"><TimeAgo iso={iso(t.last_used_at)} /></Text> : <Text size="sm" c="dimmed">Never used</Text>) },
    { key: 'expires', title: 'Expires', render: (t) => <Text size="sm" c="dimmed" component="span"><TimeAgo iso={iso(t.expires_at)} /></Text> },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 64,
      render: (t) => <Button variant="subtle" color="red" size="compact-sm" disabled={t.status !== 'active'} leftSection={<Trash size={13} />} onClick={() => revoke(t)}>Revoke</Button>,
    },
  ];

  return (
    <Page title="My tokens" description="Tokens that are you, for a tool that calls the gateway for you, such as an MCP client. They can see what you can, or less."
      actions={<Button leftSection={<Plus size={13} />} onClick={() => setCreating(true)}>New token</Button>}>
      {view.error ? <ErrorBlock error={view.error} /> : !view.data ? <Loading compact /> : (
        <Section title="Your tokens" description="A token is shown once, when you create it. Revoke one you no longer use.">
          {view.data.tokens.length === 0 ? <Text size="sm" c="dimmed">You have no tokens yet.</Text>
            : <DataTable label="My tokens" columns={columns} rows={view.data.tokens} rowKey={(t) => t.id} />}
        </Section>
      )}

      <Dialog opened={creating} onClose={() => setCreating(false)} busy={busy} icon={<KeyRound size={22} />} title="New token"
        footer={(
          <>
            <Button variant="default" disabled={busy} onClick={() => setCreating(false)}>Cancel</Button>
            <Button loading={busy} disabled={!label.trim()} onClick={() => void create()}>Create</Button>
          </>
        )}>
        <TextInput label="Name" placeholder="Claude Desktop" value={label} maxLength={60} data-autofocus
          description="What it is for, so you can tell your tokens apart" onChange={(e) => setLabel(e.currentTarget.value)} />
        {(may?.groups.length ?? 0) > 0 && (
          <Checkbox.Group label="Groups" description="It can have fewer groups than you, never more" value={chosen} onChange={setGroups} mt="sm">
            <Group mt={6}>{may?.groups.map((g) => <Checkbox key={g} value={g} label={g} />)}</Group>
          </Checkbox.Group>
        )}
        <div style={{ marginTop: 12 }}><LifetimeField label="Expires after" value={hours} onChange={setHours} /></div>
      </Dialog>

      <Dialog opened={!!made} onClose={() => setMade(null)} size="lg" icon={<KeyRound size={22} />} title="Copy the new token"
        subtitle={made?.label} footer={<Button onClick={() => setMade(null)}>Done</Button>}>
        <Text size="sm" c="dimmed" mb="xs">It is shown once. Put it in your tool as the bearer token.</Text>
        <CodeBlock code={made?.token ?? ''} />
      </Dialog>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
