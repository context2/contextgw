// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Empty, Form, Grid, Input, InputNumber, Select, Skeleton, Space, Tag, Tooltip, Typography,
} from '@arco-design/web-react';
import {
  Braces, Check, Database, FileText, Folder, GitBranch, Globe, Plug, Plus, Trash, Upload, X,
} from '../icons';
import {
  type CSSProperties, type HTMLAttributes, type KeyboardEvent, type ReactNode, useEffect, useState,
} from 'react';
import { api, type SourceConfig, type SpaceConfig, type SpaceDetail, useApi } from '../api';
import { ACCENT, IconTile, Accent, Page, useGo, useNotice } from '../ui';

const SOURCES: { type: SourceConfig['type']; label: string; icon: ReactNode; description: string }[] = [
  { type: 'upload', label: 'Upload files', icon: <Upload size={20} />, description: 'Files you upload in the console, organised in folders.' },
  { type: 'files', label: 'Folder', icon: <Folder size={20} />, description: 'Markdown, text, HTML and CSV files on this server.' },
  { type: 'github', label: 'GitHub', icon: <GitBranch size={20} />, description: 'Files from a repository, at a branch or tag.' },
  { type: 'confluence', label: 'Confluence', icon: <Globe size={20} />, description: 'Pages from a Confluence space, keeping their read restrictions.' },
  { type: 'json', label: 'JSON API', icon: <Braces size={20} />, description: 'Records from any JSON API, mapped to documents.' },
];
const CHUNKERS = [
  { value: 'headings', label: 'By heading', hint: 'Docs, wikis and runbooks', size: 1600, overlap: 200 },
  { value: 'whole', label: 'Whole document', hint: 'Tickets and threads', size: 8000, overlap: 400 },
  { value: 'code', label: 'By definition', hint: 'Source code', size: 2400, overlap: 0 },
];
const sizeOf = (value: number | undefined) => (value == null || Number.isNaN(value) ? null : Math.round(value));
const EMPTY: SpaceConfig = { space_id: '', name: '', description: '', read: [], write: [], chunker: 'headings', sources: [] };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

const CAPTION: CSSProperties = { fontSize: 12 };
const MONO_LINE: CSSProperties = {
  display: 'block', fontSize: 12, fontFamily: 'var(--cx-mono)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
};
const FormDiv = (props: HTMLAttributes<HTMLDivElement>) => <div {...props} />;
const optional = (label: string) => (
  <>{label} <Typography.Text type="secondary" style={{ fontWeight: 400 }}>(optional)</Typography.Text></>
);

export const sourceInfo = (type: string) => SOURCES.find((s) => s.type === type) ?? SOURCES[0];
export function sourceSummary(s: SourceConfig): string {
  if (s.type === 'upload') return 'Files uploaded in the console';
  if (s.type === 'files') return s.path;
  if (s.type === 'github') return `${s.repo}${s.path ? `/${s.path}` : ''} @ ${s.ref ?? 'main'}`;
  if (s.type === 'confluence') return `${s.space_key} on ${s.base_url}`;
  return `${s.name} (${s.url})`;
}

export function spaceConfig(space: SpaceDetail): SpaceConfig {
  return {
    space_id: space.space_id, name: space.name, description: space.description, read: space.read, write: space.write,
    chunker: space.chunker as SpaceConfig['chunker'], chunk_size: space.chunk_size, chunk_overlap: space.chunk_overlap,
    sources: space.editable_sources,
    inherited: space.inherited_sources.filter((s) => s.kept).map((s) => s.index),
  };
}

function SourceCard({ children, dim }: { children: ReactNode; dim?: boolean }) {
  return (
    <Card bordered style={{ opacity: dim ? 0.6 : 1 }}
      bodyStyle={{ display: 'flex', alignItems: 'center', gap: 12, padding: '10px 12px' }}>
      {children}
    </Card>
  );
}

