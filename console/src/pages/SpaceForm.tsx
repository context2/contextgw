// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import {
  ActionIcon, Alert, Button, Card, Checkbox, Group, MultiSelect, NumberInput, Select, SimpleGrid, Skeleton, Stack, TagsInput, Text, TextInput,
  Textarea, Tooltip, UnstyledButton,
} from '@mantine/core';
import { FileText, Plus, Search, Trash, X } from '../icons';
import { type ReactNode, useEffect, useState } from 'react';
import { api, type ConnectorField, type ConnectorType, type SourceConfig, type SpaceConfig, type SpaceDetail, useApi, session } from '../api';
import { Page, Section, matches, notify, useGo } from '../ui';
import { PluginIcon } from '../ui/PluginIcon';
import { Loading } from '../ui/Loading';
import { type Choices, NO_CHOICES, shownGrants, storedGrants, useChoices } from '../ui/principals';

const SOURCES: { type: SourceConfig['type']; label: string; description: string }[] = [
  { type: 'upload', label: 'Uploads', description: 'Files uploaded in the console.' },
  { type: 'files', label: 'Folder', description: 'Text files on this server.' },
  { type: 'github', label: 'GitHub', description: 'Files from a GitHub repository.' },
  { type: 'confluence', label: 'Confluence', description: 'Pages from a Confluence space.' },
  { type: 'gitlab', label: 'GitLab', description: 'Files from a GitLab project.' },
  { type: 'jira', label: 'Jira', description: 'Issues of a Jira Cloud project.' },
  { type: 'notion', label: 'Notion', description: 'Pages shared with an integration.' },
  { type: 'slack', label: 'Slack', description: 'Messages of public channels.' },
  { type: 'sitemap', label: 'Website', description: 'Pages listed in a sitemap.' },
  { type: 'json', label: 'JSON API', description: 'Records from any JSON API, mapped to documents.' },
];
export const CHUNKERS = [
  { value: 'headings', label: 'By heading', hint: 'Docs, wikis, runbooks', size: 1600, overlap: 200 },
  { value: 'whole', label: 'Whole document', hint: 'Tickets, threads', size: 8000, overlap: 400 },
  { value: 'code', label: 'By definition', hint: 'Source code', size: 2400, overlap: 0 },
];
const sizeOf = (value: number | string) => (typeof value === 'number' && !Number.isNaN(value) ? Math.round(value) : null);
const EMPTY: SpaceConfig = { space_id: '', name: '', description: '', read: [], write: [], chunker: 'headings', sources: [] };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const ENV = /^env:[A-Za-z_]\w*$/;  // operator-only

// The other built-in connectors come from the gateway, which also says what each takes
const catalog: { list: ConnectorType[] } = { list: [] };
const CATEGORY: Record<string, string> = {
  github: 'Code', gitlab: 'Code', confluence: 'Docs and wikis', notion: 'Docs and wikis', jira: 'Tickets and tasks',
  slack: 'Chat, forums and mail', sitemap: 'Web and APIs', json: 'Web and APIs',
};
const CATEGORY_ORDER = ['Docs and wikis', 'Tickets and tasks', 'Chat, forums and mail', 'Meetings and sales', 'Code', 'Files and storage', 'Web and APIs'];

let loading: Promise<void> | null = null;

function loadConnectorTypes(): Promise<void> {
  loading ??= api<{ types: ConnectorType[] }>('/admin/console/connector-types')
    .then((found) => { catalog.list = found.types; })
    .catch(() => { loading = null; });
  return loading;
}

export function useConnectorTypes(): ConnectorType[] {
  const [types, setTypes] = useState(catalog.list);
  useEffect(() => { void loadConnectorTypes().then(() => setTypes(catalog.list)); }, []);
  return types;
}

export const sourceInfo = (type: string) => SOURCES.find((s) => s.type === type)
  ?? fromCatalog(type) ?? SOURCES[0];

