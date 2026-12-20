// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Group, Tabs, Text } from '@mantine/core';
import { type ReactNode, useState } from 'react';
import { api, useApi } from '../../api';
import { Confirm, type ConfirmState, ErrorBlock, Facts, Page, Section, TimeAgo, notify } from '../../ui';
import { Orb } from '../../ui/Orb';
import { PersonStatus } from './PersonStatus';
import { Loading } from '../../ui/Loading';
import { type Action, type Person, iso, roleLabel, who } from './types';

const when = (seconds: number | null) => (seconds ? <TimeAgo iso={iso(seconds)} /> : 'Never');

export default function UserView({ id }: { id: string }) {
  const view = useApi<{ people: Person[] }>('/admin/console/users');
  const [tab, setTab] = useState('profile');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const p = view.data?.people.find((x) => x.id === id);
  const name = p ? who(p) : view.error ? id : '';

  const run = async (action: Action, done: string) => {
    await notify(api('/admin/console/users/action', 'POST', { id, action }), done);
    view.reload();
  };
  const ask = (action: Action, title: string, label: string, body: string, done: string, danger = false) => setConfirm({
    title, label, danger, body, run: () => run(action, done),
  });

  return (
    <Page title={name} crumbs={[{ label: 'Users', to: ['users'] }, { label: name }]}
      description={p ? (p.name ? p.email ?? p.sub : undefined) : undefined}
      tabs={(
        <Tabs value={tab} onChange={(v) => v && setTab(v)}>
          <Tabs.List>
            <Tabs.Tab value="profile">Profile</Tabs.Tab>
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
                {p.you && <Badge color="gray" variant="light">You</Badge>}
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
