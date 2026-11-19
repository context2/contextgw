// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The marketplace, laid out like Agent Manager's: key figures, categories, one toolbar (search and status) and a grid
// of cards. Picking a card opens the part's own page (the URL is `marketplace/<kind>/<name>`, so a part
// can be linked to). Every part CX knows is here, whether or not it is installed.
import {
  Alert, Box, Button, Card, CardActionArea, Chip, CodeBlock, Dialog, DialogActions, DialogContent, DialogContentText,
  DialogTitle, Divider, IconButton, LinearProgress, MenuItem, Skeleton, Stack, Tab, Tabs, TextField, Tooltip, Typography,
} from '@wso2/oxygen-ui';
import {
  Activity, BadgeCheck, Brain, Braces, Check, Copy, Database, Download, FileText, Gauge, Languages, Layers, MessageSquare, Plug,
  Plus, Radio, Scale, ScrollText, Search, ShieldCheck, Sparkles, Store, Wand,
} from '@wso2/oxygen-ui-icons-react';
import { Fragment, type ReactNode, useState } from 'react';
import { api, type Modules as View, useApi } from '../api';
import { PART_INFO, type PartInfo } from './marketplaceInfo';
import { IconTile, ListShell, Page, Stat, useGo, useListing, useNotice } from '../ui';

type Part = View['modules'][number];

/** The shelves of the marketplace, each holding some kinds of part. */
const CATEGORIES: { id: string; label: string; kinds: string[] }[] = [
  { id: 'stores', label: 'Stores', kinds: ['store'] },
  { id: 'connectors', label: 'Connectors', kinds: ['connector', 'events'] },
  { id: 'processing', label: 'Parsers and Chunking', kinds: ['parser', 'chunker', 'contextualizer', 'summarizer', 'extractor'] },
  { id: 'guardrails', label: 'Guardrails', kinds: ['guardrail', 'policy', 'limits'] },
  { id: 'models', label: 'Models', kinds: ['embedder', 'reranker', 'tokenizer', 'rewriter', 'memory', 'analyzer'] },
  { id: 'extensions', label: 'Extensions', kinds: ['telemetry', 'quality', 'conformance'] },
];
const categoryOf = (kind: string) => CATEGORIES.find((c) => c.kinds.includes(kind))?.id ?? 'extensions';

const KIND_ICONS: Record<string, ReactNode> = {
  store: <Database size={22} />, connector: <Plug size={22} />, events: <Radio size={22} />, parser: <FileText size={22} />,
  chunker: <Layers size={22} />, contextualizer: <Sparkles size={22} />, summarizer: <ScrollText size={22} />,
  extractor: <Braces size={22} />, guardrail: <ShieldCheck size={22} />, policy: <Scale size={22} />,
  limits: <Gauge size={22} />, embedder: <Brain size={22} />, reranker: <Search size={22} />,
  tokenizer: <Braces size={22} />, rewriter: <Wand size={22} />, memory: <MessageSquare size={22} />,
  analyzer: <Languages size={22} />, telemetry: <Activity size={22} />, quality: <BadgeCheck size={22} />,
  conformance: <BadgeCheck size={22} />,
};