function fromCatalog(type: string) {
  const found = catalog.list.find((c) => c.type === type);
  return found && { type: found.type, label: found.label, description: found.description };
}
export function sourceSummary(s: SourceConfig): string {
  const form = catalog.list.find((c) => c.type === s.type);
  if (form) {
    const given = s as unknown as Record<string, unknown>;
    const shown = form.fields.find((f) => f.kind === 'text' && given[f.key]);
    return shown ? String(given[shown.key]) : form.label;
  }
  if (s.type === 'upload') return 'Files uploaded in the console';
  if (s.type === 'files') return s.path;
  if (s.type === 'github') return `${s.repo}${s.path ? `/${s.path}` : ''} @ ${s.ref ?? 'main'}`;
  if (s.type === 'confluence') return `${s.space_key} on ${s.base_url}`;
  if (s.type === 'gitlab') return `${s.project}${s.path ? `/${s.path}` : ''} @ ${s.ref ?? 'main'}`;
  if (s.type === 'jira') return `${s.project} on ${s.base_url}`;
  if (s.type === 'notion') return 'Pages shared with the integration';
  if (s.type === 'slack') return s.channels.join(', ');
  if (s.type === 'sitemap') return s.url;
  return `${s.name} (${s.url})`;
}

export function spaceConfig(space: SpaceDetail): SpaceConfig {
  return {
    space_id: space.space_id, name: space.name, description: space.description, read: space.read, write: space.write,
    chunker: space.chunker as SpaceConfig['chunker'], chunk_size: space.chunk_size, chunk_overlap: space.chunk_overlap,
    sources: space.editable_sources,
    inherited: space.inherited_sources.filter((s) => s.kept).map((s) => s.index),
    guardrails: space.guardrails ?? [],
    guardrails_off: space.guardrails_off ?? [],
  };
}

function SourceLine({ type, target, note, dim, action }: { type: string; target: string; note?: string; dim?: boolean; action: ReactNode }) {
  const info = sourceInfo(type);
  return (
    <Group px="md" py={10} gap="md" wrap="nowrap" className="row-divided" style={{ opacity: dim ? 0.55 : 1 }}>
      <PluginIcon name={type} kind="connector" size={36} />
      <div style={{ flex: 1, minWidth: 0 }}>
        <Group gap={8}><Text size="sm" fw={500}>{info.label}</Text>{note && <Text size="xs" c="dimmed">{note}</Text>}</Group>
        <Text size="xs" c="dimmed" className="mono" truncate>{target}</Text>
      </div>
      {action}
    </Group>
  );
}

