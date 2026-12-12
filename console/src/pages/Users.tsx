// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Badge, Group, SegmentedControl, Text } from '@mantine/core';
import { Check, KeyRound, LogOut, Trash } from '../icons';
import { useState } from 'react';
import { api, useApi } from '../api';
import { type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, Grants, ListShell, Page, TimeAgo, notify, useListing } from '../ui';
import { RowMenu } from '../ui/RowMenu';
import { StatusBadge, type Tone } from '../ui/status';
import { Loading } from '../ui/Loading';

type Status = 'active' | 'pending' | 'disabled';
interface Person {
  id: string; email: string | null; name: string | null; sub: string; role: 'admin' | 'user' | null; status: Status; roles: string[];
  created_at: number | null; last_login_at: number | null; override: boolean; sessions: number; you: boolean;
}
type Action = 'approve' | 'disable' | 'enable' | 'set_role' | 'sign_out';

const TONE: Record<Status, Tone> = { active: 'success', pending: 'warning', disabled: 'neutral' };
const LABEL: Record<Status, string> = { active: 'Active', pending: 'Waiting for approval', disabled: 'Disabled' };
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

export default function Users() {
  const view = useApi<{ people: Person[]; sso: boolean; mode: string }>('/admin/console/users');
  const [status, setStatus] = useState<'all' | Status>('all');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const all = view.data?.people ?? [];
  const shown = all.filter((p) => status === 'all' || p.status === status);
  const list = useListing(shown, {
    search: (p) => [p.email, p.name, p.sub, ...p.roles],
    sorts: { person: (p) => (p.name ?? p.email ?? p.sub).toLowerCase(), last_login_at: (p) => p.last_login_at ?? 0 },
    sort: ['last_login_at', 'desc'],
  });
  const count = (s: Status) => all.filter((p) => p.status === s).length;
  const who = (p: Person) => p.name ?? p.email ?? p.sub;

  const run = async (p: Person, action: Action, done: string, role?: 'admin' | 'user' | null) => {
    await notify(api('/admin/console/users/action', 'POST', { id: p.id, action, role: role ?? null }), done);
    view.reload();
  };
  const ask = (p: Person, action: Action, title: string, label: string, body: string, done: string, danger = false) => setConfirm({
    title, label, danger, body, run: () => run(p, action, done),
  });

  const columns: Column<Person>[] = [
    {
      key: 'person', title: 'Person', sortable: true,
      render: (p) => (
        <div>
          <Group gap={6}>
            <Text size="sm" fw={500}>{who(p)}</Text>
            {p.you && <Badge variant="outline">You</Badge>}
          </Group>
          <Text size="xs" c="dimmed">{p.email ?? p.sub}</Text>
        </div>
      ),
    },
    { key: 'role', title: 'Role', render: (p) => <Badge color="gray" variant="light">{p.role === 'admin' ? 'Admin' : 'User'}{p.override ? ', set here' : ''}</Badge> },
    { key: 'status', title: 'Status', render: (p) => <StatusBadge tone={TONE[p.status]}>{LABEL[p.status]}</StatusBadge> },
    { key: 'roles', title: 'Roles', render: (p) => <Grants value={p.roles} empty="None" /> },
    {
      key: 'last_login_at', title: 'Last sign-in', sortable: true,
      render: (p) => (p.last_login_at ? <Text size="sm" c="dimmed" component="span"><TimeAgo iso={iso(p.last_login_at)} /></Text> : <Text size="sm" c="dimmed">Never</Text>),
    },
    { key: 'sessions', title: 'Sessions', align: 'right', render: (p) => <span className="tabular">{p.sessions}</span> },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 96,
      render: (p) => (
        <RowMenu label={who(p)} actions={[
          ...(p.status === 'pending' ? [{ key: 'approve', label: 'Approve', icon: <Check size={14} />, onClick: () => void run(p, 'approve', `Approved ${who(p)}`) }] : []),
          ...(p.status === 'disabled' ? [{ key: 'enable', label: 'Enable', icon: <Check size={14} />, onClick: () => void run(p, 'enable', `Enabled ${who(p)}`) }] : []),
          { key: 'role', label: p.role === 'admin' ? 'Make a user' : 'Make an admin', icon: <KeyRound size={14} />, disabled: p.you,
            onClick: () => ask(p, 'set_role', p.role === 'admin' ? 'Make a user?' : 'Make an admin?', p.role === 'admin' ? 'Make a user' : 'Make an admin',
              `${who(p)} is signed out and gets the new role at their next sign-in. It stays until you clear it, whatever the provider says.`, 'Role changed') },
          { key: 'out', label: 'Sign out everywhere', icon: <LogOut size={14} />, disabled: p.sessions === 0, onClick: () => void run(p, 'sign_out', `Signed ${who(p)} out`) },
          ...(p.status !== 'disabled' ? [{ key: 'disable', label: 'Disable', icon: <Trash size={14} />, danger: true, disabled: p.you,
            onClick: () => ask(p, 'disable', 'Disable this person?', 'Disable', `${who(p)} is signed out and cannot sign in until you enable them again.`, `Disabled ${who(p)}`, true) }] : []),
        ]} />
      ),
    },
  ];

  return (
    <Page title="Users" description="People who signed in with single sign-on. The gateway role comes from the provider's roles unless you set one here.">
      {view.error ? <ErrorBlock error={view.error} /> : !view.data ? <Loading compact /> : (
        <>
          {!view.data.sso && (
            <Alert color="gray" variant="light" mb="md">Single sign-on is not set up (<code>identity.sso</code> in values.yaml), so nobody can sign in with it yet.</Alert>
          )}
          {view.data.mode === 'approval' && count('pending') > 0 && (
            <Alert color="yellow" variant="light" mb="md">{count('pending')} {count('pending') === 1 ? 'person is' : 'people are'} waiting for approval.</Alert>
          )}
          <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }}
            search={list.search} onSearch={list.setSearch} placeholder="Search people, emails or roles"
            empty={{ art: 'tokens', title: 'Nobody has signed in yet', description: 'People appear here the first time they sign in with single sign-on.' }}
            toolbar={(
              <SegmentedControl value={status} onChange={(v) => setStatus(v as 'all' | Status)} aria-label="Status"
                data={[{ value: 'all', label: `All ${all.length}` }, { value: 'active', label: `Active ${count('active')}` },
                  { value: 'pending', label: `Waiting ${count('pending')}` }, { value: 'disabled', label: `Disabled ${count('disabled')}` }]} />
            )}>
            {shown.length === 0 ? <Text size="sm" c="dimmed" ta="center" py="xl">No {status === 'all' ? '' : `${status} `}people.</Text>
              : <DataTable label="People" columns={columns} rows={shown} listing={list} rowKey={(p) => p.id} />}
          </ListShell>
        </>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
