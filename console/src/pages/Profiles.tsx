// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Button, DirtyActions, Group, Select, Stack, Tabs, Text, Textarea, TextInput, Tooltip } from '../ui/kit';
import { useEffect, useState } from 'react';
import { api, session, useApi } from '../api';
import { Trash } from '../icons';
import { type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, ListShell, Page, Section, TabCount, notify, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { Row, Rows, useUnsavedWarning } from '../ui/FormRows';
import { useChoices } from '../ui/principals';

interface Profile {
  name: string; description: string; instructions: string; skills: string[]; spaces: string[]; agents: string[];
  version: number; updated_at: number | null; updated_by: string | null;
}
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PATH = '/admin/console/profiles';
const EMPTY = { name: '', description: '', instructions: '', skills: [] as string[], spaces: [] as string[], agents: [] as string[] };
type Kind = 'skills' | 'agents' | 'spaces';
const LABEL: Record<Kind, string> = { skills: 'Skills', agents: 'Agents', spaces: 'Spaces' };
const formOf = (p?: Profile) => (p ? { name: p.name, description: p.description ?? '', instructions: p.instructions ?? '', skills: p.skills, spaces: p.spaces, agents: p.agents } : EMPTY);

// The AGENTS.md an agent reads: the instructions, then the skills it may load
const preview = (f: typeof EMPTY) => `${f.instructions.trim()}${f.skills.length ? `\n\n## Skills\n\n${f.skills.map((s) => `- ${s}`).join('\n')}` : ''}\n`;

export default function ProfilesPage({ id }: { id?: string }) {
  return id ? <ProfileEdit name={id === 'new' ? null : id} /> : <ProfileList />;
}

function ProfileList() {
  const view = useApi<{ profiles: Profile[] }>(PATH);
  const go = useGo();
  const admin = !!session.claims().admin;
  const profiles = view.data?.profiles ?? [];
  const list = useListing(profiles, {
    search: (p) => [p.name, p.description],
    sorts: { name: (p) => p.name.toLowerCase(), agents: (p) => p.agents.length, skills: (p) => p.skills.length },
    sort: ['name', 'asc'],
  });
  const create = admin ? <Button onClick={() => go('profiles', 'new')}>Create profile</Button> : undefined;
  const columns: Column<Profile>[] = [
    { key: 'name', title: 'Profile', sortable: true, render: (p) => (
      <div><Text size="sm" fw={600}>{p.name}</Text>{p.description && <Text size="xs" c="dimmed">{p.description}</Text>}</div>) },
    { key: 'agents', title: 'Agents', sortable: true, render: (p) => <span className="tabular">{p.agents.length}</span> },
    { key: 'skills', title: 'Skills', sortable: true, render: (p) => <span className="tabular">{p.skills.length ? p.skills.length : 'All'}</span> },
  ];
  return (
    <Page title="Profiles" description="The instructions and skills each kind of agent starts with." actions={profiles.length > 0 && create}>
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      <ListShell state={{ loading: !view.data && !view.error, count: profiles.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search profiles"
        empty={{ art: 'agents', title: 'No profiles yet', description: 'A profile gives an agent its instructions and the skills it may use. Agents without one get the profile named default.', action: create }}>
        <DataTable label="Profiles" columns={columns} rows={profiles} listing={list} rowKey={(p) => p.name} onRowClick={(p) => go('profiles', p.name)} />
      </ListShell>
    </Page>
  );
}

function ProfileEdit({ name }: { name: string | null }) {
  const go = useGo();
  const choices = useChoices(true);
  const admin = !!session.claims().admin;
  const existing = useApi<Profile>(name ? `${PATH}/${encodeURIComponent(name)}` : null);
  const skillList = useApi<{ skills: { name: string }[] }>('/admin/console/skills');
  const spaceList = useApi<{ spaces: { space_id: string; name: string }[] }>('/admin/console/spaces');
  const [form, setForm] = useState(EMPTY);
  const [kind, setKind] = useState<Kind>('agents');
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  useEffect(() => { if (existing.data) setForm(formOf(existing.data)); }, [existing.data]);
  const dirty = admin && !busy && JSON.stringify(form) !== JSON.stringify(formOf(existing.data));
  useUnsavedWarning(dirty);
  if (name && existing.error) return <Page title={name}><ErrorBlock error={existing.error} onRetry={existing.reload} /></Page>;
  if ((name && !existing.data) || choices === undefined) return <Page title={name ?? 'New profile'}><Loading /></Page>;
  const options: Record<Kind, { value: string; label: string }[]> = {
    skills: (skillList.data?.skills ?? []).map((s) => ({ value: s.name, label: s.name })),
    agents: (choices?.agents ?? []).map((a) => ({ value: a, label: a })),
    spaces: (spaceList.data?.spaces ?? []).map((s) => ({ value: s.space_id, label: s.name || s.space_id })),
  };
  const free = options[kind].filter((o) => !form[kind].includes(o.value));
  const add = () => { if (pick) { setForm({ ...form, [kind]: [...form[kind], pick] }); setPick(null); } };
  const remove = (k: Kind, v: string) => setForm({ ...form, [k]: form[k].filter((x) => x !== v) });
  const badName = !NAME.test(form.name) || form.name.length > 64;
  const save = async () => {
    setTried(true);
    if (badName) return;
    setBusy(true);
    const { name: key, ...rest } = form;
    const body = { ...rest, description: rest.description.trim() };
    const done = await notify(api(`${PATH}/${encodeURIComponent(key)}`, 'PUT', body), name ? 'Profile saved' : 'Profile created');
    setBusy(false);
    if (done) { setForm({ ...form, description: body.description }); go('profiles'); }
  };
  const askDelete = () => setConfirm({
    title: 'Delete this profile?', label: 'Delete', danger: true,
    body: existing.data?.agents.length ? `Its ${existing.data.agents.length} agents go back to the default profile.` : 'No agent uses it. This cannot be undone.',
    run: async () => { await api(`${PATH}/${encodeURIComponent(name ?? '')}`, 'DELETE'); go('profiles'); },
  });
  const label = (k: Kind, v: string) => options[k].find((o) => o.value === v)?.label ?? v;
  return (
    <Page title={name ?? 'New profile'} crumbs={[{ label: 'Profiles', to: ['profiles'] }, { label: name ?? 'New profile' }]}
      description="What an agent with this profile is told and may use."
      actions={admin && (name ? (
        <>
          <Button variant="default" className="btn-danger" leftSection={<Trash size={14} />} onClick={askDelete}>Delete profile</Button>
          <DirtyActions dirty={dirty || busy} saving={busy} onSave={() => void save()} onDiscard={() => setForm(formOf(existing.data))} />
        </>
      ) : (
        <>
          <Button variant="default" disabled={busy} onClick={() => go('profiles')}>Cancel</Button>
          <Button loading={busy} onClick={save}>Create profile</Button>
        </>
      ))}>
      <Section title="General" description="A short name and its purpose.">
        <Rows>
          <Row label="Name" description={name ? 'Cannot change.' : 'Lower case letters, digits and single dashes. Name one default for agents without a profile.'} htmlFor="profile-name" required>
            <TextInput id="profile-name" required value={form.name} disabled={!!name || !admin} placeholder="support-agent" maxLength={64}
              error={tried && badName && 'Use lower case letters, digits and single dashes'}
              onChange={(e) => setForm({ ...form, name: e.currentTarget.value.trim() })} />
          </Row>
          <Row label="Description" description="What the profile is for." htmlFor="profile-description">
            <Textarea id="profile-description" minRows={2} maxLength={300} disabled={!admin} value={form.description}
              onChange={(e) => setForm({ ...form, description: e.currentTarget.value })} />
          </Row>
        </Rows>
      </Section>
      <Section title="Instructions" description="The company AGENTS.md the agent reads when it connects.">
        <Tabs defaultValue="write">
          <Tabs.List><Tabs.Tab value="write">Write</Tabs.Tab><Tabs.Tab value="preview">Preview</Tabs.Tab></Tabs.List>
          <Stack gap="md" mt="md">
            <Tabs.Panel value="write">
              <Textarea aria-label="Instructions" style={{ width: '100%', minHeight: 260 }} minRows={10} maxLength={20000} disabled={!admin} value={form.instructions}
                placeholder={'# Support agent\n\nAnswer from the knowledge base. Ask before changing anything.'}
                onChange={(e) => setForm({ ...form, instructions: e.currentTarget.value })} />
            </Tabs.Panel>
            <Tabs.Panel value="preview"><pre className="profile-preview">{preview(form)}</pre></Tabs.Panel>
          </Stack>
        </Tabs>
      </Section>
      <Section title="Assignment" description="Who gets this profile and what it points them at. No skills chosen means every skill the agent may read.">
        <Tabs value={kind} onChange={(v) => { setKind((v ?? 'agents') as Kind); setPick(null); }}>
          <Tabs.List>
            {(Object.keys(LABEL) as Kind[]).map((k) => <Tabs.Tab key={k} value={k}>{LABEL[k]}<TabCount n={form[k].length} /></Tabs.Tab>)}
          </Tabs.List>
          <Stack gap="md" mt="md">
            {admin && (
              <Group align="flex-start" gap="xs" wrap="nowrap">
                <Select aria-label={`Add ${LABEL[kind].toLowerCase()}`} placeholder={free.length ? `Choose ${LABEL[kind].toLowerCase()} to add` : 'Nothing left to add'}
                  data={free} value={pick} onChange={setPick} disabled={!free.length} style={{ flex: 1, minWidth: 0, maxWidth: 480 }} />
                <Button variant="default" disabled={!pick} onClick={add}>Add</Button>
              </Group>
            )}
            {form[kind].length === 0 ? <Text size="sm" c="dimmed">{kind === 'skills' ? 'All skills the agent may read.' : `No ${LABEL[kind].toLowerCase()} yet.`}</Text> : (
              <ul className="side-list">
                {form[kind].map((v) => (
                  <li key={v}>
                    <Text size="sm" style={{ flex: 1, minWidth: 0 }} truncate>{label(kind, v)}</Text>
                    {admin && (
                      <Tooltip label="Remove">
                        <ActionIcon size="xs" className="row-action-danger" aria-label={`Remove ${label(kind, v)}`} onClick={() => remove(kind, v)}><Trash size={16} /></ActionIcon>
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