export default function SpaceForm({ id, name, source }: { id?: string; name?: string; source?: string }) {
  const existing = useApi<SpaceDetail>(id ? `/admin/console/spaces/${encodeURIComponent(id)}` : null);
  const go = useGo();
  const [form, setForm] = useState<SpaceConfig>(() => ({ ...(name ? { ...EMPTY, name, space_id: slug(name) } : EMPTY), sources: source === 'upload' ? [{ type: 'upload' }] : [] }));
  const [touchedId, setTouchedId] = useState(false);
  const [adding, setAdding] = useState(!!source && source !== 'upload');  // a template opens its connector straight away
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [tried, setTried] = useState(false);
  const space = id ? existing.data : undefined;
  const inherited = space?.inherited_sources ?? [];
  const connectors = form.sources.map((s, i) => ({ s, i })).filter(({ s }) => s.type !== 'upload');

  useEffect(() => {
    if (space) setForm(spaceConfig(space));
  }, [space]);

  const set = <K extends keyof SpaceConfig>(key: K, value: SpaceConfig[K]) => setForm((f) => ({ ...f, [key]: value }));
  const chunking = CHUNKERS.find((c) => c.value === form.chunker) ?? CHUNKERS[0];
  const size = form.chunk_size ?? chunking.size;
  const problems: { chunk_size?: string; chunk_overlap?: string } = {};
  if (form.chunk_size != null && (form.chunk_size < 200 || form.chunk_size > 20000)) problems.chunk_size = '200 to 20,000';
  if (form.chunk_overlap != null && (form.chunk_overlap < 0 || form.chunk_overlap > Math.min(5000, size / 2))) {
    problems.chunk_overlap = `0 to ${Math.min(5000, Math.floor(size / 2)).toLocaleString()}`;
  }
  const valid = !!(form.name.trim() && form.space_id && form.read.length > 0) && !problems.chunk_size && !problems.chunk_overlap;

  const save = async () => {
    setTried(true);
    if (!valid) return;
    setError('');
    setSaving(true);
    try {
      if (id) await api(`/admin/console/spaces/${encodeURIComponent(id)}`, 'PUT', form);
      else await api('/admin/console/spaces', 'POST', form);
      go('spaces', form.space_id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const crumbs = id ? [{ label: 'Spaces', to: ['spaces'] as [string] }, { label: space?.name ?? (existing.error ? id : ''), to: ['spaces', id] as [string, string] }, { label: 'Edit' }]
    : [{ label: 'Spaces', to: ['spaces'] as [string] }, { label: 'New' }];
  if (id && existing.loading && !space) {
    return <Page title="Edit space" crumbs={crumbs}><Loading /></Page>;
  }

  return (
    <Page title={id ? `Edit ${space?.name ?? id}` : 'New space'} crumbs={crumbs}
      description={id ? undefined : 'Documents your agents can search.'}>
      <Stack gap={24}>
          {error && <Alert color="red" variant="light" withCloseButton onClose={() => setError('')}>{error}</Alert>}

          <div className="split-form">
          <Section split title="Details">
            <Stack gap="md">
              <SimpleGrid cols={{ base: 1, sm: 2 }}>
                <TextInput label="Name" required placeholder="People handbook" value={form.name}
                  error={tried && !form.name.trim() && 'Enter a name'}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setForm((f) => ({ ...f, name: value, space_id: id || touchedId ? f.space_id : slug(value) }));
                  }} />
                <TextInput label="ID" required placeholder="handbook" value={form.space_id} disabled={!!id}
                  description={id ? 'Cannot change' : undefined} error={tried && !form.space_id && 'Enter an ID'}
                  styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)' } }}
                  onChange={(e) => { setTouchedId(true); set('space_id', slug(e.currentTarget.value)); }} />
              </SimpleGrid>
              <Textarea label="Description" autosize minRows={2} placeholder="Leave, benefits and travel policies"
                value={form.description} onChange={(e) => set('description', e.currentTarget.value)} />
            </Stack>
          </Section>

          <Section split title="Access" description="Documents can narrow reading further.">
            <Stack gap="md">
              <Grants label="Read" required error={tried && form.read.length === 0} value={form.read}
                onChange={(v) => set('read', v)} placeholder="group:engineering" />
              <Grants label="Write" value={form.write} onChange={(v) => set('write', v)} placeholder="group:ops" />
            </Stack>
          </Section>

          <Section split title="Indexing" description="How documents are split into passages for search.">
            <SimpleGrid cols={{ base: 1, sm: 3 }}>
              <Select label="Chunking" value={form.chunker} onChange={(v) => v && set('chunker', v as SpaceConfig['chunker'])}
                data={CHUNKERS.map((c) => ({ value: c.value, label: c.label }))} description={chunking.hint} />
              <NumberInput label="Chunk size" placeholder={chunking.size.toLocaleString()} step={100} min={0} thousandSeparator
                description="Characters" error={problems.chunk_size} value={form.chunk_size ?? ''}
                onChange={(v) => set('chunk_size', sizeOf(v))} />
              <NumberInput label="Overlap" placeholder={chunking.overlap.toLocaleString()} step={50} min={0} thousandSeparator
                description="Characters" error={problems.chunk_overlap} value={form.chunk_overlap ?? ''}
                onChange={(v) => set('chunk_overlap', sizeOf(v))} />
            </SimpleGrid>
          </Section>

          {(
            <Section split title="Connectors" description="Where this space gets its documents."
              actions={<Button variant="default" leftSection={<Plus size={13} />} onClick={() => setAdding(true)} disabled={adding}>Add</Button>}>
              <Stack gap="md">
                {(inherited.length > 0 || connectors.length > 0) && (
                  <div className="table-wrap">
                    {inherited.map((s) => {
                      const keep = (form.inherited ?? []).includes(s.index);
                      return (
                        <SourceLine key={`i${s.index}`} type={s.type} target={s.target ?? '—'} note={session.saas() ? 'Gateway' : 'values.yaml'} dim={!keep}
                          action={keep ? (
                            <Tooltip label="Disconnect">
                              <ActionIcon aria-label={`Disconnect ${sourceInfo(s.type).label}`}
                                onClick={() => set('inherited', (form.inherited ?? []).filter((i) => i !== s.index))}>
                                <Trash size={14} />
                              </ActionIcon>
                            </Tooltip>
                          ) : (
                            <Button variant="default" onClick={() => set('inherited', [...(form.inherited ?? []), s.index])}>
                              Reconnect
                            </Button>
                          )} />
                      );
                    })}
                    {connectors.map(({ s, i }) => (
                      <SourceLine key={`c${i}`} type={s.type} target={sourceSummary(s)}
                        action={(
                          <Tooltip label="Remove">
                            <ActionIcon aria-label={`Remove ${sourceInfo(s.type).label}`}
                              onClick={() => set('sources', form.sources.filter((_, j) => j !== i))}>
                              <Trash size={14} />
                            </ActionIcon>
                          </Tooltip>
                        )} />
                    ))}
                  </div>
                )}
                {!adding && inherited.length === 0 && connectors.length === 0 && (
                  <Text size="sm" c="dimmed">None yet. Uploads still work.</Text>
                )}
                <AddSource open={adding} initial={source} onClose={() => setAdding(false)}
                  onAdd={(s) => { set('sources', [...form.sources, s]); setAdding(false); }} />
              </Stack>
            </Section>
          )}
          </div>

          <Group gap={8}>
            <Button loading={saving} onClick={save}>{id ? 'Save changes' : 'Create space'}</Button>
            <Button variant="default" disabled={saving} onClick={() => go('spaces', id)}>Cancel</Button>
          </Group>
      </Stack>
    </Page>
  );
}

