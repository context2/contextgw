// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The signed-in person's own page, in tabs: profile, organizations, tokens and apps, and sign out.
import { Badge, Button, Group, Stack, Text, TextInput } from '@mantine/core';
import { type ReactNode, useState } from 'react';
import { type Invitation, type Membership, api, consoleCall, session, switchTo, useApi } from '../api';
import { ExternalLink, LogOut } from '../icons';
import { type Column, Confirm, type ConfirmState, DataTable, EmptyBlock, ErrorBlock, Page, Section, notify, useGo } from '../ui';
import { consoleHref } from '../ui/context';
import { IdChip } from '../ui/IdChip';
import { Loading } from '../ui/Loading';
import { ORGS_PATH, ROLE } from '../ui/OrgDialog';
import { PageTabs, type TabItem, TabPanel, useTab } from '../ui/PageTabs';
import MyApps from './me/MyApps';
import MyTokens from './me/MyTokens';

const CONTROL_ACCOUNT = 'https://control.cxt2.xyz/account/profile#delete';
const RECOVERY = '/gate/recovery?app=console';
const TABS = 'account';

export default function Account() {
  const claims = session.claims();
  const tenant = session.tenant();
  const held = session.memberships();
  const current = held.find((m) => m.org_id === claims.org);
  const go = useGo();
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const who = claims.name || claims.email || claims.sub || 'Administrator';
  const leave = (m: Membership) => setConfirm({
    title: 'Leave this organization?', label: 'Leave', danger: true, body: `You lose access to ${m.name} until invited again.`,
    run: async () => {
      if (claims.uid && await notify(api(`${ORGS_PATH}/${encodeURIComponent(m.org_id)}/members/${claims.uid}`, 'DELETE'), `Left ${m.name}`)) {
        await session.load();
        window.location.reload();
      }
    },
  });
  const columns: Column<Membership>[] = [
    { key: 'name', title: 'Organization', render: (m) => (
      <div><Group gap={8}><Text size="sm" fw={600}>{m.name}</Text>
        {m.org_id === claims.org && <Badge variant="light" size="xs">Current</Badge>}</Group>
        <Text size="xs" c="dimmed" className="mono">{m.org_id}</Text></div>) },
    { key: 'relation', title: 'You are', render: (m) => <Badge variant="light" color={m.relation === 'owner' ? 'blue' : 'teal'}>{m.relation === 'owner' ? 'Owner' : ROLE[m.role] ?? m.role}</Badge> },
    { key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 180, render: (m) => (
      <Group gap={6} justify="flex-end" wrap="nowrap">
        {m.org_id !== claims.org && <Button size="xs" variant="default" onClick={() => switchTo(m.org_id, m.name)}>Switch</Button>}
        {m.relation === 'member' && <Button size="xs" variant="subtle" color="red" onClick={() => leave(m)}>Leave</Button>}
      </Group>) },
  ];
  const orgs = held.length > 0 || !!tenant;
  const none = !!tenant?.needs_org;  // no organization yet: tokens wait for the first one
  const create = <Button onClick={() => window.location.assign(consoleHref('onboarding'))}>Create organization</Button>;
  const tabs: TabItem[] = [
    { value: 'profile', label: 'Profile' },
    ...(orgs ? [{ value: 'organizations', label: 'Organizations' }] : []),
    ...(none ? [] : [{ value: 'access', label: 'Access' }]),
    { value: 'security', label: 'Security' },
  ];
  const [tab, setTab] = useTab(tabs);
  return (
    <Page title="Account" description="Your profile, organizations and tokens."
      tabs={<PageTabs id={TABS} tabs={tabs} value={tab} onChange={setTab} />}>
      <TabPanel id={TABS} value={tab}>
        {tab === 'profile' && (
          <Section title="Profile" description="Your name and email.">
            <div className="rows">
              <Row label="Name">{who}</Row>
              {claims.email && <Row label="Email">{claims.email}</Row>}
              {claims.sso && <Row label="Sign-in">Single sign-on</Row>}
              {current && <Row label="Organization">{current.name}</Row>}
            </div>
          </Section>
        )}
        {tab === 'organizations' && (
          <>
            {current && <OrgSection membership={current} />}
            {none && (
              <Section title="Organization" description="Where your spaces and agents live.">
                <EmptyBlock art="orgs" title="No organization yet" description="Create one to get started." action={create} />
              </Section>
            )}
            {tenant && <Invitations />}
            {held.length > 0 && (
              <Section title="Your organizations" description="Where you may work.">
                <DataTable label="Your organizations" columns={columns} rows={held} rowKey={(m) => m.org_id} />
              </Section>
            )}
          </>
        )}
        {tab === 'access' && (
          <>
            <MyTokens />
            {session.can('tokens:issue') && (
              <Group><Button variant="default" onClick={() => go('connect')}>Connect an agent</Button></Group>
            )}
            <MyApps />
          </>
        )}
        {tab === 'security' && (
          <>
            <Section title="Session" description="Sign out of this browser.">
              <Group gap={8}>
                <Button variant="default" leftSection={<LogOut size={14} />} onClick={session.signOut}>Sign out</Button>
                {claims.sso && <Button variant="default" component="a" href={RECOVERY}>Change password</Button>}
              </Group>
            </Section>
            {tenant?.owner && (
              <Section title="Danger zone" description="Deleting your account removes your organizations.">
                <Group>
                  <Button variant="default" color="red" component="a" href={CONTROL_ACCOUNT}
                    rightSection={<ExternalLink size={14} />}>Delete account</Button>
                </Group>
              </Section>
            )}
          </>
        )}
      </TabPanel>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

function OrgSection({ membership }: { membership: Membership }) {
  const claims = session.claims();
  const owner = membership.relation === 'owner';
  const [name, setName] = useState(membership.name);
  const rename = async () => {
    if (await notify(api(ORGS_PATH, 'PUT', { org_id: membership.org_id, name: name.trim() }), 'Renamed')) await session.load();
  };
  const editable = owner || (membership.role === 'admin' && session.can('tokens:manage'));
  return (
    <Section title="Organization" description="The one you work in now.">
      <Stack gap="sm">
        <Group gap={8} align="flex-end" wrap="wrap">
          <TextInput label="Name" value={name} maxLength={80} disabled={!editable} onChange={(e) => setName(e.currentTarget.value)} w={320} maw="100%" />
          {editable && <Button variant="default" disabled={!name.trim() || name === membership.name} onClick={rename}>Rename</Button>}
        </Group>
        <Group gap={8}>{claims.org && <IdChip value={claims.org} label="handle" />}</Group>
        {owner && claims.billing_url
          ? <Group><Button component="a" href={claims.billing_url} variant="default" rightSection={<ExternalLink size={14} />}>Manage billing</Button></Group>
          : <Text size="sm" c="dimmed">Billing is managed by the owner.</Text>}
      </Stack>
    </Section>
  );
}

function Invitations() {
  const list = useApi<{ invitations: Invitation[] }>('/console/invitations');
  const answer = async (i: Invitation, verb: 'accept' | 'decline') => {
    const done = await notify(consoleCall(`invitations/${verb}`, { org_id: i.org_id }), verb === 'accept' ? `Joined ${i.name}` : `Declined ${i.name}`);
    if (done) { await session.load(); list.reload(); }
  };
  const rows = list.data?.invitations ?? [];
  const columns: Column<Invitation>[] = [
    { key: 'org', title: 'Organization', render: (i) => <div><Text size="sm" fw={600}>{i.name}</Text>{i.tenant_name && <Text size="xs" c="dimmed">{i.tenant_name}</Text>}</div> },
    { key: 'role', title: 'Role', render: (i) => <Text size="sm" c="dimmed">{ROLE[i.role] ?? i.role}</Text> },
    { key: 'by', title: 'From', render: (i) => <Text size="sm" c="dimmed">{i.invited_by ?? ''}</Text> },
    { key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 180, render: (i) => (
      <Group gap={6} justify="flex-end" wrap="nowrap">
        <Button size="xs" onClick={() => answer(i, 'accept')}>Accept</Button>
        <Button size="xs" variant="subtle" onClick={() => answer(i, 'decline')}>Decline</Button>
      </Group>) },
  ];
  return (
    <Section title="Invitations" description="Organizations that invited you.">
      <div id="invitations" />
      {list.error ? <ErrorBlock error={list.error} onRetry={list.reload} /> : !list.data ? <Loading compact /> : rows.length === 0
        // copy-ok: nothing to do until someone invites you
        ? <EmptyBlock art="users" title="No invitations" description="Invitations to organizations appear here." />
        : <DataTable label="Invitations" columns={columns} rows={rows} rowKey={(i) => i.org_id} />}
    </Section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Group justify="space-between" wrap="wrap" gap="xs" className="row">
      <Text size="sm" fw={500}>{label}</Text>
      <Text size="sm" component="div">{children}</Text>
    </Group>
  );
}
