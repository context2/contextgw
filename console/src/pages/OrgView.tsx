// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// One organization: its name, people, agents and plan, and its settings, where it is renamed, suspended or deleted.
import { Anchor, Badge, Button, Group, Menu, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { api, session, switchTo, useApi } from '../api';
import { ChevronDown, ExternalLink, Lock, Pencil, Play, Trash, UserPlus } from '../icons';
import {
  type Column, Confirm, type ConfirmState, DataTable, EmptyBlock, ErrorBlock, FormGrid, Page, Section, notify, useGo,
} from '../ui';
import { IdChip } from '../ui/IdChip';
import { InviteDialog } from '../ui/InviteDialog';
import { Loading } from '../ui/Loading';
import { Orb } from '../ui/Orb';
import { type Org, ORGS_PATH, ROLE, saveOrg } from '../ui/OrgDialog';
import { PageTabs, type TabItem, TabPanel, useTab } from '../ui/PageTabs';
import { PlanLimits, PlanUsage } from '../ui/PlanUsage';
import { stamp } from '../ui/stamp';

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
interface AgentRow { agent: string; idle?: boolean; usage: { requests_today?: number | null } }

const GAUGES: [string, string, (d: Detail) => number][] = [
  ['spaces', 'Spaces', (d) => d.gauges.spaces], ['documents', 'Documents', (d) => d.gauges.documents],
  ['tokens', 'Access tokens', (d) => d.gauges.tokens], ['searches_per_day', 'Searches today', (d) => d.today.searches ?? 0],
];
const BILLING: Record<string, string> = { active: 'Active', trialing: 'Trial', past_due: 'Payment due', canceled: 'Canceled', unpaid: 'Unpaid', none: 'No subscription' };

export default function OrgView({ id }: { id: string }) {
  const detail = useApi<Detail>(`${ORGS_PATH}/${encodeURIComponent(id)}`);
  const mine = session.saas() && id === session.claims().org;  // only the signed-in organization has its agents and skills listed
  const members = useApi<{ members: Member[] }>(`${ORGS_PATH}/${encodeURIComponent(id)}/members`);
  const agents = useApi<{ agents: AgentRow[] }>(mine ? '/admin/console/agents' : null);
  const count = (n?: number) => (n === undefined ? null : <Text span size="xs" c="dimmed" ml={8}>{n}</Text>);
  const tabs: TabItem[] = [{ value: 'overview', label: 'Overview' }, { value: 'members', label: <>Members{count(members.data?.members.length)}</> },
    ...(mine ? [{ value: 'agents', label: <>Agents{count(agents.data?.agents.length)}</> }] : []), { value: 'settings', label: 'Settings' }];
  const [tab, setTab] = useTab(tabs);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [inviting, setInviting] = useState(false);
  const go = useGo();
  const d = detail.data;
  const membership = session.memberships().find((m) => m.org_id === id);
  const owner = membership?.relation === 'owner';
  const platform = !session.tenant() && !session.claims().org;  // the operator, who works across organizations
  const people = members.data?.members ?? [];
  const head = people.find((m) => m.relation === 'owner');
  const canDelete = !!d && !(d.main && !platform) && !d.declared;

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
    <>
      {membership && id !== session.claims().org && <Button variant="default" onClick={() => void switchTo(id, d.name)}>Switch to this organization</Button>}
      {owner && session.claims().billing_url && (
        <Button component="a" href={session.claims().billing_url ?? undefined} rightSection={<ExternalLink size={14} />}>Upgrade plan</Button>
      )}
      <Menu position="bottom-end" width={220}>
        <Menu.Target><Button variant="default" rightSection={<ChevronDown size={14} />}>Organization actions</Button></Menu.Target>
        <Menu.Dropdown>
          <Menu.Item leftSection={<Pencil size={14} />} onClick={() => setTab('settings')}>Rename</Menu.Item>
          {platform && <Menu.Item leftSection={d.status === 'active' ? <Lock size={14} /> : <Play size={14} />} onClick={suspend}>{d.status === 'active' ? 'Suspend' : 'Reactivate'}</Menu.Item>}
          {canDelete && <Menu.Item color="red" leftSection={<Trash size={14} />} onClick={remove}>Delete</Menu.Item>}
        </Menu.Dropdown>
      </Menu>
    </>
  );
  return (
    <Page title={d?.name ?? ''} jump={false}
      description={d ? (
        <>
          {d.description}
          <span className="org-meta">
            <Badge component="span" color="gray" variant="light">{d.plan?.name ?? 'Standard'}</Badge>
            <Badge component="span" color={d.status === 'active' ? 'green' : 'yellow'} variant="light">{d.status === 'active' ? 'Active' : 'Suspended'}</Badge>
            <IdChip value={d.org_id} label="handle" />
          </span>
        </>
      ) : undefined}
      crumbs={[{ label: 'Organizations', to: ['orgs'] }, { label: d?.name ?? '' }]}
      actions={actions || undefined}
      tabs={<PageTabs id="org" tabs={tabs} value={tab} onChange={setTab} />}>
      {detail.error ? <ErrorBlock error={detail.error} onRetry={detail.reload} /> : !d ? <Loading /> : (
        <TabPanel id="org" value={tab}>
          {tab === 'overview' && (
            <div className="skill-cols">
              <div>
                {mine ? <PlanUsage /> : (
                  <PlanLimits plan={d.plan?.name ?? 'Standard'}
                    rows={GAUGES.map(([key, label, used]) => ({ key, label, info: `Your plan allows ${label.toLowerCase()} up to this limit.`, used: used(d), cap: d.limits[key] || null }))} />
                )}
              </div>
              <div>
                <Section title="Details">
                  <dl className="skill-facts">
                    {head && (
                      <div><dt>Owner</dt><dd><Group gap={8} wrap="nowrap"><Orb name={head.email ?? head.name ?? head.uid} size={20} />{head.name ?? head.email}</Group></dd></div>
                    )}
                    <div><dt>Handle</dt><dd><IdChip value={d.org_id} label="handle" /></dd></div>
                    <div><dt>Documents</dt><dd>{(d.document_count ?? d.gauges.documents).toLocaleString()}</dd></div>
                    <div><dt>Spaces</dt><dd>{d.spaces}</dd></div>
                    {d.parent && <div><dt>Parent</dt><dd>{d.parent}</dd></div>}
                  </dl>
                </Section>
                {d.children.length > 0 && (
                  <Section title="Organizations inside">
                    <div className="skill-chips">
                      {d.children.map((c) => <Anchor key={c.org_id} size="sm" component="button" ta="left" onClick={() => go('orgs', c.org_id)}>{c.name}</Anchor>)}
                    </div>
                  </Section>
                )}
              </div>
            </div>
          )}
          {tab === 'members' && <Members org={d} list={members} people={people} onInvite={() => setInviting(true)} setConfirm={setConfirm} />}
          {tab === 'agents' && <Agents rows={agents.data?.agents} error={agents.error} reload={agents.reload} />}
          {tab === 'settings' && <OrgSettings org={d} onSaved={detail.reload} owner={owner} canDelete={canDelete} onDelete={remove} />}
        </TabPanel>
      )}
      {d && <InviteDialog opened={inviting} orgs={[{ value: d.org_id, label: d.name }]} onClose={() => setInviting(false)} onSent={members.reload} />}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

function Members({ org, list, people, onInvite, setConfirm }: {
  org: Detail; list: ReturnType<typeof useApi<{ members: Member[] }>>; people: Member[]; onInvite: () => void; setConfirm: (c: ConfirmState) => void;
}) {
  const path = (m: Member) => `${ORGS_PATH}/${encodeURIComponent(org.org_id)}/members/${m.uid}`;
  const setRole = async (m: Member, role: string) => {
    if (role !== m.role && await notify(api(path(m), 'PUT', { role }), `${m.email ?? m.name} is now ${ROLE[role]}`)) list.reload();
  };
  const remove = (m: Member) => setConfirm({
    title: 'Remove this member?', label: 'Remove', danger: true, body: `${m.email ?? m.name} loses access to ${org.name}. Their tokens stay until revoked.`,
    run: async () => { await notify(api(path(m), 'DELETE'), `Removed ${m.email ?? m.name}`); list.reload(); },
  });
  const invite = <Button leftSection={<UserPlus size={14} />} onClick={onInvite}>Invite people</Button>;
  const columns: Column<Member>[] = [
    {
      key: 'who', title: 'Person', render: (m) => (
        <Group gap={10} wrap="nowrap">
          <Orb name={m.email ?? m.name ?? m.uid} size={30} />
          <div style={{ minWidth: 0 }}><Text size="sm" fw={600}>{m.name ?? m.email}</Text><Text size="xs" c="dimmed">{m.email}</Text></div>
        </Group>
      ),
    },
    { key: 'role', title: 'Role', width: 140, render: (m) => <Text size="sm">{m.relation === 'owner' ? 'Owner' : ROLE[m.role] ?? m.role}</Text> },
    { key: 'joined', title: 'Joined', width: 190, render: (m) => (m.joined_at ? <span className="mono" style={{ whiteSpace: 'nowrap' }}>{stamp(m.joined_at, 'local')}</span> : <Text size="sm" c="dimmed">Founder</Text>) },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 110,
      render: (m) => (m.relation === 'owner' ? null : (
        <Menu position="bottom-end" width={200}>
          <Menu.Target><Button size="xs" variant="subtle" color="gray" rightSection={<ChevronDown size={12} />} aria-label={`Manage ${m.email ?? m.name}`}>Manage</Button></Menu.Target>
          <Menu.Dropdown>
            {Object.entries(ROLE).filter(([value]) => value !== m.role).map(([value, label]) => (
              <Menu.Item key={value} onClick={() => setRole(m, value)}>Make {label}</Menu.Item>
            ))}
            <Menu.Divider />
            <Menu.Item color="red" onClick={() => remove(m)}>Remove</Menu.Item>
          </Menu.Dropdown>
        </Menu>
      )),
    },
  ];
  return (
    <Section title="Members" description="People who work in this organization." actions={invite}>
      {list.error ? <ErrorBlock error={list.error} onRetry={list.reload} /> : !list.data ? <Loading compact /> : people.length <= 1
        ? <EmptyBlock art="users" title="Only you here" description="Invite people to this organization." action={invite} />
        : <DataTable label="Members" columns={columns} rows={people} rowKey={(m) => m.uid} />}
    </Section>
  );
}

function Agents({ rows, error, reload }: { rows?: AgentRow[]; error?: string; reload: () => void }) {
  const go = useGo();
  const columns: Column<AgentRow>[] = [
    { key: 'agent', title: 'Agent', render: (a) => <Anchor component="button" type="button" size="sm" fw={500} onClick={() => go('agents', a.agent)}>{a.agent}</Anchor> },
    { key: 'status', title: 'Status', width: 150, render: (a) => <Badge color="gray" variant="light">{a.idle ? 'No calls yet' : 'Active'}</Badge> },
    { key: 'requests', title: 'Requests today', align: 'right', width: 160, render: (a) => <span className="tabular">{a.usage.requests_today?.toLocaleString() ?? '—'}</span> },
  ];
  return (
    <Section title="Agents" description="Agents that connect to this organization.">
      {error ? <ErrorBlock error={error} onRetry={reload} /> : !rows ? <Loading compact /> : rows.length === 0
        ? <EmptyBlock art="agents" title="No agents yet" description="Connect an agent to begin." action={<Button onClick={() => go('connect')}>Connect an agent</Button>} />
        : <DataTable label="Agents" columns={columns} rows={rows} rowKey={(a) => a.agent} />}
    </Section>
  );
}

function OrgSettings({ org, onSaved, owner, canDelete, onDelete }: { org: Detail; onSaved: () => void; owner: boolean; canDelete: boolean; onDelete: () => void }) {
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
    <>
      <Section title="Details" description="Its name and description.">
        <FormGrid>
          <TextInput label="Name" value={name} maxLength={80} disabled={fixed} onChange={(e) => setName(e.currentTarget.value)} />
          <TextInput label="Description" value={description} disabled={fixed} onChange={(e) => setDescription(e.currentTarget.value)} />
        </FormGrid>
        <Group mt="md"><Button loading={saving} disabled={fixed || !name.trim()} onClick={save}>Save</Button></Group>
      </Section>
      {owner && (
        <Section title="Plan and billing" description="Change the plan or see invoices.">
          <Group justify="space-between" wrap="wrap">
            <Text size="sm">{org.plan?.name ?? 'Standard'}, {BILLING[org.billing?.status ?? 'none'] ?? org.billing?.status}
              {org.billing?.renews_at ? `, renews ${stamp(org.billing.renews_at, 'local').slice(0, 10)}` : ''}</Text>
            {session.claims().billing_url && (
              <Button component="a" href={session.claims().billing_url ?? undefined} variant="default" rightSection={<ExternalLink size={14} />}>Manage billing</Button>
            )}
          </Group>
        </Section>
      )}
      {canDelete && (
        <Section title="Danger zone" description="This cannot be undone.">
          <Group justify="space-between" wrap="wrap">
            <Text size="sm">Delete this organization. It must hold no spaces.</Text>
            <Button variant="default" className="btn-danger" leftSection={<Trash size={14} />} onClick={onDelete}>Delete organization</Button>
          </Group>
        </Section>
      )}
    </>
  );
}
