// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// One organization: what it holds against its plan, its people, and its settings, where it is suspended or deleted.
import { Anchor, Badge, Button, Card, Group, Progress, Select, SimpleGrid, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { api, session, useApi } from '../api';
import { ExternalLink, Lock, Play, Trash, UserPlus } from '../icons';
import { type Column, Confirm, type ConfirmState, DataTable, EmptyBlock, ErrorBlock, FormGrid, Page, Section, notify, useGo } from '../ui';
import { IdChip } from '../ui/IdChip';
import { InviteDialog } from '../ui/InviteDialog';
import { Loading } from '../ui/Loading';
import { type Org, ORGS_PATH, ROLE, saveOrg, usageLine } from '../ui/OrgDialog';
import { PageTabs, type TabItem, TabPanel, useTab } from '../ui/PageTabs';
import { StatusBadge } from '../ui/status';

interface Detail extends Omit<Org, 'children'> {
  gauges: { spaces: number; documents: number; tokens: number };
  today: Record<string, number>;
  limits: Record<string, number>;
  billing: { status?: string; renews_at?: string | null; cancel_at?: string | null };
  main: boolean;
  tenant: string | null;
  children: Org[];
}
interface Member { uid: string; email: string | null; name: string | null; role: string; relation: 'owner' | 'member'; joined_at: string | null }

const GAUGES: [string, string, (d: Detail) => number][] = [
  ['spaces', 'Spaces', (d) => d.gauges.spaces], ['documents', 'Documents', (d) => d.gauges.documents],
  ['tokens', 'Tokens', (d) => d.gauges.tokens], ['searches_per_day', 'Searches today', (d) => d.today.searches ?? 0],
];
const TABS: TabItem[] = [
  { value: 'overview', label: 'Overview' }, { value: 'members', label: 'Members' }, { value: 'settings', label: 'Settings' },
];
const BILLING: Record<string, string> = { active: 'Active', trialing: 'Trial', past_due: 'Payment due', canceled: 'Canceled', unpaid: 'Unpaid', none: 'No subscription' };

function Gauge({ label, used, cap }: { label: string; used: number; cap?: number }) {
  const pct = cap ? Math.min(100, (used / cap) * 100) : 0;
  return (
    <Card padding="md">
      <Text size="xs" c="dimmed">{label}</Text>
      <Text size="lg" fw={600} className="tabular">{used.toLocaleString()}{cap !== undefined && <Text span size="sm" c="dimmed"> of {cap.toLocaleString()}</Text>}</Text>
      {cap !== undefined && <Progress value={pct} size="sm" mt={6} color={pct >= 100 ? 'red' : pct >= 80 ? 'yellow' : 'blue'} aria-label={`${label}: ${used} of ${cap}`} />}
    </Card>
  );
}

export default function OrgView({ id }: { id: string }) {
  const detail = useApi<Detail>(`${ORGS_PATH}/${encodeURIComponent(id)}`);
  const [tab, setTab] = useTab(TABS);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const go = useGo();
  const d = detail.data;
  const membership = session.memberships().find((m) => m.org_id === (d?.tenant ?? id));
  const owner = membership?.relation === 'owner';
  const platform = !session.tenant() && !session.claims().org;  // the operator, who works across organizations
  const suspend = async () => {
    if (!d) return;
    const status = d.status === 'active' ? 'suspended' : 'active';
    await notify(api(ORGS_PATH, 'PUT', { org_id: d.org_id, name: d.name, description: d.description, parent: d.parent, logo_url: d.logo_url ?? '', status }),
      status === 'suspended' ? `Suspended ${d.name}` : `Reactivated ${d.name}`);
    detail.reload();
  };
  const remove = () => d && setConfirm({
    title: 'Delete this organization?', label: 'Delete', danger: true,
    body: `${d.name} is removed. It must hold no spaces and no organizations.`,
    run: async () => { if (await notify(api(`${ORGS_PATH}/${d.org_id}`, 'DELETE'), `Deleted ${d.name}`)) go('orgs'); },
  });
  const actions = d && (
    <Group gap={8}>
      {platform && (
        <Button variant="default" leftSection={d.status === 'active' ? <Lock size={14} /> : <Play size={14} />} onClick={suspend}>
          {d.status === 'active' ? 'Suspend' : 'Reactivate'}
        </Button>
      )}
      {!(d.main && !platform) && !d.declared && <Button variant="default" color="red" leftSection={<Trash size={14} />} onClick={remove}>Delete</Button>}
    </Group>
  );
  return (
    <Page title={d?.name ?? ''} description={d ? usageLine({ ...d, children: [] }) : undefined} crumbs={[{ label: 'Organizations', to: ['orgs'] }, { label: d?.name ?? '' }]}
      actions={actions || undefined}
      tabs={<PageTabs id="org" tabs={TABS} value={tab} onChange={setTab} />}>
      <TabPanel id="org" value={tab}>
        {detail.error ? <ErrorBlock error={detail.error} onRetry={detail.reload} /> : !d ? <Loading /> : tab === 'overview' ? (
          <>
            <Group gap={8}>
              <IdChip value={d.org_id} label="handle" />
              {d.main && <Badge variant="light" color="gray">Main</Badge>}
              <StatusBadge tone={d.status === 'active' ? 'success' : 'warning'} upper>{d.status}</StatusBadge>
            </Group>
            <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="sm">
              {GAUGES.map(([key, label, used]) => <Gauge key={key} label={label} used={used(d)} cap={d.limits[key]} />)}
            </SimpleGrid>
            <Section title="Plan" description="What this organization may use.">
              <Card padding="md">
                <Group justify="space-between" wrap="wrap">
                  <Stack gap={2}>
                    <Text fw={600}>{d.plan?.name ?? 'Standard'}</Text>
                    <Text size="sm" c="dimmed">{BILLING[d.billing?.status ?? 'none'] ?? d.billing?.status}{d.billing?.renews_at ? `, renews ${new Date(d.billing.renews_at).toLocaleDateString()}` : ''}</Text>
                  </Stack>
                  {owner && session.claims().billing_url
                    ? <Button component="a" href={session.claims().billing_url ?? undefined} variant="default" rightSection={<ExternalLink size={14} />}>Manage billing</Button>
                    : <Text size="sm" c="dimmed">Billing is managed by the owner.</Text>}
                </Group>
              </Card>
            </Section>
            {d.children.length > 0 && (
              <Section title="Organizations inside" description="Organizations this one holds.">
                <Stack gap={6}>
                  {d.children.map((c) => <Anchor key={c.org_id} size="sm" component="button" ta="left" onClick={() => go('orgs', c.org_id)}>{c.name}</Anchor>)}
                </Stack>
              </Section>
            )}
          </>
        ) : tab === 'members' ? <Members org={d} /> : <OrgSettings org={d} onSaved={detail.reload} />}
      </TabPanel>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

function Members({ org }: { org: Detail }) {
  const list = useApi<{ members: Member[] }>(`${ORGS_PATH}/${encodeURIComponent(org.org_id)}/members`);
  const [inviting, setInviting] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const path = (m: Member) => `${ORGS_PATH}/${encodeURIComponent(org.org_id)}/members/${m.uid}`;
  const setRole = async (m: Member, role: string | null) => {
    if (role && role !== m.role && await notify(api(path(m), 'PUT', { role }), `${m.email ?? m.name} is now ${ROLE[role]}`)) list.reload();
  };
  const remove = (m: Member) => setConfirm({
    title: 'Remove this member?', label: 'Remove', danger: true, body: `${m.email ?? m.name} loses access to ${org.name}. Their tokens stay until revoked.`,
    run: async () => { await notify(api(path(m), 'DELETE'), `Removed ${m.email ?? m.name}`); list.reload(); },
  });
  const invite = <Button leftSection={<UserPlus size={14} />} onClick={() => setInviting(true)}>Invite people</Button>;
  const people = list.data?.members ?? [];
  const columns: Column<Member>[] = [
    { key: 'who', title: 'Person', render: (m) => <div><Text size="sm" fw={600}>{m.name ?? m.email}</Text><Text size="xs" c="dimmed">{m.email}</Text></div> },
    { key: 'role', title: 'Role', render: (m) => m.relation === 'owner' ? <Badge variant="light">Owner</Badge> : (
      <Select size="xs" w={140} aria-label={`Role of ${m.email ?? m.name}`} value={m.role} allowDeselect={false}
        data={Object.entries(ROLE).map(([value, label]) => ({ value, label }))} onChange={(v) => setRole(m, v)} />) },
    { key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 96, render: (m) => m.relation === 'owner' ? null : (
      <Button size="xs" variant="subtle" color="red" onClick={() => remove(m)}>Remove</Button>) },
  ];
  return (
    <Section title="Members" description="People who work in this organization." actions={invite}>
      {list.error ? <ErrorBlock error={list.error} onRetry={list.reload} /> : !list.data ? <Loading compact /> : people.length <= 1
        ? <EmptyBlock art="users" title="Only you here" description="Invite people to this organization." action={invite} />
        : <DataTable label="Members" columns={columns} rows={people} rowKey={(m) => m.uid} />}
      <InviteDialog opened={inviting} orgs={[{ value: org.org_id, label: org.name }]} onClose={() => setInviting(false)} onSent={list.reload} />
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Section>
  );
}

function OrgSettings({ org, onSaved }: { org: Detail; onSaved: () => void }) {
  const [name, setName] = useState(org.name);
  const [description, setDescription] = useState(org.description);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    if (await saveOrg({ org_id: org.org_id, name, description, parent: org.parent, editing: true })) onSaved();
    setSaving(false);
  };
  const fixed = org.declared || (org.managed && !session.tenant());
  return (
    <Section title="Settings" description="Its name and description.">
      <FormGrid>
        <TextInput label="Name" value={name} maxLength={80} disabled={fixed} onChange={(e) => setName(e.currentTarget.value)} />
        <TextInput label="Description" value={description} disabled={fixed} onChange={(e) => setDescription(e.currentTarget.value)} />
      </FormGrid>
      <Group mt="md"><Button loading={saving} disabled={fixed || !name.trim()} onClick={save}>Save</Button></Group>
    </Section>
  );
}