export default function SpaceForm({ id }: { id?: string }) {
  const existing = useApi<SpaceDetail>(id ? `/admin/console/spaces/${encodeURIComponent(id)}` : null);
  const go = useGo();
  const { notify, element } = useNotice();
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
    if (!space) return;
    setForm(spaceConfig(space));
  }, [space]);

  const set = <K extends keyof SpaceConfig>(key: K, value: SpaceConfig[K]) => setForm((f) => ({ ...f, [key]: value }));
  const back = () => go('spaces', id);
  const chunking = CHUNKERS.find((c) => c.value === form.chunker) ?? CHUNKERS[0];
  const size = form.chunk_size ?? chunking.size;
  const problems: { chunk_size?: string; chunk_overlap?: string } = {};
  if (form.chunk_size != null && (form.chunk_size < 200 || form.chunk_size > 20000 || Number.isNaN(form.chunk_size))) {
    problems.chunk_size = 'Between 200 and 20,000 characters.';
  }
  if (form.chunk_overlap != null && (form.chunk_overlap < 0 || form.chunk_overlap > Math.min(5000, size / 2)
    || Number.isNaN(form.chunk_overlap))) {
    problems.chunk_overlap = `Between 0 and ${Math.min(5000, Math.floor(size / 2)).toLocaleString()} (half the chunk size).`;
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

  if (id && existing.loading && !space) {
    return (
      <Page title="Edit Space" icon={<Database size={22} />} description="">
        <Card bordered><Skeleton animation text={{ rows: 8 }} /></Card>
      </Page>
    );
  }

  const nameError = tried && !form.name.trim();
  const idError = tried && !form.space_id;

  return (
    <Page title={id ? `Edit ${space?.name ?? id}` : 'Create Space'} icon={<Database size={22} />}
      description={id ? 'Change who may use this space and where its documents come from.'
        : 'A space is a collection your agents search, with its own access rules, files and connectors.'}
      crumbs={id ? [{ label: 'Spaces', to: ['spaces'] }, { label: space?.name ?? id, to: ['spaces', id] }, { label: 'Edit' }]
        : [{ label: 'Spaces', to: ['spaces'] }, { label: 'Create' }]}>
      {error && <Alert type="error" content={error} closable onClose={() => setError('')} />}

      <Form layout="vertical" wrapper={FormDiv}>
        <Space direction="vertical" size={24} style={{ width: '100%' }}>
          <Card bordered title="Basics">
            <Grid.Row gutter={16}>
              <Grid.Col xs={24} md={12} xl={8}>
                <Form.Item label="Name" required validateStatus={nameError ? 'error' : undefined}
                  help={nameError ? 'Enter a name.' : undefined}>
                  <Input placeholder="e.g. People handbook" value={form.name} error={nameError}
                    onChange={(value) => setForm((f) => ({ ...f, name: value, space_id: id || touchedId ? f.space_id : slug(value) }))} />
                </Form.Item>
              </Grid.Col>
              <Grid.Col xs={24} md={12} xl={8}>
                <Form.Item label="Space ID" required validateStatus={idError ? 'error' : undefined}
                  help={idError ? 'Enter an id.' : undefined}
                  extra={idError ? undefined : id ? 'An id cannot change.' : 'Lowercase letters, numbers and dashes.'}>
                  <Input placeholder="e.g. handbook" value={form.space_id} disabled={!!id} error={idError}
                    onChange={(value) => { setTouchedId(true); set('space_id', slug(value)); }} />
                </Form.Item>
              </Grid.Col>
              <Grid.Col xs={24} xl={16}>
                <Form.Item label={optional('Description')}>
                  <Input.TextArea autoSize={{ minRows: 2 }} placeholder="e.g. Leave, benefits and travel policies for everyone"
                    value={form.description} onChange={(value) => set('description', value)} />
                </Form.Item>
              </Grid.Col>
              <Grid.Col xs={24} md={12} xl={8}>
                <Form.Item label="Chunking" extra="How documents are split into passages for search.">
                  <Select value={form.chunker} onChange={(value) => set('chunker', value as SpaceConfig['chunker'])}>
                    {CHUNKERS.map((c) => <Select.Option key={c.value} value={c.value}>{c.label} ({c.hint})</Select.Option>)}
                  </Select>
                </Form.Item>
              </Grid.Col>
              <Grid.Col xs={24} sm={12} md={6} xl={4}>
                <Form.Item label={optional('Chunk Size')} validateStatus={problems.chunk_size ? 'error' : undefined}
                  help={problems.chunk_size} extra={problems.chunk_size ? undefined : 'Characters per passage. Empty uses the default.'}>
                  <InputNumber placeholder={chunking.size.toLocaleString()} step={100} error={!!problems.chunk_size}
                    value={form.chunk_size ?? undefined} onChange={(value) => set('chunk_size', sizeOf(value))} />
                </Form.Item>
              </Grid.Col>
              <Grid.Col xs={24} sm={12} md={6} xl={4}>
                <Form.Item label={optional('Overlap')} validateStatus={problems.chunk_overlap ? 'error' : undefined}
                  help={problems.chunk_overlap} extra={problems.chunk_overlap ? undefined : 'Characters shared by neighbouring passages.'}>
                  <InputNumber placeholder={chunking.overlap.toLocaleString()} step={50} error={!!problems.chunk_overlap}
                    value={form.chunk_overlap ?? undefined} onChange={(value) => set('chunk_overlap', sizeOf(value))} />
                </Form.Item>
              </Grid.Col>
            </Grid.Row>
          </Card>

          <Card bordered title="Access">
            <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
              Grants are <code>group:name</code>, <code>role:name</code>, <code>agent:id</code>, <code>user:id</code> or
              <code> *</code> for everyone. Documents can narrow reading further.
            </Typography.Paragraph>
            <Grid.Row gutter={16}>
              <Grid.Col xs={24} xl={16}>
                <Grants label="Who may read" required error={tried && form.read.length === 0} value={form.read} onChange={(v) => set('read', v)} placeholder="e.g. group:engineering" />
              </Grid.Col>
              <Grid.Col xs={24} xl={16}>
                <Grants label="Who may write" optional value={form.write} onChange={(v) => set('write', v)}
                  placeholder="e.g. group:cx-admins" />
              </Grid.Col>
            </Grid.Row>
          </Card>

          <Card bordered title="Connectors" extra={
            <Button type="outline" size="small" icon={<Plus size={16} />} onClick={() => setAdding(true)} disabled={adding}>
              Add connector
            </Button>
          }>
            <Typography.Paragraph type="secondary" style={{ marginTop: 0, marginBottom: 0 }}>
              External systems this space syncs documents from. A version is served only if every connector succeeds.
              To add your own files, use the space's Files tab.
            </Typography.Paragraph>
            {inherited.length > 0 && (
              <Space direction="vertical" size={10} style={{ width: '100%', marginTop: 16 }}>
                {inherited.map((s) => {
                  const keep = (form.inherited ?? []).includes(s.index);
                  return (
                    <SourceCard key={s.index} dim={!keep}>
                      <IconTile size={36}>{sourceInfo(s.type).icon}</IconTile>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Space size={8} align="center">
                          <Typography.Text bold>{sourceInfo(s.type).label}</Typography.Text>
                          <Tag size="small" bordered>Original</Tag>
                        </Space>
                        <Typography.Text type="secondary" style={MONO_LINE}>{s.target ?? '—'}</Typography.Text>
                      </div>
                      {keep ? (
                        <Tooltip content="Disconnect" position="top">
                          <Button size="small" type="text" aria-label={`Disconnect ${sourceInfo(s.type).label} source`}
                            icon={<Trash size={14} />}
                            onClick={() => set('inherited', (form.inherited ?? []).filter((i) => i !== s.index))} />
                        </Tooltip>
                      ) : (
                        <Button size="small" type="outline" onClick={() => set('inherited', [...(form.inherited ?? []), s.index])}>
                          Reconnect
                        </Button>
                      )}
                    </SourceCard>
                  );
                })}
              </Space>
            )}
            {adding && connectors.length === 0 && inherited.length === 0 ? null : connectors.length === 0 && inherited.length === 0 ? (
              <div style={{ marginTop: 16, border: '1px dashed var(--color-border-2)', borderRadius: 4 }}>
                <Empty icon={<Accent><Plug size={48} /></Accent>} description={
                  <Space direction="vertical" size={4} align="center">
                    <Typography.Text bold>No connectors yet</Typography.Text>
                    <Typography.Text type="secondary">
                      Without one, documents arrive from uploads on the Files tab, or when agents or events push them.
                    </Typography.Text>
                  </Space>
                } />
              </div>
            ) : connectors.length > 0 && (
              <Space direction="vertical" size={10} style={{ width: '100%', marginTop: 16 }}>
                {connectors.map(({ s, i }) => (
                  <SourceCard key={i}>
                    <IconTile size={36}>{sourceInfo(s.type).icon}</IconTile>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Typography.Text bold>{sourceInfo(s.type).label}</Typography.Text>
                      <Typography.Text type="secondary" style={MONO_LINE}>{sourceSummary(s)}</Typography.Text>
                    </div>
                    <Tooltip content="Remove" position="top">
                      <Button size="small" type="text" aria-label={`Remove ${sourceInfo(s.type).label} source`}
                        icon={<Trash size={14} />}
                        onClick={() => set('sources', form.sources.filter((_, j) => j !== i))} />
                    </Tooltip>
                  </SourceCard>
                ))}
              </Space>
            )}
            <AddSource open={adding} onClose={() => setAdding(false)} notify={notify}
              onAdd={(s) => { set('sources', [...form.sources, s]); setAdding(false); }} />
          </Card>
        </Space>
      </Form>

      <Space size={8}>
        <Button type="primary" disabled={saving} loading={saving} onClick={save}>{id ? 'Save changes' : 'Create space'}</Button>
        <Button type="secondary" disabled={saving} onClick={back}>Cancel</Button>
      </Space>

      {element}
    </Page>
  );
}