const KINDS: [string, string][] = [['group:', 'Groups'], ['role:', 'Roles'], ['agent:', 'Agents'], ['user:', 'Users']];
const kindOf = (grant: string) => (grant === '*' ? 'Everyone' : KINDS.find(([p]) => grant.startsWith(p))?.[1] ?? 'Other');
const SEEN: Record<string, string> = { space: 'Used by a space', admin: 'Admin grant', activity: 'Seen calling the gateway' };
const normalize = (v: string) => {
  const t = v.trim();
  return !t || t === '*' || /^(group|role|agent|user):/.test(t) ? t : `group:${t}`;
};

type GrantProps = {
  label: string; value: string[]; onChange: (v: string[]) => void; placeholder: string; required?: boolean; error?: boolean;
};

export function Grants(props: GrantProps) {
  const choices = useChoices();
  if (session.saas() && choices === undefined) return <Skeleton height={60} />;
  if (choices?.tenant || session.saas()) return <OrgGrants {...props} choices={choices ?? NO_CHOICES} />;
  return <AnyGrants {...props} people={new Set(choices?.people ?? [])} />;
}

// A customer picks everyone or its own groups, people and agents: nothing typed
function OrgGrants(props: GrantProps & { choices: Choices }) {
  const { choices } = props;
  const people = new Set(choices.people);
  const value = shownGrants(props.value, people);
  const known = [
    { group: 'Everyone', items: [{ value: '*', label: 'Everyone (*)' }] },
    { group: 'Groups', items: choices.groups.map((g) => ({ value: `group:${g}`, label: g })) },
    { group: 'Users', items: choices.users.map((u) => ({ value: `user:${u.subject}`, label: u.email || u.subject })) },
    { group: 'Agents', items: choices.agents.map((a) => ({ value: `agent:${a}`, label: a })) },
  ];
  const listed = new Set(known.flatMap((g) => g.items.map((i) => i.value)));
  const older = value.filter((v) => !listed.has(v)).map((v) => ({ value: v, label: v }));
  const data = [...known, ...(older.length ? [{ group: 'Earlier', items: older }] : [])].filter((g) => g.items.length);
  return (
    <MultiSelect label={props.label} required={props.required} value={value} data={data} searchable clearable
      placeholder={value.length ? undefined : 'Pick everyone, groups, users or agents'}
      description="Everyone, or your groups, users and agents."
      nothingFoundMessage="Nothing matches. Create a group first."
      error={props.error && 'Add at least one'}
      onChange={(v) => props.onChange(storedGrants(v, people))} />
  );
}

