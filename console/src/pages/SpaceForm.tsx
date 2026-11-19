// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Create or edit a space on its own page (Agent Manager keeps create and edit off drawers); a drawer adds sources.
import {
  Alert, Autocomplete, Box, Button, Card, CardContent, Chip, Form, Grid, IconButton, ListingTable,
  MenuItem, Skeleton, Stack, TextField, Tooltip, Typography,
} from '@wso2/oxygen-ui';
import {
  Braces, Check, Database, FileText, Folder, GitBranch, Globe, Plug, Plus, Trash, Upload, X,
} from '@wso2/oxygen-ui-icons-react';
import { type ReactNode, useEffect, useState } from 'react';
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
/** A number field's text as a chunk size: empty is "the chunker's own". */
const sizeOf = (text: string) => (text.trim() === '' ? null : Math.round(Number(text)));
const EMPTY: SpaceConfig = { space_id: '', name: '', description: '', read: [], write: [], chunker: 'headings', sources: [] };
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

export const sourceInfo = (type: string) => SOURCES.find((s) => s.type === type) ?? SOURCES[0];
export function sourceSummary(s: SourceConfig): string {
  if (s.type === 'upload') return 'Files uploaded in the console';
  if (s.type === 'files') return s.path;
  if (s.type === 'github') return `${s.repo}${s.path ? `/${s.path}` : ''} @ ${s.ref ?? 'main'}`;
  if (s.type === 'confluence') return `${s.base_url} · ${s.space_key}`;
  return `${s.name} · ${s.url}`;
}

/** A space as the console saves it: what it shows, plus the original sources it keeps and the sources it added. */
export function spaceConfig(space: SpaceDetail): SpaceConfig {
  return {
    space_id: space.space_id, name: space.name, description: space.description, read: space.read, write: space.write,
    chunker: space.chunker as SpaceConfig['chunker'], chunk_size: space.chunk_size, chunk_overlap: space.chunk_overlap,
    sources: space.editable_sources,
    inherited: space.inherited_sources.filter((s) => s.kept).map((s) => s.index),
  };
}

