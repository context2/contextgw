// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Badge, Button, Group, SegmentedControl, Text } from '../ui/kit';
import { useState } from 'react';
import { session, useApi } from '../api';
import { type Column, DataTable, ErrorBlock, ListShell, Page, TimeAgo, useGo, useListing } from '../ui';
import { NameAvatar } from '../ui/NameAvatar';
import { PersonStatus } from './users/PersonStatus';
import { Loading } from '../ui/Loading';
import UserView from './users/UserView';
import type { Person, Status } from './users/types';
import { iso, roleLabel, who } from './users/types';

export default function Users({ id }: { id?: string }) {
  return id ? <UserView id={id} /> : <UserList />;
}

function UserList() {
  const view = useApi<{ people: Person[]; sso: boolean; mode: string }>('/admin/console/users');
  const go = useGo();
  const [status, setStatus] = useState<'all' | Status>('all');
  const all = view.data?.people ?? [];
  const shown = all.filter((p) => status === 'all' || p.status === status);
  const list = useListing(shown, {
    search: (p) => [p.email, p.name, p.sub, ...p.roles],
    sorts: { person: (p) => (p.name ?? p.email ?? p.sub).toLowerCase(), last_login_at: (p) => p.last_login_at ?? 0 },
    sort: ['last_login_at', 'desc'],
  });
  const count = (s: Status) => all.filter((p) => p.status === s).length;

  const columns: Column<Person>[] = [
    {
      key: 'person', width: '50%', title: 'User', sortable: true,
      render: (p) => (
        <Group gap="sm" wrap="nowrap">
          <NameAvatar name={p.email ?? p.sub} size={36} />
          <div>
            <Group gap={6}>
              <Text size="sm" fw={500}>{p.email ?? p.sub}</Text>
              {p.you && <Badge color="gray" variant="light">You</Badge>}
              <PersonStatus status={p.status} />
            </Group>
            {p.name && <Text size="xs" c="dimmed">{who(p)}</Text>}
          </div>
        </Group>
      ),
    },
    { key: 'role', width: '20%', title: 'Role', render: (p) => <Badge color="gray" variant="light">{roleLabel(p)}</Badge> },
    {
      key: 'last_login_at', width: '30%', title: 'Last login', sortable: true,
      render: (p) => (p.last_login_at ? <Text size="sm" c="dimmed" component="span"><TimeAgo iso={iso(p.last_login_at)} /></Text> : <Text size="sm" c="dimmed">Never</Text>),
    },
  ];

  return (
    <Page title="Users" description="Everyone who has signed in.">
      {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !view.data ? <Loading compact /> : (
        <>
          {!view.data.sso && (
            <Alert color="gray" variant="light" mb="md">Single sign-on is not set up yet{session.saas() ? '' : <>. Set <code>identity.sso</code> to turn it on</>}.</Alert>
          )}
          {view.data.mode === 'approval' && count('pending') > 0 && (
            <Alert color="yellow" variant="light" mb="md">{count('pending')} {count('pending') === 1 ? 'person needs' : 'people need'} your approval to sign in.</Alert>
          )}
          <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }}
            search={list.search} onSearch={list.setSearch} placeholder="Search people, emails or roles"
            empty={{ art: 'users', title: 'No people yet', description: 'People appear after signing in.',
              action: <Button variant="default" onClick={() => go('orgs')}>Invite people</Button> }}
            toolbar={(
              <SegmentedControl value={status} onChange={(v) => setStatus(v as 'all' | Status)} aria-label="Status"
                data={[{ value: 'all', label: `All ${all.length}` }, { value: 'active', label: `Active ${count('active')}` },
                  { value: 'pending', label: `Pending ${count('pending')}` }, { value: 'disabled', label: `Disabled ${count('disabled')}` }]} />
            )}>
            {shown.length === 0 ? <Text size="sm" c="dimmed" ta="center" py="xl">No {status === 'all' ? '' : `${status} `}people.</Text>
              : <DataTable label="People" columns={columns} rows={shown} listing={list} rowKey={(p) => p.id} onRowClick={(p) => go('users', p.id)} />}
          </ListShell>
        </>
      )}
    </Page>
  );
}