const KINDS: [string, string][] = [['group:', 'Groups'], ['role:', 'Roles'], ['agent:', 'Agents'], ['user:', 'Users']];
const kindOf = (grant: string) => (grant === '*' ? 'Everyone' : KINDS.find(([p]) => grant.startsWith(p))?.[1] ?? 'Other');
const SEEN: Record<string, string> = { space: 'Used by a space', admin: 'An admin grant', activity: 'Seen calling the gateway' };
const normalize = (v: string) => {
  const t = v.trim();
  return !t || t === '*' || /^(group|role|agent|user):/.test(t) ? t : `group:${t}`;
};

export function Grants(props: { label: string; value: string[]; onChange: (v: string[]) => void; placeholder: string; optional?: boolean; required?: boolean; error?: boolean }) {
  const known = useApi<{ grants: { grant: string; from: string }[] }>('/admin/console/grants');
  const seen = new Map((known.data?.grants ?? []).map((g) => [g.grant, g.from]));
  const order = ['Everyone', ...KINDS.map(([, k]) => k), 'Other'];
  const options = ['*', ...seen.keys()].sort((a, b) => order.indexOf(kindOf(a)) - order.indexOf(kindOf(b)) || a.localeCompare(b));
  const groups = order.map((kind) => [kind, options.filter((o) => kindOf(o) === kind)] as const).filter(([, list]) => list.length);
  return (
    <Form layout="vertical" wrapper={FormDiv}>
      <Form.Item label={props.optional ? optional(props.label) : props.label} required={props.required}
        validateStatus={props.error ? 'error' : undefined}
        help={props.error ? 'Add at least one grant, such as * for everyone.' : undefined}
        extra={props.error ? undefined
          : 'Pick a known name, or type group:, role:, agent: or user: and a name, then press Enter. A plain name is a group.'}>
        <Select mode="multiple" allowCreate showSearch allowClear value={props.value} error={props.error}
          aria-label={props.label} placeholder={props.value.length ? '' : props.placeholder}
          filterOption={(input, option) => String((option.props as { value: string }).value).toLowerCase().includes(input.trim().toLowerCase())}
          onChange={(value: string[]) => props.onChange([...new Set(value.map(normalize).filter(Boolean))])}
          renderTag={({ value, closable, onClose }) => (
            <Tag key={String(value)} size="small" closable={closable} onClose={onClose} style={{ margin: '2px 4px 2px 0' }}>
              {value === '*' ? 'Everyone (*)' : String(value)}
            </Tag>
          )}>
          {groups.map(([kind, list]) => (
            <Select.OptGroup key={kind} label={kind}>
              {list.map((option) => (
                <Select.Option key={option} value={option}>
                  <div style={{ lineHeight: 1.4, padding: '4px 0' }}>
                    <div>{option === '*' ? 'Everyone with a valid token (*)' : option}</div>
                    {seen.has(option) && (
                      <Typography.Text type="secondary" style={CAPTION}>{SEEN[seen.get(option)!]}</Typography.Text>
                    )}
                  </div>
                </Select.Option>
              ))}
            </Select.OptGroup>
          ))}
        </Select>
      </Form.Item>
    </Form>
  );
}

