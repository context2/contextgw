// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// One organization: its name, people, agents and plan, and its settings, where it is renamed, suspended or deleted.
import { Anchor, Badge, Button, DirtyActions, Group, Menu, Text, Textarea, TextInput } from '../ui/kit';
import { Box } from '@wso2/oxygen-ui';
import { DetailsList, Inline, Row, Rows } from '../ui/FormRows';
import { type ReactNode, useEffect, useState } from 'react';
import { api, makeDefault, session, switchTo, useApi } from '../api';
import { ArrowRight, ChevronDown, ExternalLink, Lock, Pencil, Play, Star, StarFilled, Trash, UserPlus } from '../icons';
import {
  type Column, Confirm, type ConfirmState, DataTable, EmptyBlock, ErrorBlock, Page, Section, notify, useGo,
} from '../ui';
import { IdChip } from '../ui/IdChip';
import { type Invite, InviteDialog } from '../ui/InviteDialog';
import { SentInvites } from '../ui/SentInvites';
import { Loading } from '../ui/Loading';
import { NameAvatar } from '../ui/NameAvatar';
import { PlanBadge } from '../ui/PlanBadge';
import { type Org, ORGS_PATH, ROLE, saveOrg } from '../ui/OrgDialog';
import { PageTabs, type TabItem, TabPanel, goToTab, useTab } from '../ui/PageTabs';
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

const BILLING: Record<string, string> = { active: 'Active', trialing: 'Trial', past_due: 'Payment due', canceled: 'Canceled', unpaid: 'Unpaid', none: 'No subscription' };

const of = (used?: number, cap?: number) => (used === undefined ? null : cap ? `${used.toLocaleString()} of ${cap.toLocaleString()}` : used.toLocaleString());

// The organization's facts and figures, as rows
function detailsOf(d: Detail, head?: Member): [string, ReactNode][] {
  const rows: [string, ReactNode | null][] = [
    ['Handle', <IdChip key="h" value={d.org_id} label="handle" />],
    ['Owner', head ? (
      <Group key="o" gap={8} wrap="nowrap" component="span">
        <NameAvatar name={head.email ?? head.name ?? head.uid} size={20} />
        <span>{head.name ?? head.email}</span>
      </Group>
    ) : null],
    ['Spaces', of(d.gauges?.spaces, d.limits?.spaces)],
    ['Documents', of(d.gauges?.documents, d.limits?.documents)],
    ['Agent keys', of(d.gauges?.tokens, d.limits?.tokens)],
    ['Searches today', of(d.today?.searches, d.limits?.searches_per_day)],
    ['Billing', d.billing?.status && BILLING[d.billing.status]
      ? `${BILLING[d.billing.status]}${d.billing.cancel_at ? `, ends ${stamp(d.billing.cancel_at, 'local').slice(0, 10)}` : d.billing.renews_at ? `, renews ${stamp(d.billing.renews_at, 'local').slice(0, 10)}` : ''}` : null],
  ];
  return rows.filter((r): r is [string, ReactNode] => r[1] !== null && r[1] !== undefined);
}