function AnyGrants(props: GrantProps & { people: Set<string> }) {
  const known = useApi<{ grants: { grant: string; from: string }[] }>('/admin/console/grants');
  const seen = new Map((known.data?.grants ?? []).map((g) => [g.grant, g.from]));
  const order = ['Everyone', ...KINDS.map(([, k]) => k), 'Other'];
  const options = [...new Set(['*', ...seen.keys()])];
  const data = order.map((kind) => ({ group: kind, items: options.filter((o) => kindOf(o) === kind).sort() }))
    .filter((g) => g.items.length);
  return (
    <TagsInput label={props.label} required={props.required} value={shownGrants(props.value, props.people)} data={data} clearable
      placeholder={props.value.length ? undefined : props.placeholder}
      description="Groups, people or agents. * is everyone."
      error={props.error && 'Add at least one grant'}
      onChange={(value) => props.onChange(storedGrants([...new Set(value.map(normalize).filter(Boolean))], props.people))}
      renderOption={({ option }) => (
        <div>
          <Text size="sm">{option.value === '*' ? 'Everyone (*)' : option.value}</Text>
          {seen.has(option.value) && <Text size="xs" c="dimmed">{SEEN[seen.get(option.value)!]}</Text>}
        </div>
      )} />
  );
}

type Draft = Record<string, string>;
const FIELDS: Record<SourceConfig['type'], { key: string; label: string; placeholder: string; optional?: boolean; secret?: boolean }[]> = {
  upload: [],
  files: [{ key: 'path', label: 'Folder', placeholder: 'knowledge/handbook' }],
  github: [
    { key: 'repo', label: 'Repository', placeholder: 'acme/platform-docs' },
    { key: 'path', label: 'Folder', placeholder: 'docs', optional: true },
    { key: 'ref', label: 'Branch or tag', placeholder: 'main', optional: true },
    { key: 'token', label: 'Token', placeholder: 'env:GITHUB_TOKEN', optional: true, secret: true },  // operator-only
  ],
  confluence: [
    { key: 'base_url', label: 'Confluence URL', placeholder: 'https://acme.atlassian.net/wiki' },
    { key: 'space_key', label: 'Space key', placeholder: 'ENG' },
    { key: 'user', label: 'User', placeholder: 'docs-bot@acme.com', optional: true },
    { key: 'token', label: 'API token', placeholder: 'env:CONFLUENCE_TOKEN', optional: true, secret: true },  // operator-only
  ],
  gitlab: [
    { key: 'project', label: 'Project', placeholder: 'acme/platform-docs' },
    { key: 'path', label: 'Folder', placeholder: 'docs', optional: true },
    { key: 'ref', label: 'Branch or tag', placeholder: 'main', optional: true },
    { key: 'base_url', label: 'GitLab URL', placeholder: 'https://gitlab.com', optional: true },
    { key: 'token', label: 'Token', placeholder: 'env:GITLAB_TOKEN', optional: true, secret: true },  // operator-only
  ],
  jira: [
    { key: 'base_url', label: 'Jira URL', placeholder: 'https://acme.atlassian.net' },
    { key: 'project', label: 'Project key', placeholder: 'OPS' },
    { key: 'user', label: 'User', placeholder: 'docs-bot@acme.com' },
    { key: 'token', label: 'API token', placeholder: 'env:JIRA_TOKEN', secret: true },  // operator-only
  ],
  notion: [{ key: 'token', label: 'Integration token', placeholder: 'env:NOTION_TOKEN', secret: true }],  // operator-only
  slack: [
    { key: 'channels', label: 'Channel IDs, comma separated', placeholder: 'C0123ABCD, C0456EFGH' },
    { key: 'token', label: 'Bot token', placeholder: 'env:SLACK_TOKEN', secret: true },  // operator-only
  ],
  sitemap: [
    { key: 'url', label: 'Sitemap URL', placeholder: 'https://docs.acme.com/sitemap.xml' },
    { key: 'include', label: 'Only URLs containing', placeholder: '/docs/', optional: true },
  ],
  json: [
    { key: 'name', label: 'Name', placeholder: 'tickets' },
    { key: 'url', label: 'URL', placeholder: 'https://api.acme.com/tickets' },
    { key: 'items', label: 'Records (JSONPath)', placeholder: '$.data[*]', optional: true },
    { key: 'authorization', label: 'Authorization header', placeholder: 'env:TICKETS_TOKEN', optional: true, secret: true },  // operator-only
  ],
};