type Draft = Record<string, string>;
const FIELDS: Record<SourceConfig['type'], { key: string; label: string; placeholder: string; optional?: boolean; secret?: boolean }[]> = {
  upload: [],
  files: [{ key: 'path', label: 'Folder', placeholder: 'e.g. knowledge/handbook (inside the configured files root)' }],
  github: [
    { key: 'repo', label: 'Repository', placeholder: 'e.g. acme/platform-docs' },
    { key: 'path', label: 'Folder in the repository', placeholder: 'e.g. docs', optional: true },
    { key: 'ref', label: 'Branch or tag', placeholder: 'e.g. main', optional: true },
    { key: 'token', label: 'Token', placeholder: 'e.g. env:GITHUB_TOKEN', optional: true, secret: true },
  ],
  confluence: [
    { key: 'base_url', label: 'Confluence URL', placeholder: 'e.g. https://acme.atlassian.net/wiki' },
    { key: 'space_key', label: 'Space key', placeholder: 'e.g. ENG' },
    { key: 'user', label: 'User', placeholder: 'e.g. docs-bot@acme.com', optional: true },
    { key: 'token', label: 'API token', placeholder: 'e.g. env:CONFLUENCE_TOKEN', optional: true, secret: true },
  ],
  json: [
    { key: 'name', label: 'Name', placeholder: 'e.g. tickets' },
    { key: 'url', label: 'URL', placeholder: 'e.g. https://api.acme.com/tickets' },
    { key: 'items', label: 'Records (JSONPath)', placeholder: 'e.g. $.data[*]', optional: true },
    { key: 'authorization', label: 'Authorization header', placeholder: 'e.g. env:TICKETS_TOKEN', optional: true, secret: true },
  ],
};

