// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  ActionIcon, Alert, Button, Card, Group, NumberInput, Select, SimpleGrid, Skeleton, Stack, TagsInput, Text, TextInput,
  Textarea, Tooltip, UnstyledButton,
} from '@mantine/core';
import { Braces, FileText, Folder, GitBranch, Globe, Plus, Trash, Upload, X } from '../icons';
import { type ReactNode, useEffect, useState } from 'react';
import { api, type SourceConfig, type SpaceConfig, type SpaceDetail, useApi } from '../api';
import { Page, Section, notify, useGo } from '../ui';

const SOURCES: { type: SourceConfig['type']; label: string; icon: ReactNode; description: string }[] = [
  { type: 'upload', label: 'Uploads', icon: <Upload size={16} />, description: 'Files uploaded in the console.' },
  { type: 'files', label: 'Folder', icon: <Folder size={16} />, description: 'Markdown, text, HTML and CSV files on this server.' },
  { type: 'github', label: 'GitHub', icon: <GitBranch size={16} />, description: 'Files from a repository at a branch or tag.' },
  { type: 'confluence', label: 'Confluence', icon: <Globe size={16} />, description: 'Pages from a Confluence space, with their read restrictions.' },
  { type: 'gitlab', label: 'GitLab', icon: <GitBranch size={16} />, description: 'Files from a project at a branch or tag.' },
  { type: 'jira', label: 'Jira', icon: <Globe size={16} />, description: 'Issues of a Jira Cloud project.' },
  { type: 'notion', label: 'Notion', icon: <Globe size={16} />, description: 'Pages shared with an integration.' },
  { type: 'slack', label: 'Slack', icon: <Globe size={16} />, description: 'Messages of public channels.' },
  { type: 'sitemap', label: 'Website', icon: <Globe size={16} />, description: 'Pages listed in a sitemap.' },
  { type: 'json', label: 'JSON API', icon: <Braces size={16} />, description: 'Records from any JSON API, mapped to documents.' },
];
export const CHUNKERS = [
  { value: 'headings', label: 'By heading', hint: 'Docs, wikis, runbooks', size: 1600, overlap: 200 },
  { value: 'whole', label: 'Whole document', hint: 'Tickets, threads', size: 8000, overlap: 400 },
  { value: 'code', label: 'By definition', hint: 'Source code', size: 2400, overlap: 0 },
];
const sizeOf = (value: number | string) => (typeof value === 'number' && !Number.isNaN(value) ? Math.round(value) : null);
const EMPTY: SpaceConfig = { space_id: '', name: '', description: '', read: [], write: [], chunker: 'headings', sources: [] };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
const ENV = /^env:[A-Za-z_]\w*$/;

export const sourceInfo = (type: string) => SOURCES.find((s) => s.type === type) ?? SOURCES[0];
export function sourceSummary(s: SourceConfig): string {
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
      <span style={{ color: 'var(--app-muted)', display: 'flex' }}>{info.icon}</span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <Group gap={8}><Text size="sm" fw={500}>{info.label}</Text>{note && <Text size="xs" c="dimmed">{note}</Text>}</Group>
        <Text size="xs" c="dimmed" className="mono" truncate>{target}</Text>
      </div>
      {action}
    </Group>
  );
}

