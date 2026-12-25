// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Group, Text } from '../../ui/kit';
import { useState } from 'react';
import { api, useApi } from '../../api';
import { Confirm, type ConfirmState, ErrorBlock, Page, Section, TimeAgo, notify } from '../../ui';
import { DetailsList, Inline, Row } from '../../ui/FormRows';
import { NameAvatar } from '../../ui/NameAvatar';
import { PersonStatus } from './PersonStatus';
import { Loading } from '../../ui/Loading';
import { PageTabs, type TabItem, useTab } from '../../ui/PageTabs';
import { type Action, type Person, iso, roleLabel, who } from './types';

const when = (seconds: number | null) => (seconds ? <TimeAgo iso={iso(seconds)} /> : 'Never');

const TABS: TabItem[] = [{ value: 'profile', label: 'Profile' }, { value: 'sessions', label: 'Active sessions' }];

export default function UserView({ id }: { id: string }) {
  const view = useApi<{ people: Person[] }>('/admin/console/users');
  const [tab, setTab] = useTab(TABS);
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
      heading={p ? (
        <Group gap="md" wrap="nowrap" component="span">
          <NameAvatar name={p.email ?? p.sub} size={40} />
          <span>{name}</span>
        </Group>
      ) : undefined}
      description={p ? (
        <Group gap={8} mt={4} component="span">
          {p.name && <Text span size="sm" c="dimmed">{p.email ?? p.sub}</Text>}
          {p.you && <Badge color="gray" variant="light">You</Badge>}
          <Badge color="gray" variant="light">{roleLabel(p)}</Badge>
          <PersonStatus status={p.status} />
        </Group>
      ) : undefined}
      tabs={<PageTabs id="user" tabs={TABS} value={tab} onChange={setTab} />}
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
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      {!view.error && !view.data && <Loading compact />}
      {view.data && !p && <ErrorBlock error="This person is not in the list." />}
      {p && tab === 'profile' && (
        <Section title="Profile" description="Who this person is.">
          <DetailsList label="Profile" items={[
            ['Name', p.name ?? 'Not set'], ['Email', p.email ?? 'Not set'], ['Subject', <span className="mono" key="s">{p.sub}</span>],
            ['Role', roleLabel(p)], ['First sign-in', when(p.created_at)], ['Last sign-in', when(p.last_login_at)],
          ]} />
        </Section>
      )}
      {p && tab === 'sessions' && (
        <Section title="Active sessions" description="Where this person is signed in.">
          <Row label="Sessions" description={p.sessions === 0 ? 'Not signed in anywhere.' : p.sessions === 1 ? 'Signed in on one device.' : `Signed in on ${p.sessions} devices.`}>
            <Inline><Button variant="default" disabled={p.sessions === 0} onClick={() => void run('sign_out', `Signed ${who(p)} out`)}>Sign out everywhere</Button></Inline>
          </Row>
        </Section>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
