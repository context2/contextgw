// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Badge, Button, Group, Radio, Tabs, Text } from '@mantine/core';
import { type ReactNode, useState } from 'react';
import { api, useApi } from '../../api';
import { Confirm, type ConfirmState, ErrorBlock, Facts, Grants, Page, Section, TimeAgo, notify } from '../../ui';
import { Orb } from '../../ui/Orb';
import { PersonStatus } from './PersonStatus';
import { Loading } from '../../ui/Loading';
import { type Action, type Person, ROLE_LABEL, type Role, type RoleInfo, iso, roleLabel, who } from './types';

const when = (seconds: number | null) => (seconds ? <TimeAgo iso={iso(seconds)} /> : 'Never');

export default function UserView({ id }: { id: string }) {
  const view = useApi<{ people: Person[]; catalog: RoleInfo[] }>('/admin/console/users');
  const [tab, setTab] = useState('profile');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const p = view.data?.people.find((x) => x.id === id);
  const name = p ? who(p) : view.error ? id : '';

  const run = async (action: Action, done: string, role?: Role | null) => {
    await notify(api('/admin/console/users/action', 'POST', { id, action, role: role ?? null }), done);
    view.reload();
  };
  const ask = (action: Action, title: string, label: string, body: string, done: string, danger = false, role?: Role | null) => setConfirm({
    title, label, danger, body, run: () => run(action, done, role),
  });
  const [pick, setPick] = useState<Role | null>(null);
  const chosen = pick ?? p?.role ?? 'member';

  return (
    <Page title={name} crumbs={[{ label: 'Users', to: ['users'] }, { label: name }]}
      description={p ? (p.name ? p.email ?? p.sub : undefined) : undefined}
      tabs={(
        <Tabs value={tab} onChange={(v) => v && setTab(v)}>
          <Tabs.List>
            <Tabs.Tab value="profile">Profile</Tabs.Tab>
            <Tabs.Tab value="role">Role</Tabs.Tab>
            <Tabs.Tab value="sessions">Active sessions</Tabs.Tab>
          </Tabs.List>
        </Tabs>
      )}
      actions={p && (
        <>
          {p.status === 'pending' && <Button onClick={() => void run('approve', `Approved ${who(p)}`)}>Approve</Button>}
          {p.status === 'disabled' && <Button onClick={() => void run('enable', `Enabled ${who(p)}`)}>Enable</Button>}
          {p.status !== 'disabled' && (
            <Button variant="default" color="red" disabled={p.you}
              onClick={() => ask('disable', 'Disable this person?', 'Disable', `${who(p)} is signed out and cannot sign in until you enable them again.`, `Disabled ${who(p)}`, true)}>
              Disable
            </Button>
          )}
        </>
      )}>
      {view.error && <ErrorBlock error={view.error} />}
      {!view.error && !view.data && <Loading compact />}
      {view.data && !p && <ErrorBlock error="This person is not in the list." />}
      {p && tab === 'profile' && (
        <Section title="Profile">
          <Group gap="md" mb="lg" wrap="nowrap">
            <Orb name={p.email ?? p.sub} size={48} />
            <div>
              <Group gap={6}>
                <Text fw={500}>{who(p)}</Text>
                {p.you && <Badge variant="outline">You</Badge>}
                <Badge color="gray" variant="light">{roleLabel(p)}</Badge>
                <PersonStatus status={p.status} />
              </Group>
              <Text size="sm" c="dimmed">{p.email ?? p.sub}</Text>
            </div>
          </Group>
          <Facts items={[
            ['Name', p.name ?? '-'], ['Email', p.email ?? '-'], ['Subject', <span className="mono" key="s">{p.sub}</span>],
            ['First sign-in', when(p.created_at)], ['Last sign-in', when(p.last_login_at)],
          ]} />
        </Section>
      )}
      {p && tab === 'role' && (
        <Section title="Role" description="What this person may manage. A role never opens a space: who may read what is set on each space.">
          <Row label="Provider roles" hint={p.override ? 'The role below was set here and wins over the provider' : 'A provider role named owner, admin or developer gives that role'}>
            <Grants value={p.roles} empty="None" />
          </Row>
          <Radio.Group value={chosen} onChange={(v) => setPick(v as Role)} mt="md">
            <div className="rows">
              {(view.data?.catalog ?? []).map((r) => (
                <Radio key={r.role} value={r.role} label={ROLE_LABEL[r.role]} description={r.about} py={6}
                  disabled={p.you || !r.assignable} />
              ))}
            </div>
          </Radio.Group>
          <Group mt="md">
            <Button disabled={p.you || chosen === p.role}
              onClick={() => ask('set_role', `Make ${who(p)} ${ROLE_LABEL[chosen].toLowerCase()}?`, 'Change role',
                `${who(p)} is signed out and gets the new role at their next sign-in. It stays until you clear it, whatever the provider says.`, 'Role changed', false, chosen)}>
              Change role
            </Button>
            {p.override && !p.you && (
              <Button variant="default" onClick={() => void run('set_role', 'Role follows the provider again', null)}>Follow the provider</Button>
            )}
          </Group>
          {p.you && <Text size="xs" c="dimmed" mt="xs">You cannot change your own role.</Text>}
        </Section>
      )}
      {p && tab === 'sessions' && (
        <Section title="Active sessions" description="Where this person is signed in to the console now.">
          <Row label="Sessions"><span className="tabular">{p.sessions}</span></Row>
          <Group mt="md">
            <Button variant="default" disabled={p.sessions === 0} onClick={() => void run('sign_out', `Signed ${who(p)} out`)}>Sign out everywhere</Button>
          </Group>
        </Section>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <Group justify="space-between" wrap="wrap" gap="xs" py="xs">
      <div>
        <Text size="sm" fw={500}>{label}</Text>
        {hint && <Text size="xs" c="dimmed">{hint}</Text>}
      </div>
      <Text size="sm" component="div">{children}</Text>
    </Group>
  );
}
