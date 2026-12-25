// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The signed-in person's own page, in tabs: profile, organizations, tokens and apps, and sign out.
import { Badge, Button, DirtyActions, Group, Text, TextInput } from '../ui/kit';
import { DetailsList, Inline, Row, Rows } from '../ui/FormRows';
import { useState } from 'react';
import { type Invitation, type Membership, api, session, switchTo } from '../api';
import { ExternalLink, LogOut } from '../icons';
import { type Column, Confirm, type ConfirmState, DataTable, EmptyBlock, ErrorBlock, Page, Section, notify, useGo } from '../ui';
import { IdChip } from '../ui/IdChip';
import { AnswerButtons, RoleChip, ago, expiry, inviter, roleOf, useInvitations } from '../ui/Invitations';
import { NameAvatar } from '../ui/NameAvatar';
import { Loading } from '../ui/Loading';
import { ORGS_PATH, ROLE } from '../ui/OrgDialog';
import { PageTabs, type TabItem, TabPanel, useTab } from '../ui/PageTabs';
import MyApps from './me/MyApps';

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
  const rename = useRename(current);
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
    { key: 'name', width: '45%', title: 'Organization', render: (m) => (
      <Group gap={10} wrap="nowrap"><NameAvatar name={m.org_id} kind="org" size={28} />
        <div style={{ minWidth: 0 }}><Group gap={8}><Text size="sm" fw={600}>{m.name}</Text>
          {m.org_id === claims.org && <Badge variant="light" size="xs">Current</Badge>}</Group>
          <Text size="xs" c="dimmed" className="mono">{m.org_id}</Text></div></Group>) },
    { key: 'relation', width: '30%', title: 'You are', render: (m) => <Badge variant="light" color={m.relation === 'owner' ? 'blue' : 'teal'}>{m.relation === 'owner' ? 'Owner' : ROLE[m.role] ?? m.role}</Badge> },
    { key: 'actions', width: '25%', title: <span className="sr-only">Actions</span>, render: (m) => (
      <Group gap={6} justify="flex-end" wrap="nowrap">
        {m.org_id !== claims.org && <Button size="xs" variant="default" onClick={() => switchTo(m.org_id, m.name)}>Switch</Button>}
        {m.relation === 'member' && <Button size="xs" variant="subtle" color="red" onClick={() => leave(m)}>Leave</Button>}
      </Group>) },
  ];
  const orgs = held.length > 0 || !!tenant;
  const none = !!tenant?.needs_org;  // no organization yet: tokens wait for the first one
  const tabs: TabItem[] = [
    { value: 'profile', label: 'Profile' },
    ...(orgs ? [{ value: 'organizations', label: none ? 'Invitations' : 'Organizations' }] : []),
    ...(none ? [] : [{ value: 'access', label: 'Access' }]),
    { value: 'security', label: 'Security' },
  ];
  const [tab, setTab] = useTab(tabs);
  return (
    <Page title="Account" description="Your profile, organizations and tokens."
      actions={tab === 'organizations' && current && rename.editable ? (
        <DirtyActions dirty={rename.dirty || rename.saving} saving={rename.saving} ready={!!rename.name.trim()}
          onSave={() => void rename.save()} onDiscard={rename.discard} />
      ) : undefined}
      tabs={<PageTabs id={TABS} tabs={tabs} value={tab} onChange={setTab} />}>
      <TabPanel id={TABS} value={tab}>
        {tab === 'profile' && (
          <Section title="Profile" description="Your name and email.">
            <Group gap="md" wrap="nowrap">
              <NameAvatar name={claims.email || who} size={48} />
              <div style={{ minWidth: 0 }}>
                <Text fw={500} truncate>{who}</Text>
                {claims.email && claims.email !== who && <Text size="sm" c="dimmed" truncate>{claims.email}</Text>}
              </div>
            </Group>
            <DetailsList label="Profile" items={[
              ['Name', who],
              ...(claims.email ? [['Email', claims.email] as [string, string]] : []),
              ...(claims.sso ? [['Sign-in', 'Single sign-on'] as [string, string]] : []),
              ...(current ? [['Organization', current.name] as [string, string]] : []),
            ]} />
          </Section>
        )}
        {tab === 'organizations' && (
          <>
            {current && <OrgSection membership={current} rename={rename} />}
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
            {session.can('tokens:issue') && (
              <Section title="Agents" description="Give an agent a key and address.">
                <Row label="Connect an agent" description="Make a key, then pick a client.">
                  <Inline><Button variant="default" onClick={() => go('connect')}>Connect an agent</Button></Inline>
                </Row>
              </Section>
            )}
            <MyApps />
          </>
        )}
        {tab === 'security' && (
          <>
            <Section title="Session" description="How you sign in here.">
              <Rows>
                <Row label="Sign out" description="End your session in this browser.">
                  <Inline><Button variant="default" leftSection={<LogOut size={14} />} onClick={session.signOut}>Sign out</Button></Inline>
                </Row>
                {claims.sso && (
                  <Row label="Password" description="Set a new password for signing in.">
                    <Inline><Button variant="default" component="a" href={RECOVERY}>Change password</Button></Inline>
                  </Row>
                )}
              </Rows>
            </Section>
            {tenant?.owner && (
              <Section title="Danger zone" description="These actions cannot be undone.">
                <Row label="Delete account" description="Removes you and your organizations.">
                  <Inline><Button variant="default" className="btn-danger" component="a" href={CONTROL_ACCOUNT}
                    rightSection={<ExternalLink size={14} />}>Delete account</Button></Inline>
                </Row>
              </Section>
            )}
          </>
        )}
      </TabPanel>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

// The current organization's name as typed, saved from the page header
function useRename(membership?: Membership) {
  const [name, setName] = useState(membership?.name ?? '');
  const [saving, setSaving] = useState(false);
  const editable = !!membership && (membership.relation === 'owner' || (membership.role === 'admin' && session.can('tokens:manage')));
  const save = async () => {
    if (!membership) return;
    setSaving(true);
    if (await notify(api(ORGS_PATH, 'PUT', { org_id: membership.org_id, name: name.trim() }), 'Renamed')) await session.load();
    setSaving(false);
  };
  return { name, setName, saving, editable, save, dirty: editable && name !== membership?.name, discard: () => setName(membership?.name ?? '') };
}

function OrgSection({ membership, rename }: { membership: Membership; rename: ReturnType<typeof useRename> }) {
  const claims = session.claims();
  const owner = membership.relation === 'owner';
  const { name, setName, editable, dirty } = rename;
  return (
    <Section title="Organization" description="The one you work in now.">
      <Rows>
        <Row label="Name" description="Shown to everyone in it." htmlFor="account-org-name">
          <TextInput id="account-org-name" value={name} maxLength={80} disabled={!editable} error={dirty && !name.trim() ? 'Enter a name' : undefined}
            onChange={(e) => setName(e.currentTarget.value)} />
        </Row>
        {claims.org && (
          <Row label="Handle" description="Its fixed name in addresses.">
            <Inline><IdChip value={claims.org} label="handle" /></Inline>
          </Row>
        )}
        <Row label="Billing" description={owner && claims.billing_url ? 'Plan, invoices and payment.' : 'Managed by the owner.'}>
          <Inline>
            {owner && claims.billing_url
              ? <Button component="a" href={claims.billing_url} variant="default" rightSection={<ExternalLink size={14} />}>Manage billing</Button>
              : <Text size="sm" c="dimmed">Ask the owner to change it.</Text>}
          </Inline>
        </Row>
      </Rows>
    </Section>
  );
}

function Invitations() {
  const list = useInvitations();
  const rows = list.data?.invitations ?? [];
  const columns: Column<Invitation>[] = [
    { key: 'org', width: '26%', title: 'Organization', render: (i) => (
      <Group gap={10} wrap="nowrap"><NameAvatar name={i.name} kind="org" size={28} />
        <div style={{ minWidth: 0 }}><Text size="sm" fw={600} truncate>{i.name}</Text>{i.tenant_name && <Text size="xs" c="dimmed" truncate>{i.tenant_name}</Text>}</div></Group>) },
    { key: 'role', width: '13%', title: 'Role', render: (i) => <RoleChip role={roleOf(i)} /> },
    { key: 'by', width: '23%', title: 'Invited by', render: (i) => (
      <div style={{ minWidth: 0 }}><Text size="sm" truncate>{inviter(i)}</Text>{i.invited_by_name && i.invited_by && <Text size="xs" c="dimmed" truncate>{i.invited_by}</Text>}</div>) },
    { key: 'received', width: '13%', title: 'Received', render: (i) => <Text size="sm" c="dimmed">{ago(i.created_at) || 'Recently'}</Text> },
    { key: 'expires', width: '15%', title: 'Expires', render: (i) => <Text size="sm" c="dimmed">{expiry(i).replace(/^Expires in /, 'In ')}</Text> },
    { key: 'actions', width: '10%', align: 'right' as const, title: <span className="sr-only">Actions</span>, render: (i) => <AnswerButtons i={i} /> },
  ];
  return (
    <Section title="Invitations" description="Organizations that invited you.">
      <div id="invitations" />
      {list.error ? <ErrorBlock error={list.error} onRetry={list.reload} /> : !list.data ? <Loading compact /> : rows.length === 0
        // copy-ok: nothing to do until someone invites you
        ? <EmptyBlock art="users" title="No pending invitations" description="Invitations to organizations appear here." />
        : <DataTable label="Invitations" columns={columns} rows={rows} rowKey={(i) => i.org_id} minWidth={720} />}
    </Section>
  );
}
