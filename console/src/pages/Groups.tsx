// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Groups an organization makes: users, agents and other groups, picked as one when sharing a space.
import { ActionIcon, Button, DirtyActions, Group, Select, Stack, Tabs, Text, Textarea, TextInput, Tooltip } from '../ui/kit';
import { useEffect, useState } from 'react';
import { api, session, useApi } from '../api';
import { Trash } from '../icons';
import { NameAvatar } from '../ui/NameAvatar';
import { type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, ListShell, Page, Section, notify, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { Row, Rows, useUnsavedWarning } from '../ui/FormRows';
import { loadChoices, useChoices } from '../ui/principals';

interface OrgGroup {
  name: string; description: string; users: string[]; agents: string[]; groups: string[];
  members: number; reach: number; spaces: string[]; parents: string[];
}
const NAME = /^[A-Za-z0-9_-]{2,40}$/;
const PATH = '/admin/console/groups';

export default function GroupsPage({ id }: { id?: string }) {
  return id ? <GroupEdit name={id === 'new' ? null : id} /> : <GroupList />;
}

function GroupList() {
  const view = useApi<{ groups: OrgGroup[]; limit: number }>(PATH);
  const go = useGo();
  const admin = !!session.claims().admin;
  const groups = view.data?.groups ?? [];
  const list = useListing(groups, {
    search: (g) => [g.name, g.description],
    sorts: { name: (g) => g.name.toLowerCase(), members: (g) => g.members, spaces: (g) => g.spaces.length },
    sort: ['name', 'asc'],
  });
  const create = admin ? <Button onClick={() => go('groups', 'new')}>Create group</Button> : undefined;
  const columns: Column<OrgGroup>[] = [
    { key: 'name', title: 'Group', sortable: true, render: (g) => (
      <div><Text size="sm" fw={600}>{g.name}</Text>{g.description && <Text size="xs" c="dimmed">{g.description}</Text>}</div>) },
    { key: 'members', title: 'Members', sortable: true, render: (g) => <span className="tabular">{g.members}</span> },
    { key: 'spaces', title: 'Spaces', sortable: true, render: (g) => <span className="tabular">{g.spaces.length}</span> },
  ];
  return (
    <Page title="Groups" description="Users, agents and groups, shared as one." actions={groups.length > 0 && create}>
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      <ListShell state={{ loading: !view.data && !view.error, count: groups.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search groups"
        empty={{ art: 'users', title: 'No groups yet', description: 'Create one to share spaces.', action: create }}>
        <DataTable label="Groups" columns={columns} rows={groups} listing={list} rowKey={(g) => g.name} onRowClick={(g) => go('groups', g.name)} />
      </ListShell>
    </Page>
  );
}

type Kind = 'users' | 'agents' | 'groups';
const EMPTY = { name: '', description: '', users: [] as string[], agents: [] as string[], groups: [] as string[] };
const formOf = (g?: OrgGroup) => (g ? { name: g.name, description: g.description ?? '', users: g.users, agents: g.agents, groups: g.groups } : EMPTY);

function GroupEdit({ name }: { name: string | null }) {
  const go = useGo();
  const choices = useChoices();
  const admin = !!session.claims().admin;
  const existing = useApi<OrgGroup>(name ? `${PATH}/${encodeURIComponent(name)}` : null);
  const [form, setForm] = useState(EMPTY);
  const [kind, setKind] = useState<Kind>('users');
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  useEffect(() => {
    const g = existing.data;
    if (g) setForm(formOf(g));
  }, [existing.data]);
  const dirty = admin && !busy && JSON.stringify(form) !== JSON.stringify(formOf(existing.data));
  useUnsavedWarning(dirty);
  if (name && existing.error) return <Page title={name}><ErrorBlock error={existing.error} onRetry={existing.reload} /></Page>;
  if ((name && !existing.data) || choices === undefined) return <Page title={name ?? 'New group'}><Loading /></Page>;
  const userLabel = new Map((choices?.users ?? []).map((u) => [u.subject, u.email || u.subject]));
  const options: Record<Kind, { value: string; label: string }[]> = {
    users: (choices?.users ?? []).map((u) => ({ value: u.subject, label: u.email || u.subject })),
    agents: (choices?.agents ?? []).map((a) => ({ value: a, label: a })),
    groups: (choices?.groups ?? []).filter((g) => g !== form.name).map((g) => ({ value: g, label: g })),
  };
  const free = options[kind].filter((o) => !form[kind].includes(o.value));
  const add = () => { if (pick) { setForm({ ...form, [kind]: [...form[kind], pick] }); setPick(null); } };
  const remove = (k: Kind, v: string) => setForm({ ...form, [k]: form[k].filter((x) => x !== v) });
  const badName = !NAME.test(form.name);
  const save = async () => {
    setTried(true);
    if (badName) return;
    setBusy(true);
    const body = { ...form, description: form.description.trim() };
    const done = await notify(name ? api(`${PATH}/${encodeURIComponent(name)}`, 'PUT', body) : api(PATH, 'POST', body), name ? 'Group saved' : 'Group created');
    setBusy(false);
    if (done) { void loadChoices(true); setForm(body); go('groups'); }
  };
  const used = existing.data?.spaces ?? [];
  const askDelete = () => setConfirm({
    title: 'Delete this group?', label: 'Delete', danger: true,
    body: used.length ? `It is taken off ${used.length === 1 ? 'one space' : `${used.length} spaces`}: ${used.join(', ')}. Their members lose that access.`
      : 'No space uses it. This cannot be undone.',
    run: async () => {
      await api(`${PATH}/${encodeURIComponent(name ?? '')}`, 'DELETE');
      void loadChoices(true);
      go('groups');
    },
  });
  const LABEL: Record<Kind, string> = { users: 'Users', agents: 'Agents', groups: 'Groups' };
  const AVATAR = { users: 'person', agents: 'agent', groups: 'group' } as const;
  const shown = (k: Kind, v: string) => (k === 'users' ? userLabel.get(v) ?? v : v);
  return (
    <Page title={name ?? 'New group'} crumbs={[{ label: 'Groups', to: ['groups'] }, { label: name ?? 'New group' }]}
      description="Members get what the group is given."
      actions={admin && (name ? (
        <>
          <Button variant="default" className="btn-danger" leftSection={<Trash size={14} />} onClick={askDelete}>Delete group</Button>
          <DirtyActions dirty={dirty || busy} saving={busy} onSave={() => void save()} onDiscard={() => setForm(formOf(existing.data))} />
        </>
      ) : (
        <>
          <Button variant="default" disabled={busy} onClick={() => go('groups')}>Cancel</Button>
          <Button loading={busy} onClick={save}>Create group</Button>
        </>
      ))}>
      <Section title="General" description="A short name and its purpose.">
        <Rows>
          <Row label="Name" description={name ? 'Cannot change.' : 'Letters, digits, dashes or underscores.'} htmlFor="group-name" required>
            <TextInput id="group-name" required value={form.name} disabled={!!name || !admin} placeholder="engineering" maxLength={40}
              error={tried && badName && 'Use 2 to 40 letters, digits, dashes or underscores'}
              onChange={(e) => setForm({ ...form, name: e.currentTarget.value.trim() })} />
          </Row>
          <Row label="Description" description="What the group is for." htmlFor="group-description">
            <Textarea id="group-description" minRows={2} maxLength={200} disabled={!admin} value={form.description}
              onChange={(e) => setForm({ ...form, description: e.currentTarget.value })} />
          </Row>
        </Rows>
      </Section>
      <Section title="Members" description="Users, agents and groups in this organization.">
        <Tabs value={kind} onChange={(v) => { setKind((v ?? 'users') as Kind); setPick(null); }}>
          <Tabs.List>
            {(Object.keys(LABEL) as Kind[]).map((k) => <Tabs.Tab key={k} value={k}>{LABEL[k]} <Text span c="dimmed" size="xs" ml={6}>{form[k].length}</Text></Tabs.Tab>)}
          </Tabs.List>
          <Stack gap="md" mt="md">
            {admin && (
              <Group align="flex-start" gap="xs" wrap="nowrap">
                <Select aria-label={`Add ${LABEL[kind].toLowerCase()}`} placeholder={free.length ? `Choose ${LABEL[kind].toLowerCase()} to add` : 'Nothing left to add'}
                  data={free} value={pick} onChange={setPick} disabled={!free.length} style={{ flex: 1, minWidth: 0, maxWidth: 480 }} />
                <Button variant="default" disabled={!pick} onClick={add}>Add</Button>
              </Group>
            )}
            {form[kind].length === 0 ? <Text size="sm" c="dimmed">No {LABEL[kind].toLowerCase()} yet.</Text> : (
              <ul className="side-list">
                {form[kind].map((v) => (
                  <li key={v}>
                    <NameAvatar name={shown(kind, v)} kind={AVATAR[kind]} size={24} />
                    <Text size="sm" style={{ flex: 1, minWidth: 0 }} truncate>{shown(kind, v)}</Text>
                    {admin && (
                      <Tooltip label="Remove">
                        <ActionIcon size="xs" className="row-action-danger" aria-label={`Remove ${shown(kind, v)}`} onClick={() => remove(kind, v)}><Trash size={16} /></ActionIcon>
                      </Tooltip>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Stack>
        </Tabs>
      </Section>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