function toSource(type: SourceConfig['type'], d: Draft): SourceConfig {
  const keep = (v?: string) => (v?.trim() ? v.trim() : undefined);
  if (type === 'upload') return { type };
  if (type === 'files') return { type, path: d.path ?? '' };
  if (type === 'github') return { type, repo: d.repo ?? '', path: keep(d.path) ?? '', ref: keep(d.ref) ?? 'main', token: keep(d.token) ?? null };
  if (type === 'confluence') return { type, base_url: d.base_url ?? '', space_key: d.space_key ?? '', user: keep(d.user) ?? null, token: keep(d.token) ?? null };
  if (type === 'gitlab') return { type, project: d.project ?? '', path: keep(d.path) ?? '', ref: keep(d.ref) ?? 'main',
    base_url: keep(d.base_url) ?? 'https://gitlab.com', token: keep(d.token) ?? null };
  if (type === 'jira') return { type, base_url: d.base_url ?? '', project: d.project ?? '', user: d.user ?? '', token: d.token?.trim() ?? '' };
  if (type === 'notion') return { type, token: d.token?.trim() ?? '' };
  if (type === 'slack') return { type, token: d.token?.trim() ?? '', channels: (d.channels ?? '').split(',').map((c) => c.trim()).filter(Boolean) };
  if (type === 'sitemap') return { type, url: d.url ?? '', include: keep(d.include) ?? '' };
  return { type, name: d.name ?? '', url: d.url ?? '', items: keep(d.items) ?? '$[*]',
    headers: keep(d.authorization) ? { Authorization: d.authorization.trim() } : {} };
}


// What the form asks for: written here for the connectors the console always had, and from the gateway for the rest
function fieldsOf(type: SourceConfig['type'] | string, types: ConnectorType[]): ConnectorField[] {
  const known = FIELDS[type as SourceConfig['type']];
  if (known) return known.map((f) => ({ key: f.key, label: f.label, placeholder: f.placeholder, optional: !!f.optional, kind: f.secret ? 'secret' : f.key === 'channels' ? 'list' : 'text' }));
  return types.find((c) => c.type === type)?.fields ?? [];
}

function catalogSource(type: string, fields: ConnectorField[], d: Draft): SourceConfig {
  const out: Record<string, unknown> = { type };
  for (const f of fields) {
    const v = d[f.key]?.trim();
    if (!v) continue;
    if (f.kind === 'list') out[f.key] = v.split(',').map((x) => x.trim()).filter(Boolean);
    else if (f.kind === 'number') out[f.key] = Number(v);
    else if (f.kind === 'flag') out[f.key] = v === 'true';
    else out[f.key] = v;
  }
  return out as unknown as SourceConfig;
}