/** Words of a slug that are not simply capitalised. */
const WORDS: Record<string, string> = {
  pii: 'PII', opa: 'OPA', nats: 'NATS', api: 'API', sql: 'SQL', llm: 'LLM', mcp: 'MCP', rbac: 'RBAC', acl: 'ACL', http: 'HTTP',
  https: 'HTTPS', url: 'URL', ocr: 'OCR', pdf: 'PDF', csv: 'CSV', html: 'HTML', json: 'JSON', xml: 'XML', sdk: 'SDK',
  ui: 'UI', id: 'ID', ai: 'AI', nlp: 'NLP', jwt: 'JWT', oidc: 'OIDC', sso: 'SSO', ldap: 'LDAP', tls: 'TLS', cpu: 'CPU',
  gpu: 'GPU', s3: 'S3', gcs: 'GCS', sqlite: 'SQLite', postgres: 'PostgreSQL', pgvector: 'pgvector', github: 'GitHub',
  gitlab: 'GitLab', openai: 'OpenAI', otel: 'OpenTelemetry', onnx: 'ONNX', bm25: 'BM25', ner: 'NER', dlp: 'DLP',
  sharepoint: 'SharePoint', onedrive: 'OneDrive', gdrive: 'Google Drive', mongodb: 'MongoDB', mysql: 'MySQL',
  yaml: 'YAML', toml: 'TOML', jira: 'Jira', ocrmypdf: 'OCRmyPDF', rag: 'RAG', cx: 'CX', ml: 'ML', jsonl: 'JSONL',
};
/** "presidio-pii" reads as "Presidio PII". */
/** Short words a title keeps lowercase, unless one starts it. */
const MINOR = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
/** A part's slug as a title: "eval-and-train" is "Eval and Train", "pii-redaction" is "PII Redaction". */
export const partName = (name: string) => name.split(/[-_\s]+/).filter(Boolean)
  .map((w, i) => WORDS[w.toLowerCase()] ?? (i > 0 && MINOR.has(w.toLowerCase())
    ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
const kindLabel = (kind: string) => kind.charAt(0).toUpperCase() + kind.slice(1);
/** What a part is, for people: the curated text, or the gateway's own line when there is none. */
const info = (m: Part): PartInfo => PART_INFO[`${m.kind}/${m.name}`] ?? {
  summary: m.description || 'A part registered with CX.', about: m.description || '', bestFor: 'See the CX reference.',
};

/** What turning a part on looks like in the console: an action, or where it is chosen. */
type Use = { text: string; action?: 'add-guardrail' | 'remove-guardrail' | 'spaces' | 'models' };
/** Kinds of part chosen on the Models page. */
const MODEL_KINDS = ['embedder', 'reranker', 'tokenizer', 'contextualizer', 'extractor', 'summarizer', 'rewriter', 'memory'];
function usage(m: Part): Use {
  if (m.kind === 'guardrail') {
    return m.active ? { text: 'It is in the guardrail chain, so every response passes through it.', action: 'remove-guardrail' }
      : { text: 'Add it to the end of the guardrail chain. It applies to every response at once.', action: 'add-guardrail' };
  }
  if (m.kind === 'connector' && m.name === 'upload') {
    return { text: 'Open a space, go to its Files tab and choose Enable uploads.', action: 'spaces' };
  }
  if (m.kind === 'connector' && m.name === 'files') {
    return { text: 'Chosen in the gateway\'s startup configuration as a space\'s folder. To add files from the console, use '
      + 'a space\'s Files tab.' };
  }
  if (m.kind === 'connector') return { text: 'Add it to a space from the space\'s Connectors tab.', action: 'spaces' };
  if (m.kind === 'chunker') {
    return { text: 'Choose it as the chunking for a space when you create or edit one, with its chunk size and overlap.', action: 'spaces' };
  }
  if (MODEL_KINDS.includes(m.kind)) return { text: 'Choose it on the Models page. It applies to the whole gateway.', action: 'models' };
  if (m.kind === 'quality') return { text: 'A command line tool. Run cx eval to score retrieval, and cx train to fine-tune.' };
  if (m.kind === 'conformance') return { text: 'A command line tool. Run cx conformance against any context provider.' };
  return { text: 'Chosen when the gateway starts, for the whole gateway.' };
}

type State = 'active' | 'installed' | 'needed' | 'missing';
const status = (m: { active: boolean; installed: boolean }): State =>
  (m.active && !m.installed ? 'needed' : m.active ? 'active' : m.installed ? 'installed' : 'missing');
const RANK: Record<State, number> = { needed: 0, active: 1, installed: 2, missing: 3 };

/** One status chip for parts and modules: filled for what runs, tinted for what is ready, outlined for the rest. */
export function StatusChip({ active, installed }: { active: boolean; installed: boolean }) {
  const s = status({ active, installed });
  if (s === 'needed') {
    return (
      <Tooltip title="The configuration uses it, but it is not installed, so it cannot run.">
        <Chip size="small" color="warning" label="Needed, not installed" />
      </Tooltip>
    );
  }
  if (s === 'active') return <Chip size="small" color="primary" label="In use" />;
  if (s === 'installed') return <Chip size="small" color="primary" variant="outlined" label="Installed" />;
  return <Chip size="small" variant="outlined" label="Not installed" />;
}

/** The standard confirmation for an action that changes the gateway. */
export function ConfirmDialog(props: {
  open: boolean; title: string; text: ReactNode; confirm: string;
  onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Dialog open={props.open} onClose={props.onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{props.title}</DialogTitle>
      <DialogContent><DialogContentText>{props.text}</DialogContentText></DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={props.onClose}>Cancel</Button>
        <Button variant="contained" autoFocus
          onClick={() => { props.onConfirm(); props.onClose(); }}>
          {props.confirm}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

type Confirm = { kind: 'install'; part: Part } | { kind: 'remove'; part: Part } | null;

/** The marketplace, with one part's panel open when `id` (`<kind>/<name>`) is set. */
export default function Marketplace({ id }: { id?: string }) {
  const view = useApi<View>('/admin/console/modules');
  const go = useGo();
  const { notify, element } = useNotice();
  const [category, setCategory] = useState('all');
  const [state, setState] = useState('all');
  const [installing, setInstalling] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const parts = view.data?.modules ?? [];
  const canInstall = !!view.data?.install_enabled;

  const inScope = parts
    .filter((m) => category === 'all' || categoryOf(m.kind) === category)
    .filter((m) => state === 'all' || status(m) === state || (state === 'installed' && m.installed));
  const list = useListing(inScope, {
    search: (m) => [m.name, partName(m.name), m.kind, m.description, info(m).summary, m.extra],
    sorts: {
      status: (m) => `${RANK[status(m)]}${partName(m.name).toLowerCase()}`,
      name: (m) => partName(m.name).toLowerCase(),
    },
    sort: ['status', 'asc'],
    pageSizes: [12, 24, 48],
  });

  const chain = async (part: Part, add: boolean) => {
    const current = await api<{ active: string[] }>('/admin/console/guardrails').catch(() => null);
    if (!current) return;
    const next = add ? [...current.active.filter((g) => g !== part.name), part.name] : current.active.filter((g) => g !== part.name);
    const done = await notify(api('/admin/console/guardrails', 'PUT', { guardrails: next }),
      add ? `Added ${partName(part.name)} to the guardrails` : `Removed ${partName(part.name)} from the guardrails`);
    if (done) view.refresh();
  };
  const install = async (extra: string) => {
    setInstalling(extra);
    await notify(api('/admin/console/modules/install', 'POST', { extra }), `Installed the ${extra} module`);
    setInstalling(null);
    view.reload();
  };
  const count = (c: string) => parts.filter((m) => categoryOf(m.kind) === c).length;
  const open = (m: Part) => go('marketplace', `${m.kind}/${m.name}`);

  const dialogs = (
    <>
      <ConfirmDialog open={confirm?.kind === 'install'} title={`Install the ${confirm?.part.extra} module?`}
        text="CX runs pip install on the gateway server. It can take a minute, and the packages stay installed."
        confirm="Install" onClose={() => setConfirm(null)}
        onConfirm={() => confirm?.part.extra && install(confirm.part.extra)} />
      <ConfirmDialog open={confirm?.kind === 'remove'} title={`Remove ${confirm ? partName(confirm.part.name) : ''} from the guardrails?`}
        text="Responses will no longer pass through it. You can add it back at any time."
        confirm="Remove" onClose={() => setConfirm(null)}
        onConfirm={() => confirm && chain(confirm.part, false)} />
      {element}
    </>
  );

  // One part's own page: `marketplace/<kind>/<name>`.
  if (id) {
    const part = parts.find((m) => `${m.kind}/${m.name}` === id);
    const back = { label: 'Marketplace', onClick: () => go('marketplace') };
    if (!part) {
      return (
        <Page title="Marketplace" icon={<Store size={22} />} description="Every part that can run in CX." back={back}>
          {view.error ? <Alert severity="error">{view.error}</Alert>
            : !view.data ? <Skeleton variant="rounded" height={360} />
              : <Alert severity="error">CX has no part called {id}.</Alert>}
        </Page>
      );
    }
    return (
      <>
        <PartPage part={part} canInstall={canInstall} installing={installing === part.extra} busy={!!installing}
          back={back} onInstall={() => setConfirm({ kind: 'install', part })} onAdd={() => chain(part, true)}
          onRemove={() => setConfirm({ kind: 'remove', part })} onGo={(page) => go(page)} />
        {dialogs}
      </>
    );
  }

  const figure = (n: number) => (view.data ? n : '—');
  return (
    <Page title="Marketplace" icon={<Store size={22} />}
      description="Every store, connector, parser, guardrail, model and extension that can run in CX, and which ones are in use.">
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' } }}>
        <Stat label="Parts available" value={figure(parts.length)} icon={<Store size={22} />} />
        <Stat label="In use" value={figure(parts.filter((m) => m.active).length)} icon={<BadgeCheck size={22} />} />
        <Stat label="Installed" value={figure(parts.filter((m) => m.installed).length)} icon={<Download size={22} />} />
        <Stat label="Guardrails" value={figure(parts.filter((m) => m.kind === 'guardrail').length)}
          icon={<ShieldCheck size={22} />} />
      </Box>

      {installing && <LinearProgress aria-label={`Installing the ${installing} module`} />}

      <Stack spacing={2}>
        <Tabs value={category} onChange={(_e, value) => { setCategory(value); list.setSearch(list.search); }}
          variant="scrollable" scrollButtons="auto" aria-label="Categories" sx={{ borderBottom: 1, borderColor: 'divider' }}>
          <Tab value="all" label={`All (${parts.length})`} />
          {CATEGORIES.map((c) => <Tab key={c.id} value={c.id} label={`${c.label} (${count(c.id)})`} />)}
        </Tabs>
        <ListShell state={{ loading: view.loading && !view.data, error: view.error, count: parts.length, filtered: list.filtered.length }}
          search={list.search} onSearch={list.setSearch} placeholder="Search the marketplace"
          empty={{ illustration: <Store size={64} />, title: 'The marketplace is empty', description: 'CX reports no parts.' }}
          toolbar={
            <TextField select size="small" value={state} onChange={(e) => setState(e.target.value)}
              slotProps={{ htmlInput: { 'aria-label': 'Status' } }} sx={{ minWidth: 190 }}>
              <MenuItem value="all">Any status</MenuItem>
              <MenuItem value="active">In use</MenuItem>
              <MenuItem value="installed">Installed</MenuItem>
              <MenuItem value="missing">Not installed</MenuItem>
              <MenuItem value="needed">Needed, not installed</MenuItem>
            </TextField>
          }>
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)', xl: 'repeat(3, 1fr)' } }}>
            {list.rows.map((m) => (
              <PartCard key={`${m.kind}/${m.name}`} part={m} canInstall={canInstall} busy={!!installing}
                onOpen={() => open(m)} onInstall={() => setConfirm({ kind: 'install', part: m })}
                onChain={() => chain(m, true)} onSpaces={() => go('spaces')} onModels={() => go('models')} />
            ))}
          </Box>
          {list.pagination}
        </ListShell>
      </Stack>

      {dialogs}
    </Page>
  );
}

function PartCard(props: {
  part: Part; canInstall: boolean; busy: boolean; onOpen: () => void; onInstall: () => void; onChain: () => void;
  onSpaces: () => void; onModels: () => void;
}) {
  const m = props.part;
  const use = usage(m);
  const needsInstall = !!m.extra && !m.installed;
  let action: ReactNode;
  if (needsInstall && props.canInstall) {
    action = (
      <Button size="small" variant="contained" startIcon={<Download size={14} />} disabled={props.busy} onClick={props.onInstall}>
        Install
      </Button>
    );
  } else if (needsInstall) {
    // Installing is off here: the part's page shows the command to run on the server.
    action = <Button size="small" variant="outlined" onClick={props.onOpen}>How to install</Button>;
  } else if (use.action === 'add-guardrail') {
    action = <Button size="small" variant="contained" startIcon={<Plus size={14} />} onClick={props.onChain}>Add to guardrails</Button>;
  } else if (use.action === 'spaces') {
    action = <Button size="small" variant="outlined" onClick={props.onSpaces}>Open Spaces</Button>;
  } else if (use.action === 'models') {
    action = <Button size="small" variant="outlined" onClick={props.onModels}>Open Models</Button>;
  } else {
    action = <Button size="small" variant="text" onClick={props.onOpen}>View details</Button>;
  }
  return (
    <Card variant="outlined" sx={{ display: 'flex', flexDirection: 'column', height: '100%',
      '&:hover, &:focus-within': { borderColor: 'primary.main' } }}>
      <CardActionArea onClick={props.onOpen} aria-label={`View details of ${partName(m.name)}`}
        sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start' }}>
        <Stack spacing={1.5} sx={{ p: 2.5 }}>
          <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start' }}>
            <IconTile size={44}>{KIND_ICONS[m.kind] ?? <Store size={22} />}</IconTile>
            <Box sx={{ flex: 1, minWidth: 0 }}>
              <Typography variant="subtitle1" component="h3" sx={{ fontWeight: 600 }} noWrap>{partName(m.name)}</Typography>
              <Typography variant="caption" color="text.secondary">{kindLabel(m.kind)}</Typography>
            </Box>
            <StatusChip active={m.active} installed={m.installed} />
          </Stack>
          <Typography variant="body2" color="text.secondary"
            sx={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
            {info(m).summary}
          </Typography>
        </Stack>
      </CardActionArea>
      <Divider />
      <Stack direction="row" spacing={1} sx={{ px: 2.5, py: 1.25, alignItems: 'center', justifyContent: 'space-between', minHeight: 52 }}>
        <Typography variant="caption" color="text.secondary" noWrap>
          {m.extra ? `Needs the ${m.extra} module` : 'Built in'}
        </Typography>
        {action}
      </Stack>
    </Card>
  );
}

/** One part on its own page: what it is and how to turn it on, beside its status and the actions for it. */
function PartPage(props: {
  part: Part; canInstall: boolean; installing: boolean; busy: boolean; back: { label: string; onClick: () => void };
  onInstall: () => void; onAdd: () => void; onRemove: () => void; onGo: (page: string) => void;
}) {
  const m = props.part;
  const about = info(m);
  const use = usage(m);
  const usable = m.installed || !m.extra;
  const category = CATEGORIES.find((c) => c.id === categoryOf(m.kind))?.label ?? '';
  const command = m.extra ? `pip install "cx[${m.extra}]"` : '';

  const actions: ReactNode[] = [];
  if (m.extra && !m.installed && props.canInstall) {
    actions.push(
      <Button key="install" variant="contained" startIcon={<Download size={16} />} loading={props.installing}
        disabled={props.busy} onClick={props.onInstall}>
        Install the {m.extra} module
      </Button>,
    );
  }
  if (use.action === 'add-guardrail' && usable) {
    actions.push(<Button key="add" variant="contained" startIcon={<Plus size={16} />} onClick={props.onAdd}>Add to guardrails</Button>);
  }
  if (use.action === 'remove-guardrail') {
    actions.push(
      <Button key="remove" variant="outlined" onClick={props.onRemove}>Remove from guardrails</Button>,
      <Button key="open" variant="outlined" onClick={() => props.onGo('guardrails')}>Open guardrails</Button>,
    );
  }
  if (use.action === 'spaces' && usable) {
    actions.push(<Button key="spaces" variant="outlined" onClick={() => props.onGo('spaces')}>Open Spaces</Button>);
  }
  if (use.action === 'models' && usable) {
    actions.push(<Button key="models" variant="outlined" onClick={() => props.onGo('models')}>Open Models</Button>);
  }

  const facts: [string, ReactNode][] = [
    ['Status', <StatusChip key="s" active={m.active} installed={m.installed} />],
    ['Kind', kindLabel(m.kind)],
    ['Category', category],
    ['Comes with', m.extra ? `The ${m.extra} module` : 'CX, built in'],
    ['Name', <Typography key="n" variant="body2" sx={{ fontFamily: 'monospace' }}>{m.name}</Typography>],
  ];

  return (
    <Page title={partName(m.name)} icon={KIND_ICONS[m.kind] ?? <Store size={22} />} description={about.summary}
      back={props.back} actions={actions.length ? <Stack direction="row" spacing={1}>{actions}</Stack> : undefined}>
      {m.active && !m.installed && (
        <Alert severity="warning">
          This gateway is configured to use {partName(m.name)}, but the {m.extra} module is not installed, so it cannot
          run. Install it to fix this.
        </Alert>
      )}
      <Box sx={{ display: 'grid', gap: 3, alignItems: 'start',
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) 340px' } }}>
        <Card variant="outlined">
          <Stack spacing={3} sx={{ p: 3 }}>
            <Section title="What It Does" first>
              <Typography variant="body2" color="text.secondary">{about.about}</Typography>
            </Section>
            <Section title="Best For">
              <Typography variant="body2" color="text.secondary">{about.bestFor}</Typography>
            </Section>
            <Section title="How to Use It">
              <Stack spacing={1.5}>
                {!usable && (
                  <Typography variant="body2" color="text.secondary">
                    1. Install the {m.extra} module
                    {props.canInstall ? ' with the button at the top of this page.' : ' on the gateway server:'}
                  </Typography>
                )}
                {!usable && !props.canInstall && <CopyLine text={command} />}
                <Typography variant="body2" color="text.secondary">{!usable && '2. '}{use.text}</Typography>
                {about.setup && (
                  <>
                    <Typography variant="body2" color="text.secondary">Or set it in the gateway's startup configuration:</Typography>
                    <CodeBlock language="bash" code={about.setup} />
                  </>
                )}
              </Stack>
            </Section>
          </Stack>
        </Card>
        <Card variant="outlined">
          <Stack spacing={2} sx={{ p: 3 }}>
            <Typography variant="subtitle2" component="h2">Details</Typography>
            <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: '100px minmax(0, 1fr)', rowGap: 1.5,
              columnGap: 2, alignItems: 'center' }}>
              {facts.map(([term, value]) => (
                <Fragment key={term}>
                  <Typography component="dt" variant="body2" color="text.secondary">{term}</Typography>
                  <Box component="dd" sx={{ m: 0, minWidth: 0 }}>
                    {typeof value === 'string' ? <Typography variant="body2">{value}</Typography> : value}
                  </Box>
                </Fragment>
              ))}
            </Box>
          </Stack>
        </Card>
      </Box>
    </Page>
  );
}

function Section({ title, first, children }: { title: string; first?: boolean; children: ReactNode }) {
  return (
    <Stack spacing={1}>
      {!first && <Divider sx={{ mb: 1 }} />}
      <Typography variant="subtitle2" component="h2">{title}</Typography>
      {children}
    </Stack>
  );
}

/** A command on one line with a copy button. */
function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked: the command is still selectable
    }
  };
  return (
    <Stack direction="row" spacing={1} sx={{ alignItems: 'center', px: 1.5, py: 1, borderRadius: 1, border: 1,
      borderColor: 'divider' }}>
      <Typography variant="body2" sx={{ fontFamily: 'monospace', flex: 1, minWidth: 0, wordBreak: 'break-all' }}>{text}</Typography>
      <Tooltip title={copied ? 'Copied' : 'Copy'}>
        <IconButton size="small" aria-label="Copy the install command" onClick={copy}>
          {copied ? <Check size={16} /> : <Copy size={16} />}
        </IconButton>
      </Tooltip>
    </Stack>
  );
}