/** `id` is the space to edit, any space at all; without it, a new space is created. */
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
  // Uploads are managed on the space's Files tab; they stay in `form.sources` but are not listed as connectors.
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

  if (id && existing.loading && !space) return <Page title="Edit Space" icon={<Database size={22} />} description=""><Skeleton variant="rounded" height={400} /></Page>;

  return (
    <Page title={id ? `Edit ${space?.name ?? id}` : 'Create Space'} icon={<Database size={22} />}
      description={id ? 'Change who may use this space and where its documents come from.'
        : 'A space is a collection your agents search, with its own access rules, files and connectors.'}
      back={{ label: id ? space?.name ?? id : 'Spaces', onClick: back }}>
      {error && <Alert severity="error" onClose={() => setError('')}>{error}</Alert>}

      <Form.Section>
        <Form.Subheader>Basics</Form.Subheader>
        <Grid container spacing={2} sx={{ mt: 1 }}>
          <Grid size={{ xs: 12, md: 6, xl: 4 }}>
            <TextField label="Name" labelPlacement="top" fullWidth required placeholder="e.g. People handbook" value={form.name}
              error={tried && !form.name.trim()} helperText={tried && !form.name.trim() ? 'Enter a name.' : undefined}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value, space_id: id || touchedId ? f.space_id : slug(e.target.value) }))} />
          </Grid>
          <Grid size={{ xs: 12, md: 6, xl: 4 }}>
            <TextField label="Space ID" labelPlacement="top" fullWidth placeholder="e.g. handbook" value={form.space_id}
              disabled={!!id} required error={tried && !form.space_id}
              helperText={tried && !form.space_id ? 'Enter an id.' : id ? 'An id cannot change.' : 'Lowercase letters, numbers and dashes.'}
              onChange={(e) => { setTouchedId(true); set('space_id', slug(e.target.value)); }} />
          </Grid>
          <Grid size={{ xs: 12, xl: 8 }}>
            <TextField label="Description" labelPlacement="top" optional fullWidth multiline minRows={2}
              placeholder="e.g. Leave, benefits and travel policies for everyone" value={form.description}
              onChange={(e) => set('description', e.target.value)} />
          </Grid>
          <Grid size={{ xs: 12, md: 6, xl: 4 }}>
            <TextField label="Chunking" labelPlacement="top" select fullWidth value={form.chunker}
              onChange={(e) => set('chunker', e.target.value as SpaceConfig['chunker'])}
              helperText="How documents are split into passages for search.">
              {CHUNKERS.map((c) => <MenuItem key={c.value} value={c.value}>{c.label} · {c.hint}</MenuItem>)}
            </TextField>
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3, xl: 2 }}>
            <TextField label="Chunk Size" labelPlacement="top" optional fullWidth type="number"
              placeholder={chunking.size.toLocaleString()} value={form.chunk_size ?? ''}
              onChange={(e) => set('chunk_size', sizeOf(e.target.value))} error={!!problems.chunk_size}
              helperText={problems.chunk_size ?? 'Characters per passage. Empty uses the default.'}
              slotProps={{ htmlInput: { min: 200, max: 20000, step: 100 } }} />
          </Grid>
          <Grid size={{ xs: 12, sm: 6, md: 3, xl: 2 }}>
            <TextField label="Overlap" labelPlacement="top" optional fullWidth type="number"
              placeholder={chunking.overlap.toLocaleString()} value={form.chunk_overlap ?? ''}
              onChange={(e) => set('chunk_overlap', sizeOf(e.target.value))} error={!!problems.chunk_overlap}
              helperText={problems.chunk_overlap ?? 'Characters shared by neighbouring passages.'}
              slotProps={{ htmlInput: { min: 0, max: 5000, step: 50 } }} />
          </Grid>
        </Grid>
      </Form.Section>

      <Form.Section>
        <Form.Subheader>Access</Form.Subheader>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          Grants are <code>group:name</code>, <code>role:name</code>, <code>agent:id</code>, <code>user:id</code> or
          <code> *</code> for everyone. Documents can narrow reading further.
        </Typography>
        <Grid container spacing={2}>
          <Grid size={{ xs: 12, xl: 8 }}>
            <Grants label="Who may read" required error={tried && form.read.length === 0} value={form.read} onChange={(v) => set('read', v)} placeholder="e.g. group:engineering" />
          </Grid>
          <Grid size={{ xs: 12, xl: 8 }}>
            <Grants label="Who may write" optional value={form.write} onChange={(v) => set('write', v)}
              placeholder="e.g. group:cx-admins" />
          </Grid>
        </Grid>
      </Form.Section>

      <Form.Section>
        <Stack direction="row" spacing={2} sx={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <Stack spacing={0.5}>
            <Form.Subheader>Connectors</Form.Subheader>
            <Typography variant="body2" color="text.secondary">
              External systems this space syncs documents from. A version is served only if every connector succeeds.
              To add your own files, use the space's Files tab.
            </Typography>
          </Stack>
          <Button variant="outlined" size="small" startIcon={<Plus size={16} />} onClick={() => setAdding(true)} disabled={adding}
            sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
            Add connector
          </Button>
        </Stack>
        {inherited.length > 0 && (
          <Stack spacing={1.25} sx={{ mt: 2 }}>
            {inherited.map((s) => {
              const keep = (form.inherited ?? []).includes(s.index);
              return (
                <Card key={s.index} variant="outlined" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 1.5, py: 1.25,
                  opacity: keep ? 1 : 0.6 }}>
                  <IconTile size={36}>{sourceInfo(s.type).icon}</IconTile>
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                      <Typography variant="body2" fontWeight={600}>{sourceInfo(s.type).label}</Typography>
                      <Chip size="small" variant="outlined" label="Original" />
                    </Stack>
                    <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontFamily: 'monospace' }}>
                      {s.target ?? '—'}
                    </Typography>
                  </Box>
                  {keep ? (
                    <Tooltip title="Disconnect" placement="top" arrow>
                      <IconButton size="small" aria-label={`Disconnect ${sourceInfo(s.type).label} source`}
                        onClick={() => set('inherited', (form.inherited ?? []).filter((i) => i !== s.index))}>
                        <Accent><Trash size={14} /></Accent>
                      </IconButton>
                    </Tooltip>
                  ) : (
                    <Button size="small" variant="outlined" onClick={() => set('inherited', [...(form.inherited ?? []), s.index])}>
                      Reconnect
                    </Button>
                  )}
                </Card>
              );
            })}
          </Stack>
        )}
        {adding && connectors.length === 0 && inherited.length === 0 ? null : connectors.length === 0 && inherited.length === 0 ? (
          <Box sx={{ mt: 2, border: '1px dashed', borderColor: 'divider', borderRadius: 1 }}>
            <ListingTable.EmptyState illustration={<Accent><Plug size={48} /></Accent>} title="No connectors yet"
              description="Without one, documents arrive from uploads on the Files tab, or when agents or events push them." />
          </Box>
        ) : connectors.length > 0 && (
          <Stack spacing={1.25} sx={{ mt: 2 }}>
            {connectors.map(({ s, i }) => (
              <Card key={i} variant="outlined" sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 1.5, py: 1.25 }}>
                <IconTile size={36}>{sourceInfo(s.type).icon}</IconTile>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" fontWeight={600}>{sourceInfo(s.type).label}</Typography>
                  <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontFamily: 'monospace' }}>
                    {sourceSummary(s)}
                  </Typography>
                </Box>
                <Tooltip title="Remove" placement="top" arrow>
                  <IconButton size="small" aria-label={`Remove ${sourceInfo(s.type).label} source`}
                    onClick={() => set('sources', form.sources.filter((_, j) => j !== i))}>
                    <Accent><Trash size={14} /></Accent>
                  </IconButton>
                </Tooltip>
              </Card>
            ))}
          </Stack>
        )}
        <AddSource open={adding} onClose={() => setAdding(false)} notify={notify}
          onAdd={(s) => { set('sources', [...form.sources, s]); setAdding(false); }} />
      </Form.Section>

      <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-start' }}>
        <Button variant="contained" disabled={saving} loading={saving} onClick={save}>{id ? 'Save changes' : 'Create space'}</Button>
        <Button variant="outlined" disabled={saving} onClick={back}>Cancel</Button>
      </Stack>

      {element}
    </Page>
  );
}