function toSource(type: SourceConfig['type'], d: Draft): SourceConfig {
  const keep = (v?: string) => (v?.trim() ? v.trim() : undefined);
  if (type === 'upload') return { type };
  if (type === 'files') return { type, path: d.path ?? '' };
  if (type === 'github') return { type, repo: d.repo ?? '', path: keep(d.path) ?? '', ref: keep(d.ref) ?? 'main', token: keep(d.token) ?? null };
  if (type === 'confluence') return { type, base_url: d.base_url ?? '', space_key: d.space_key ?? '', user: keep(d.user) ?? null, token: keep(d.token) ?? null };
  return { type, name: d.name ?? '', url: d.url ?? '', items: keep(d.items) ?? '$[*]',
    headers: keep(d.authorization) ? { Authorization: d.authorization.trim() } : {} };
}

export function AddSource(props: {
  open: boolean; onClose: () => void; onAdd: (s: SourceConfig) => void;
  notify: ReturnType<typeof useNotice>['notify'];
}) {
  const [type, setType] = useState<SourceConfig['type'] | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [test, setTest] = useState<{ ok: boolean; error?: string; documents: { document_id: string; title: string }[] } | null>(null);
  const [testing, setTesting] = useState(false);
  const close = () => { setType(null); setDraft({}); setTest(null); props.onClose(); };
  const fields = type ? FIELDS[type] : [];
  const secretOk = fields.filter((f) => f.secret).every((f) => !draft[f.key]?.trim() || /^env:[A-Za-z_]\w*$/.test(draft[f.key].trim()));
  const complete = fields.filter((f) => !f.optional).every((f) => draft[f.key]?.trim()) && secretOk;

  const runTest = async () => {
    if (!type) return;
    setTesting(true);
    setTest(null);
    const result = await props.notify(api<NonNullable<typeof test>>('/admin/console/sources/test', 'POST', { source: toSource(type, draft) }),
      'Tested the source');
    setTest(result ?? null);
    setTesting(false);
  };

  if (!props.open) return null;
  return (
    <section aria-label="Add connector" style={{ marginTop: 16 }}>
      <Card bordered style={{ borderColor: ACCENT, borderWidth: 1.5 }} bodyStyle={{ padding: 0 }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 12, padding: '14px 20px', borderBottom: '1px solid var(--color-border-2)',
        }}>
          <IconTile size={36}>{type ? sourceInfo(type).icon : <Plug size={18} />}</IconTile>
          <div style={{ flex: 1, minWidth: 0 }}>
            <Typography.Text bold style={{ display: 'block' }}>
              {type ? `Add a ${sourceInfo(type).label} connector` : 'Add a connector'}
            </Typography.Text>
            <Typography.Text type="secondary" style={CAPTION}>
              {type ? sourceInfo(type).description : 'Choose the external system to sync documents from.'}
            </Typography.Text>
          </div>
          <Tooltip content="Close" position="top">
            <Button size="small" type="text" aria-label="Close" icon={<X size={16} />} onClick={close} />
          </Tooltip>
        </div>
        <div style={{ padding: 20 }}>
          {!type ? (
            <Grid.Row gutter={[10, 10]}>
              {SOURCES.filter((s) => s.type !== 'upload' && s.type !== 'files').map((s) => (
                <Grid.Col key={s.type} xs={24} md={12}>
                  <Card bordered hoverable role="button" tabIndex={0} style={{ cursor: 'pointer', height: '100%' }}
                    onClick={() => setType(s.type)}
                    onKeyDown={(e: KeyboardEvent) => {
                      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setType(s.type); }
                    }}
                    bodyStyle={{ display: 'flex', alignItems: 'center', gap: 16, padding: 16 }}>
                    <IconTile>{s.icon}</IconTile>
                    <div style={{ textAlign: 'left' }}>
                      <Typography.Text bold style={{ display: 'block' }}>{s.label}</Typography.Text>
                      <Typography.Text type="secondary" style={CAPTION}>{s.description}</Typography.Text>
                    </div>
                  </Card>
                </Grid.Col>
              ))}
            </Grid.Row>
          ) : (
            <div style={{ maxWidth: 720 }}>
              <Form layout="vertical" wrapper={FormDiv}>
                {fields.map((f) => {
                  const bad = !!f.secret && !!draft[f.key]?.trim() && !/^env:[A-Za-z_]\w*$/.test(draft[f.key].trim());
                  return (
                    <Form.Item key={f.key} label={f.optional ? optional(f.label) : f.label}
                      validateStatus={bad ? 'error' : undefined}
                      extra={f.secret ? 'Name an environment variable, as env:NAME. Secrets are never stored.' : undefined}>
                      <Input placeholder={f.placeholder} value={draft[f.key] ?? ''} error={bad}
                        onChange={(value) => setDraft({ ...draft, [f.key]: value })} />
                    </Form.Item>
                  );
                })}
              </Form>
              <Space direction="vertical" size={16} style={{ width: '100%' }}>
                {testing && <Skeleton animation text={{ rows: 2, width: ['100%', '60%'] }} />}
                {test && (test.ok ? (
                  <Alert type="success" icon={<Check size={18} />} content={
                    <>
                      <Typography.Text bold>
                        {test.documents.length ? `Connected. The first ${test.documents.length} documents are below.` : 'Connected, but it lists no documents yet.'}
                      </Typography.Text>
                      {test.documents.map((d) => (
                        <div key={d.document_id} style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                          <FileText size={14} /><span style={CAPTION}>{d.title} ({d.document_id})</span>
                        </div>
                      ))}
                    </>
                  } />
                ) : (
                  <Alert type="error" icon={<X size={18} />} content={<>Could not connect. {test.error}</>} />
                ))}
                <Space size={8} wrap>
                  <Button type="primary" disabled={!complete} onClick={() => { props.onAdd(toSource(type, draft)); close(); }}>
                    Add source
                  </Button>
                  <Button type="outline" disabled={!complete || testing} onClick={runTest}>Test connection</Button>
                  <Button type="text" onClick={() => { setType(null); setTest(null); }}>Choose another type</Button>
                </Space>
              </Space>
            </div>
          )}
        </div>
      </Card>
    </section>
  );
}