export default function SpaceForm({ id }: { id?: string }) {
  const existing = useApi<SpaceDetail>(id ? `/admin/console/spaces/${encodeURIComponent(id)}` : null);
  const go = useGo();
  const [form, setForm] = useState<SpaceConfig>(EMPTY);
  const [touchedId, setTouchedId] = useState(false);
  const [adding, setAdding] = useState(false);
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

  const crumbs = id ? [{ label: 'Spaces', to: ['spaces'] as [string] }, { label: space?.name ?? id, to: ['spaces', id] as [string, string] }, { label: 'Edit' }]
    : [{ label: 'Spaces', to: ['spaces'] as [string] }, { label: 'New' }];
  if (id && existing.loading && !space) {
    return <Page title="Edit space" crumbs={crumbs}><Skeleton height={320} radius="md" /></Page>;
  }

  return (
    <Page title={id ? `Edit ${space?.name ?? id}` : 'New space'} crumbs={crumbs}
      description={id ? undefined : 'A collection your agents search, with its own access rules and sources.'}>
      <div style={{ maxWidth: 760 }}>
        <Stack gap={32}>
          {error && <Alert color="red" variant="light" withCloseButton onClose={() => setError('')}>{error}</Alert>}

          <Section title="Details">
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

          <Section title="Access" description="Documents can narrow reading further.">
            <Stack gap="md">
              <Grants label="Read" required error={tried && form.read.length === 0} value={form.read}
                onChange={(v) => set('read', v)} placeholder="group:engineering" />
              <Grants label="Write" value={form.write} onChange={(v) => set('write', v)} placeholder="group:admins" />
            </Stack>
          </Section>

          <Section title="Indexing" description="How documents are split into passages for search.">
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

          <Section card={false} title="Connectors" description="External systems this space syncs from. Upload files from the space's Files tab."
            actions={<Button size="xs" variant="default" leftSection={<Plus size={13} />} onClick={() => setAdding(true)} disabled={adding}>Add</Button>}>
            <Stack gap="md">
              {(inherited.length > 0 || connectors.length > 0) && (
                <div className="table-wrap">
                  {inherited.map((s) => {
                    const keep = (form.inherited ?? []).includes(s.index);
                    return (
                      <SourceLine key={`i${s.index}`} type={s.type} target={s.target ?? '—'} note="cx.yaml" dim={!keep}
                        action={keep ? (
                          <Tooltip label="Disconnect">
                            <ActionIcon aria-label={`Disconnect ${sourceInfo(s.type).label}`}
                              onClick={() => set('inherited', (form.inherited ?? []).filter((i) => i !== s.index))}>
                              <Trash size={14} />
                            </ActionIcon>
                          </Tooltip>
                        ) : (
                          <Button size="xs" variant="default" onClick={() => set('inherited', [...(form.inherited ?? []), s.index])}>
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
                <Text size="sm" c="dimmed">None. Documents can still arrive from uploads or from agents and events that push them.</Text>
              )}
              <AddSource open={adding} onClose={() => setAdding(false)}
                onAdd={(s) => { set('sources', [...form.sources, s]); setAdding(false); }} />
            </Stack>
          </Section>

          <Group gap={8}>
            <Button loading={saving} onClick={save}>{id ? 'Save changes' : 'Create space'}</Button>
            <Button variant="default" disabled={saving} onClick={() => go('spaces', id)}>Cancel</Button>
          </Group>
        </Stack>
      </div>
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

export function Grants(props: {
  label: string; value: string[]; onChange: (v: string[]) => void; placeholder: string; required?: boolean; error?: boolean;
}) {
  const known = useApi<{ grants: { grant: string; from: string }[] }>('/admin/console/grants');
  const seen = new Map((known.data?.grants ?? []).map((g) => [g.grant, g.from]));
  const order = ['Everyone', ...KINDS.map(([, k]) => k), 'Other'];
  const options = [...new Set(['*', ...seen.keys()])];
  const data = order.map((kind) => ({ group: kind, items: options.filter((o) => kindOf(o) === kind).sort() }))
    .filter((g) => g.items.length);
  return (
    <TagsInput label={props.label} required={props.required} value={props.value} data={data} clearable
      placeholder={props.value.length ? undefined : props.placeholder}
      description="group:, role:, agent: or user: and a name; * is everyone. A plain name is a group."
      error={props.error && 'Add at least one grant'}
      onChange={(value) => props.onChange([...new Set(value.map(normalize).filter(Boolean))])}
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
    { key: 'token', label: 'Token', placeholder: 'env:GITHUB_TOKEN', optional: true, secret: true },
  ],
  confluence: [
    { key: 'base_url', label: 'Confluence URL', placeholder: 'https://acme.atlassian.net/wiki' },
    { key: 'space_key', label: 'Space key', placeholder: 'ENG' },
    { key: 'user', label: 'User', placeholder: 'docs-bot@acme.com', optional: true },
    { key: 'token', label: 'API token', placeholder: 'env:CONFLUENCE_TOKEN', optional: true, secret: true },
  ],
  gitlab: [
    { key: 'project', label: 'Project', placeholder: 'acme/platform-docs' },
    { key: 'path', label: 'Folder', placeholder: 'docs', optional: true },
    { key: 'ref', label: 'Branch or tag', placeholder: 'main', optional: true },
    { key: 'base_url', label: 'GitLab URL', placeholder: 'https://gitlab.com', optional: true },
    { key: 'token', label: 'Token', placeholder: 'env:GITLAB_TOKEN', optional: true, secret: true },
  ],
  jira: [
    { key: 'base_url', label: 'Jira URL', placeholder: 'https://acme.atlassian.net' },
    { key: 'project', label: 'Project key', placeholder: 'OPS' },
    { key: 'user', label: 'User', placeholder: 'docs-bot@acme.com' },
    { key: 'token', label: 'API token', placeholder: 'env:JIRA_TOKEN', secret: true },
  ],
  notion: [{ key: 'token', label: 'Integration token', placeholder: 'env:NOTION_TOKEN', secret: true }],
  slack: [
    { key: 'channels', label: 'Channel IDs, comma separated', placeholder: 'C0123ABCD, C0456EFGH' },
    { key: 'token', label: 'Bot token', placeholder: 'env:SLACK_TOKEN', secret: true },
  ],
  sitemap: [
    { key: 'url', label: 'Sitemap URL', placeholder: 'https://docs.acme.com/sitemap.xml' },
    { key: 'include', label: 'Only URLs containing', placeholder: '/docs/', optional: true },
  ],
  json: [
    { key: 'name', label: 'Name', placeholder: 'tickets' },
    { key: 'url', label: 'URL', placeholder: 'https://api.acme.com/tickets' },
    { key: 'items', label: 'Records (JSONPath)', placeholder: '$.data[*]', optional: true },
    { key: 'authorization', label: 'Authorization header', placeholder: 'env:TICKETS_TOKEN', optional: true, secret: true },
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

export function AddSource(props: { open: boolean; onClose: () => void; onAdd: (s: SourceConfig) => void }) {
  const [type, setType] = useState<SourceConfig['type'] | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [test, setTest] = useState<{ ok: boolean; error?: string; documents: { document_id: string; title: string }[] } | null>(null);
  const [testing, setTesting] = useState(false);
  const close = () => { setType(null); setDraft({}); setTest(null); props.onClose(); };
  const fields = type ? FIELDS[type] : [];
  const secretOk = fields.filter((f) => f.secret).every((f) => !draft[f.key]?.trim() || ENV.test(draft[f.key].trim()));
  const complete = fields.filter((f) => !f.optional).every((f) => draft[f.key]?.trim()) && secretOk;

  const runTest = async () => {
    if (!type) return;
    setTesting(true);
    setTest(null);
    const result = await notify(api<NonNullable<typeof test>>('/admin/console/sources/test', 'POST', { source: toSource(type, draft) }),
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
        <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="sm">
          {SOURCES.filter((s) => s.type !== 'upload' && s.type !== 'files').map((s) => (
            <UnstyledButton key={s.type} className="choice" onClick={() => setType(s.type)}>
              <span style={{ color: 'var(--app-muted)', display: 'flex' }}>{s.icon}</span>
              <Text size="sm" fw={500} mt={8}>{s.label}</Text>
              <Text size="xs" c="dimmed">{s.description}</Text>
            </UnstyledButton>
          ))}
        </SimpleGrid>
      ) : (
        <Stack gap="md">
          {fields.map((f) => {
            const bad = !!f.secret && !!draft[f.key]?.trim() && !ENV.test(draft[f.key].trim());
            return (
              <TextInput key={f.key} label={f.label} required={!f.optional} placeholder={f.placeholder} value={draft[f.key] ?? ''}
                description={f.secret ? 'An environment variable, as env:NAME. Secrets are never stored.' : undefined}
                error={bad && 'Use env:NAME'} onChange={(e) => setDraft({ ...draft, [f.key]: e.currentTarget.value })} />
            );
          })}
          {testing && <Skeleton height={40} />}
          {test && (test.ok ? (
            <Alert color="lime" variant="light" title={test.documents.length ? `Connected · first ${test.documents.length} documents` : 'Connected · no documents yet'}>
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
            <Button size="xs" disabled={!complete} onClick={() => { props.onAdd(toSource(type, draft)); close(); }}>Add connector</Button>
            <Button size="xs" variant="default" disabled={!complete} loading={testing} onClick={runTest}>Test connection</Button>
            <Button size="xs" variant="subtle" color="gray" onClick={() => { setType(null); setTest(null); }}>Back</Button>
          </Group>
        </Stack>
      )}
    </Card>
  );
}