const KINDS: [string, string][] = [['group:', 'Groups'], ['role:', 'Roles'], ['agent:', 'Agents'], ['user:', 'Users']];
const kindOf = (grant: string) => (grant === '*' ? 'Everyone' : KINDS.find(([p]) => grant.startsWith(p))?.[1] ?? 'Other');
const SEEN: Record<string, string> = { space: 'Used by a space', admin: 'An admin grant', activity: 'Seen calling the gateway' };
/** A typed grant as the gateway reads it: a plain name is a group, as it is in a token's groups claim. */
const normalize = (v: string) => {
  const t = v.trim();
  return !t || t === '*' || /^(group|role|agent|user):/.test(t) ? t : `group:${t}`;
};

/**
 * Who may do something, as grants. Identities live in tokens, not in the gateway, so the suggestions are the names it
 * has met: grants spaces and admins already use, and agents and users seen calling. Any other name can be typed.
 */
export function Grants(props: { label: string; value: string[]; onChange: (v: string[]) => void; placeholder: string; optional?: boolean; required?: boolean; error?: boolean }) {
  const known = useApi<{ grants: { grant: string; from: string }[] }>('/admin/console/grants');
  const seen = new Map((known.data?.grants ?? []).map((g) => [g.grant, g.from]));
  const order = ['Everyone', ...KINDS.map(([, k]) => k), 'Other'];
  const options = ['*', ...seen.keys()].sort((a, b) => order.indexOf(kindOf(a)) - order.indexOf(kindOf(b)) || a.localeCompare(b));
  return (
    <Autocomplete multiple freeSolo options={options} value={props.value} groupBy={kindOf} filterSelectedOptions
      onChange={(_e, value) => props.onChange([...new Set((value as string[]).map(normalize).filter(Boolean))])}
      renderOption={(optionProps, option) => {
        const { key, ...rest } = optionProps as typeof optionProps & { key: string };
        return (
          <li key={key} {...rest}>
            <Box>
              <Typography variant="body2">{option === '*' ? 'Everyone with a valid token (*)' : option}</Typography>
              {seen.has(option) && <Typography variant="caption" color="text.secondary">{SEEN[seen.get(option)!]}</Typography>}
            </Box>
          </li>
        );
      }}
      renderValue={(value, getItemProps) => value.map((option, index) => {
        const { key, ...rest } = getItemProps({ index });
        return <Chip key={key} size="small" label={option === '*' ? 'Everyone (*)' : option} {...rest} />;
      })}
      renderInput={(params) => (
        <TextField {...params} label={props.label} labelPlacement="top" optional={props.optional} required={props.required} error={props.error}
          placeholder={props.value.length ? '' : props.placeholder}
          helperText={props.error ? 'Add at least one grant, such as * for everyone.'
            : 'Pick a known name, or type group:, role:, agent: or user: and a name, then press Enter. A plain name is a group.'} />
      )} />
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
    <Card variant="outlined" component="section" aria-label="Add connector" sx={{ mt: 2, borderColor: ACCENT, borderWidth: 1.5 }}>
      <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', px: 2.5, py: 1.75, borderBottom: 1, borderColor: 'divider' }}>
        <IconTile size={36}>{type ? sourceInfo(type).icon : <Plug size={18} />}</IconTile>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant="body2" fontWeight={600}>{type ? `Add a ${sourceInfo(type).label} connector` : 'Add a connector'}</Typography>
          <Typography variant="caption" color="text.secondary">
            {type ? sourceInfo(type).description : 'Choose the external system to sync documents from.'}
          </Typography>
        </Box>
        <Tooltip title="Close" placement="top" arrow>
          <IconButton size="small" aria-label="Close" onClick={close}><Accent><X size={16} /></Accent></IconButton>
        </Tooltip>
      </Stack>
      <Box sx={{ p: 2.5 }}>
        {!type ? (
          <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
            {/* Only external systems: uploads (the Files tab) cover local files, so neither they nor a server folder are offered. */}
            {SOURCES.filter((s) => s.type !== 'upload' && s.type !== 'files').map((s) => (
              <Form.CardButton key={s.type} sx={{ width: '100%', justifyContent: 'flex-start' }}
                onClick={() => setType(s.type)}>
                <CardContent>
                  <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                    <IconTile>{s.icon}</IconTile>
                    <Box sx={{ textAlign: 'left' }}>
                      <Typography variant="body2" fontWeight={600}>{s.label}</Typography>
                      <Typography variant="caption" color="text.secondary">{s.description}</Typography>
                    </Box>
                  </Stack>
                </CardContent>
              </Form.CardButton>
            ))}
          </Box>
        ) : (
          <Stack spacing={2} sx={{ maxWidth: 720 }}>
            {fields.map((f) => (
              <TextField key={f.key} label={f.label} labelPlacement="top" optional={f.optional} fullWidth
                placeholder={f.placeholder} value={draft[f.key] ?? ''}
                error={!!f.secret && !!draft[f.key]?.trim() && !/^env:[A-Za-z_]\w*$/.test(draft[f.key].trim())}
                helperText={f.secret ? 'Name an environment variable, as env:NAME. Secrets are never stored.' : undefined}
                onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })} />
            ))}
            {testing && <Skeleton variant="rounded" height={56} />}
            {test && (test.ok ? (
              <Alert severity="success" icon={<Check size={18} />}>
                <Typography variant="body2" fontWeight={600}>
                  {test.documents.length ? `Connected. The first ${test.documents.length} documents are below.` : 'Connected, but it lists no documents yet.'}
                </Typography>
                {test.documents.map((d) => (
                  <Stack key={d.document_id} direction="row" spacing={1} sx={{ alignItems: 'center', mt: 0.5 }}>
                    <FileText size={14} /><Typography variant="caption">{d.title} ({d.document_id})</Typography>
                  </Stack>
                ))}
              </Alert>
            ) : (
              <Alert severity="error" icon={<X size={18} />}>Could not connect. {test.error}</Alert>
            ))}
            <Stack direction="row" spacing={1}>
              <Button variant="contained" disabled={!complete} onClick={() => { props.onAdd(toSource(type, draft)); close(); }}>
                Add source
              </Button>
              <Button variant="outlined" disabled={!complete || testing} onClick={runTest}>Test connection</Button>
              <Button variant="text" onClick={() => { setType(null); setTest(null); }}>Choose another type</Button>
            </Stack>
          </Stack>
        )}
      </Box>
    </Card>
  );
}