export default function OrgView({ id }: { id: string }) {
  const detail = useApi<Detail>(`${ORGS_PATH}/${encodeURIComponent(id)}`);
  const mine = session.saas() && id === session.claims().org;  // only the signed-in organization has its agents and skills listed
  const members = useApi<{ members: Member[] }>(`${ORGS_PATH}/${encodeURIComponent(id)}/members`);
  const agents = useApi<{ agents: AgentRow[] }>(mine ? '/admin/console/agents' : null);
  const invites = useApi<{ invites: Invite[] }>(session.tenant() || session.can('users:manage') ? '/admin/console/invites' : null);
  const count = (n?: number) => (n === undefined ? null : <Text span size="xs" c="dimmed" ml={8}>{n}</Text>);
  const tabs: TabItem[] = [{ value: 'members', label: <>Members{count(members.data?.members.length)}</> },
    ...(mine ? [{ value: 'agents', label: <>Agents{count(agents.data?.agents.length)}</> }] : []), { value: 'settings', label: 'Settings' }];
  const [tab, setTab] = useTab(tabs);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [inviting, setInviting] = useState(false);
  const go = useGo();
  const d = detail.data;
  const membership = session.memberships().find((m) => m.org_id === id);
  const owner = membership?.relation === 'owner';
  const [chosen, setChosen] = useState(session.claims().default_org);  // the star changes at once, before the session reloads
  useEffect(() => { const on = () => setChosen(session.claims().default_org); window.addEventListener('contextgw:default', on); return () => window.removeEventListener('contextgw:default', on); }, []);
  const isDefault = chosen === id;
  const platform = !session.tenant() && !session.claims().org;  // the operator, who works across organizations
  const people = members.data?.members ?? [];
  const head = people.find((m) => m.relation === 'owner');
  const canDelete = !!d && !(d.main && !platform) && !d.declared;
  const edit = useOrgEdit(d, detail.reload);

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
      {tab === 'settings' && !edit.fixed && (
        <DirtyActions dirty={edit.dirty || edit.saving} saving={edit.saving} ready={!!edit.name.trim()} onSave={() => void edit.save()} onDiscard={edit.discard} />
      )}
      {membership && id !== session.claims().org && <Button variant="default" onClick={() => void switchTo(id, d.name)}>Switch to this organization</Button>}
      {owner && session.claims().billing_url && (
        <Button component="a" href={session.claims().billing_url ?? undefined} rightSection={<ExternalLink size={14} />}>Upgrade plan</Button>
      )}
      <Menu position="bottom-end" width={220}>
        <Menu.Target><Button variant="default" rightSection={<ChevronDown size={14} />}>Organization actions</Button></Menu.Target>
        <Menu.Dropdown>
          {membership && (
            <Menu.Item leftSection={isDefault ? <StarFilled size={14} /> : <Star size={14} />} disabled={isDefault} onClick={() => void makeDefault(id, d.name)}>
              {isDefault ? 'Default organization' : 'Make default'}
            </Menu.Item>
          )}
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
          {d.description && <Box component="span" sx={{ display: 'block' }}>{d.description}</Box>}
          <Group gap={8} mt={8} component="span">
            <Badge component="span" color={d.status === 'active' ? 'green' : 'yellow'} variant="light">{d.status === 'active' ? 'Active' : 'Suspended'}</Badge>
            <PlanBadge name={d.plan?.name ?? 'Standard'} />
          </Group>
        </>
      ) : undefined}
      crumbs={[{ label: 'Organizations', to: ['orgs'] }, { label: d?.name ?? '' }]}
      actions={actions || undefined}>
      {detail.error ? <ErrorBlock error={detail.error} onRetry={detail.reload} /> : !d ? <Loading /> : (
        <>
        <Section title="Details" description="Who owns it and what it holds.">
          <DetailsList label="Organization details" items={detailsOf(d, head)} />
        </Section>
        <div>
        <PageTabs id="org" tabs={tabs} value={tab} onChange={setTab} />
        <Box sx={{ mt: 3 }}>
        <TabPanel id="org" value={tab}>
          {tab === 'members' && (
            <>
              <Members org={d} list={members} people={people} onInvite={() => setInviting(true)} setConfirm={setConfirm} />
              {(session.tenant() || session.can('users:manage')) && <SentInvites org={d} list={invites} />}
            </>
          )}
          {tab === 'agents' && <Agents rows={agents.data?.agents} error={agents.error} reload={agents.reload} />}
          {tab === 'settings' && <OrgSettings org={d} edit={edit} canDelete={canDelete} onDelete={remove} />}
        </TabPanel>
        </Box>
        </div>
        </>
      )}
      {d && <InviteDialog opened={inviting} orgs={[{ value: d.org_id, label: d.name }]} onClose={() => setInviting(false)} onSent={() => { members.reload(); invites.reload(); }} />}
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
      key: 'who', width: '42%', title: 'Person', render: (m) => (
        <Group gap={10} wrap="nowrap">
          <NameAvatar name={m.email ?? m.name ?? m.uid} size={30} />
          <div style={{ minWidth: 0 }}><Text size="sm" fw={600}>{m.name ?? m.email}</Text><Text size="xs" c="dimmed">{m.email}</Text></div>
        </Group>
      ),
    },
    { key: 'role', width: '20%', title: 'Role', render: (m) => <Text size="sm">{m.relation === 'owner' ? 'Owner' : ROLE[m.role] ?? m.role}</Text> },
    { key: 'joined', width: '24%', title: 'Joined', render: (m) => (m.joined_at ? <span className="mono" style={{ whiteSpace: 'nowrap' }}>{stamp(m.joined_at, 'local')}</span> : <Text size="sm" c="dimmed">Founder</Text>) },
    {
      key: 'actions', width: '14%', align: 'right' as const, title: <span className="sr-only">Actions</span>,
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
    { key: 'agent', width: '46%', title: 'Agent', render: (a) => <Anchor component="button" type="button" size="sm" fw={500} onClick={() => go('agents', a.agent)}>{a.agent}</Anchor> },
    { key: 'status', width: '24%', title: 'Status', render: (a) => <Badge color="gray" variant="light">{a.idle ? 'No calls yet' : 'Active'}</Badge> },
    { key: 'requests', width: '30%', align: 'right' as const, title: 'Requests today', render: (a) => <span className="tabular">{a.usage.requests_today?.toLocaleString() ?? '—'}</span> },
  ];
  return (
    <Section title="Agents" description="Agents that connect to this organization.">
      {error ? <ErrorBlock error={error} onRetry={reload} /> : !rows ? <Loading compact /> : rows.length === 0
        ? <EmptyBlock art="agents" title="No agents yet" description="Connect an agent to begin." action={<Button onClick={() => go('connect')}>Connect an agent</Button>} />
        : <DataTable label="Agents" columns={columns} rows={rows} rowKey={(a) => a.agent} />}
    </Section>
  );
}