export function AddSource(props: { open: boolean; initial?: string; onClose: () => void; onAdd: (s: SourceConfig) => void }) {
  const types = useConnectorTypes();
  const [type, setType] = useState<string | null>(props.initial ?? null);
  const [draft, setDraft] = useState<Draft>({});
  const [test, setTest] = useState<{ ok: boolean; error?: string; documents: { document_id: string; title: string }[] } | null>(null);
  const [testing, setTesting] = useState(false);
  const close = () => { setType(null); setDraft({}); setTest(null); props.onClose(); };
  const fields = type ? fieldsOf(type, types) : [];
  const isSecret = (f: ConnectorField) => f.kind === 'secret';
  const secretOk = fields.filter(isSecret).every((f) => !draft[f.key]?.trim() || ENV.test(draft[f.key].trim()));
  const numberOk = fields.filter((f) => f.kind === 'number').every((f) => !draft[f.key]?.trim() || !Number.isNaN(Number(draft[f.key])));
  const complete = fields.filter((f) => !f.optional).every((f) => draft[f.key]?.trim()) && secretOk && numberOk;
  const source = () => (type && FIELDS[type as SourceConfig['type']] ? toSource(type as SourceConfig['type'], draft) : catalogSource(type ?? '', fields, draft));
  const [search, setSearch] = useState('');
  const choices = [
    ...SOURCES.filter((x) => x.type !== 'upload' && x.type !== 'files').map((x) => ({ type: x.type as string, label: x.label, description: x.description, category: CATEGORY[x.type] ?? 'Web and APIs' })),
    ...types.map((c) => ({ type: c.type, label: c.label, description: c.description, category: c.category })),
  ].filter((c) => matches(search, c.type, c.label, c.description, c.category)).sort((a, b) => a.label.localeCompare(b.label));
  const groups = CATEGORY_ORDER.map((name) => ({ name, items: choices.filter((c) => c.category === name) })).filter((g) => g.items.length > 0);

  const runTest = async () => {
    if (!type) return;
    setTesting(true);
    setTest(null);
    const result = await notify(api<NonNullable<typeof test>>('/admin/console/sources/test', 'POST', { source: source() }),
      'Connection tested');
    setTest(result ?? null);
    setTesting(false);
  };

  if (!props.open) return null;
  return (
    <Card aria-label="Add connector" padding="lg">
      <Group justify="space-between" mb="md" wrap="nowrap">
        <div>
          <Text size="sm" fw={600}>{type ? sourceInfo(type).label : 'Add connector'}</Text>
          <Text size="xs" c="dimmed">{type ? sourceInfo(type).description : 'Choose where documents come from.'}</Text>
        </div>
        <ActionIcon aria-label="Close" onClick={close}><X size={16} /></ActionIcon>
      </Group>
      {!type ? (
        <Stack gap="lg">
          <TextInput leftSection={<Search size={14} />} placeholder="Search connectors" aria-label="Search connectors" value={search}
            onChange={(e) => setSearch(e.currentTarget.value)} />
          {groups.length === 0 && <Text size="sm" c="dimmed" ta="center" py="md">No connector matches.</Text>}
          {groups.map((g) => (
            <div key={g.name}>
              <Text size="xs" c="dimmed" fw={600} mb={8} className="group-label">{g.name}</Text>
              <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
                {g.items.map((s) => (
                  <UnstyledButton key={s.type} className="choice" onClick={() => setType(s.type)}>
                    <PluginIcon name={s.type} kind="connector" size={40} />
                    <Text size="sm" fw={500} mt={8}>{s.label}</Text>
                    <Text size="xs" c="dimmed">{s.description}</Text>
                  </UnstyledButton>
                ))}
              </SimpleGrid>
            </div>
          ))}
        </Stack>
      ) : (
        <Stack gap="md">
          {fields.map((f) => {
            if (f.kind === 'flag') {
              return <Checkbox key={f.key} label={f.label} checked={draft[f.key] === 'true'}
                onChange={(e) => setDraft({ ...draft, [f.key]: e.currentTarget.checked ? 'true' : '' })} />;
            }
            const bad = isSecret(f) && !!draft[f.key]?.trim() && !ENV.test(draft[f.key].trim());
            const badNumber = f.kind === 'number' && !!draft[f.key]?.trim() && Number.isNaN(Number(draft[f.key]));
            return (
              <TextInput key={f.key} label={f.label} required={!f.optional} placeholder={isSecret(f) && session.saas() ? '' : f.placeholder}
                value={draft[f.key] ?? ''} disabled={isSecret(f) && session.saas()}
                description={isSecret(f) ? (session.saas() ? 'Saved tokens are not available yet.' : 'An environment variable, as env:NAME. Secrets are never stored.') : undefined}
                error={(bad && 'Use env:NAME') || (badNumber && 'A number')} onChange={(e) => setDraft({ ...draft, [f.key]: e.currentTarget.value })} />
            );
          })}
          {testing && <Skeleton height={40} />}
          {test && (test.ok ? (
            <Alert color="blue" variant="light" title={test.documents.length ? `Connected. The first ${test.documents.length} documents:` : 'Connected, with no documents yet'}>
              {test.documents.map((d) => (
                <Group key={d.document_id} gap={6} mt={4} wrap="nowrap">
                  <FileText size={13} /><Text size="xs" truncate>{d.title}</Text>
                </Group>
              ))}
            </Alert>
          ) : (
            <Alert color="red" variant="light" title="Could not connect">{test.error}</Alert>
          ))}
          <Group gap={8}>
            <Button disabled={!complete} onClick={() => { props.onAdd(source()); close(); }}>Add connector</Button>
            <Button variant="default" disabled={!complete} loading={testing} onClick={runTest}>Test connection</Button>
            <Button variant="subtle" color="gray" onClick={() => { setType(null); setTest(null); }}>Back</Button>
          </Group>
        </Stack>
      )}
    </Card>
  );
}