// The organization's name and description as typed, saved from the page header
function useOrgEdit(org: Detail | undefined, onSaved: () => void) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);
  // oxlint-disable-next-line react/exhaustive-deps
  useEffect(() => { if (org) { setName(org.name); setDescription(org.description); } }, [org?.org_id, org?.name, org?.description]);
  const save = async () => {
    if (!org) return;
    setSaving(true);
    if (await saveOrg({ org_id: org.org_id, name, description, parent: org.parent, editing: true })) onSaved();
    setSaving(false);
  };
  const fixed = !org || org.declared || (org.managed && !session.tenant());
  const dirty = !fixed && !!org && (name !== org.name || description !== org.description);
  const discard = () => { if (org) { setName(org.name); setDescription(org.description); } };
  return { name, setName, description, setDescription, saving, save, fixed, dirty, discard };
}

function OrgSettings({ org, edit, canDelete, onDelete }: { org: Detail; edit: ReturnType<typeof useOrgEdit>; canDelete: boolean; onDelete: () => void }) {
  const go = useGo();
  const { name, setName, description, setDescription, fixed } = edit;
  return (
    <>
      <Section title="General" description="Its name and description.">
        <Rows>
          <Row label="Name" description="Shown to everyone in it." htmlFor="org-name" required>
            <TextInput id="org-name" required value={name} maxLength={80} disabled={fixed} error={!name.trim() ? 'Enter a name' : undefined}
              onChange={(e) => setName(e.currentTarget.value)} />
          </Row>
          <Row label="Description" description="What this organization is for." htmlFor="org-description">
            <Textarea id="org-description" minRows={2} value={description} disabled={fixed} onChange={(e) => setDescription(e.currentTarget.value)} />
          </Row>
        </Rows>
      </Section>
      <Section title="Plan" description="What this organization may use.">
        <Row label={org.plan?.name ?? 'Standard'} description={org.billing?.status && BILLING[org.billing.status] ? BILLING[org.billing.status] : 'Current plan.'}>
          <Inline>
            {(session.can('org:limits') || session.saas()) && (
              <Button variant="default" rightSection={<ArrowRight size={14} />} onClick={() => goToTab(go, 'limits', 'usage')}>See limits and usage</Button>
            )}
          </Inline>
        </Row>
      </Section>
      {canDelete && (
        <Section title="Danger zone" description="This cannot be undone.">
          <Row label="Delete organization" description="It must hold no spaces.">
            <Inline><Button variant="default" className="btn-danger" leftSection={<Trash size={14} />} onClick={onDelete}>Delete organization</Button></Inline>
          </Row>
        </Section>
      )}
    </>
  );
}
