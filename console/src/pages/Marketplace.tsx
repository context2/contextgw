// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Divider, Grid, Modal, Pagination, Progress, Radio, Select, Skeleton, Tabs, Tag, Tooltip, Typography,
} from '@arco-design/web-react';
import {
  Activity, BadgeCheck, Brain, Braces, Check, Copy, Database, Download, FileText, Gauge, Languages, Layers, MessageSquare, Plug,
  Plus, Radio as Broadcast, Scale, ScrollText, Search, ShieldCheck, Sparkles, Store, Wand,
} from '../icons';
import { type CSSProperties, Fragment, type KeyboardEvent, type ReactNode, useState } from 'react';
import { api, type Modules as View, useApi } from '../api';
import { PART_INFO, type PartInfo } from './marketplaceInfo';
import { ACCENT, CodeBlock, IconTile, ListShell, Page, Stat, tint, useGo, useListing, useNotice } from '../ui';
import { ModulesPanel } from './Modules';

type Part = View['modules'][number];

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
  store: <Database size={22} />, connector: <Plug size={22} />, events: <Broadcast size={22} />, parser: <FileText size={22} />,
  chunker: <Layers size={22} />, contextualizer: <Sparkles size={22} />, summarizer: <ScrollText size={22} />,
  extractor: <Braces size={22} />, guardrail: <ShieldCheck size={22} />, policy: <Scale size={22} />,
  limits: <Gauge size={22} />, embedder: <Brain size={22} />, reranker: <Search size={22} />,
  tokenizer: <Braces size={22} />, rewriter: <Wand size={22} />, memory: <MessageSquare size={22} />,
  analyzer: <Languages size={22} />, telemetry: <Activity size={22} />, quality: <BadgeCheck size={22} />,
  conformance: <BadgeCheck size={22} />,
};

const WORDS: Record<string, string> = {
  pii: 'PII', opa: 'OPA', nats: 'NATS', api: 'API', sql: 'SQL', llm: 'LLM', mcp: 'MCP', rbac: 'RBAC', acl: 'ACL', http: 'HTTP',
  https: 'HTTPS', url: 'URL', ocr: 'OCR', pdf: 'PDF', csv: 'CSV', html: 'HTML', json: 'JSON', xml: 'XML', sdk: 'SDK',
  ui: 'UI', id: 'ID', ai: 'AI', nlp: 'NLP', jwt: 'JWT', oidc: 'OIDC', sso: 'SSO', ldap: 'LDAP', tls: 'TLS', cpu: 'CPU',
  gpu: 'GPU', s3: 'S3', gcs: 'GCS', sqlite: 'SQLite', postgres: 'PostgreSQL', pgvector: 'pgvector', github: 'GitHub',
  gitlab: 'GitLab', openai: 'OpenAI', otel: 'OpenTelemetry', onnx: 'ONNX', bm25: 'BM25', ner: 'NER', dlp: 'DLP',
  sharepoint: 'SharePoint', onedrive: 'OneDrive', gdrive: 'Google Drive', mongodb: 'MongoDB', mysql: 'MySQL',
  yaml: 'YAML', toml: 'TOML', jira: 'Jira', ocrmypdf: 'OCRmyPDF', rag: 'RAG', cx: 'CX', ml: 'ML', jsonl: 'JSONL',
};
const MINOR = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);
export const partName = (name: string) => name.split(/[-_\s]+/).filter(Boolean)
  .map((w, i) => WORDS[w.toLowerCase()] ?? (i > 0 && MINOR.has(w.toLowerCase())
    ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
const kindLabel = (kind: string) => kind.charAt(0).toUpperCase() + kind.slice(1);
const info = (m: Part): PartInfo => PART_INFO[`${m.kind}/${m.name}`] ?? {
  summary: m.description || 'A part registered with CX.', about: m.description || '', bestFor: 'See the CX reference.',
};

type Use = { text: string; action?: 'add-guardrail' | 'remove-guardrail' | 'spaces' | 'models' };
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

const ELLIPSIS: CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const HEADING: CSSProperties = { margin: 0, fontSize: 14, fontWeight: 600, lineHeight: 1.5, color: 'var(--color-text-1)' };
const SECONDARY: CSSProperties = { fontSize: 14, color: 'var(--color-text-2)', margin: 0 };
const CAPTION: CSSProperties = { fontSize: 12, color: 'var(--color-text-3)' };

export function StatusChip({ active, installed }: { active: boolean; installed: boolean }) {
  const s = status({ active, installed });
  if (s === 'needed') {
    return (
      <Tooltip content="The configuration uses it, but it is not installed, so it cannot run.">
        <Tag size="small" color="gold" bordered style={{ flexShrink: 0 }}>Needed, not installed</Tag>
      </Tooltip>
    );
  }
  if (s === 'active') {
    return <Tag size="small" style={{ flexShrink: 0, color: '#fff', background: ACCENT, borderColor: ACCENT }}>In use</Tag>;
  }
  if (s === 'installed') {
    return (
      <Tag size="small" bordered style={{ flexShrink: 0, color: ACCENT, background: tint(0.1), borderColor: tint(0.4) }}>
        Installed
      </Tag>
    );
  }
  return <Tag size="small" bordered style={{ flexShrink: 0 }}>Not installed</Tag>;
}

export function ConfirmDialog(props: {
  open: boolean; title: string; text: ReactNode; confirm: string;
  onConfirm: () => void; onClose: () => void;
}) {
  return (
    <Modal visible={props.open} title={props.title} onCancel={props.onClose} style={{ width: 444, maxWidth: 'calc(100vw - 32px)' }}
      okText={props.confirm} cancelText="Cancel" autoFocus
      onOk={() => { props.onConfirm(); props.onClose(); }}>
      <div style={SECONDARY}>{props.text}</div>
    </Modal>
  );
}

type Confirm = { kind: 'install'; part: Part } | { kind: 'remove'; part: Part } | null;

function Paging({ pagination }: { pagination: false | Parameters<typeof Pagination>[0] }) {
  if (!pagination) return null;
  return <div style={{ display: 'flex', justifyContent: 'flex-end' }}><Pagination {...pagination} /></div>;
}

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

  if (id && id !== 'modules') {
    const part = parts.find((m) => `${m.kind}/${m.name}` === id);
    const back = { label: 'Marketplace', onClick: () => go('marketplace') };
    if (!part) {
      return (
        <Page title="Marketplace" icon={<Store size={22} />} description="Every part that can run in CX." back={back}>
          {view.error ? <Alert type="error" content={view.error} />
            : !view.data ? <Card bordered><Skeleton animation text={{ rows: 8 }} /></Card>
              : <Alert type="error" content={`CX has no part called ${id}.`} />}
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
  const showing = id === 'modules' ? 'modules' : 'parts';
  const switcher = (
    <Radio.Group type="button" size="large" value={showing} aria-label="Marketplace view"
      onChange={(value: string) => (value === 'modules' ? go('marketplace', 'modules') : go('marketplace'))}>
      <Radio value="parts">Parts</Radio>
      <Radio value="modules">Modules</Radio>
    </Radio.Group>
  );
  if (showing === 'modules') {
    return (
      <Page title="Marketplace" icon={<Store size={22} />} actions={switcher}
        description="Optional modules add stores, connectors, guardrails, models and extensions to CX. Each one is a pip extra.">
        <ModulesPanel />
      </Page>
    );
  }
  return (
    <Page title="Marketplace" icon={<Store size={22} />} actions={switcher}
      description="Every store, connector, parser, guardrail, model and extension that can run in CX, and which ones are in use.">
      <Grid.Row gutter={[16, 16]}>
        <Grid.Col xs={24} sm={12} lg={6}>
          <Stat label="Parts available" value={figure(parts.length)} icon={<Store size={22} />} />
        </Grid.Col>
        <Grid.Col xs={24} sm={12} lg={6}>
          <Stat label="In use" value={figure(parts.filter((m) => m.active).length)} icon={<BadgeCheck size={22} />} />
        </Grid.Col>
        <Grid.Col xs={24} sm={12} lg={6}>
          <Stat label="Installed" value={figure(parts.filter((m) => m.installed).length)} icon={<Download size={22} />} />
        </Grid.Col>
        <Grid.Col xs={24} sm={12} lg={6}>
          <Stat label="Guardrails" value={figure(parts.filter((m) => m.kind === 'guardrail').length)}
            icon={<ShieldCheck size={22} />} />
        </Grid.Col>
      </Grid.Row>

      <div>
        <Tabs activeTab={category} onChange={(value) => { setCategory(value); list.setSearch(list.search); }}
          aria-label="Categories" style={{ marginBottom: 16 }}>
          <Tabs.TabPane key="all" title={`All (${parts.length})`} />
          {CATEGORIES.map((c) => <Tabs.TabPane key={c.id} title={`${c.label} (${count(c.id)})`} />)}
        </Tabs>
        <ListShell state={{ loading: view.loading && !view.data, error: view.error, count: parts.length, filtered: list.filtered.length }}
          search={list.search} onSearch={list.setSearch} placeholder="Search the marketplace"
          empty={{ illustration: <Store size={64} />, title: 'The marketplace is empty', description: 'CX reports no parts.' }}
          toolbar={
            <Select value={state} onChange={(value: string) => setState(value)} aria-label="Status" style={{ width: 210 }}>
              <Select.Option value="all">Any status</Select.Option>
              <Select.Option value="active">In use</Select.Option>
              <Select.Option value="installed">Installed</Select.Option>
              <Select.Option value="missing">Not installed</Select.Option>
              <Select.Option value="needed">Needed, not installed</Select.Option>
            </Select>
          }>
          <Grid.Row gutter={[16, 16]}>
            {list.rows.map((m) => (
              <Grid.Col key={`${m.kind}/${m.name}`} xs={24} md={12} xxl={8}>
                <PartCard part={m} canInstall={canInstall} installing={!!m.extra && installing === m.extra} busy={!!installing}
                  onOpen={() => open(m)} onInstall={() => setConfirm({ kind: 'install', part: m })}
                  onChain={() => chain(m, true)} onSpaces={() => go('spaces')} onModels={() => go('models')} />
              </Grid.Col>
            ))}
          </Grid.Row>
          <Paging pagination={list.tableProps.pagination} />
        </ListShell>
      </div>

      {dialogs}
    </Page>
  );
}

function PartCard(props: {
  part: Part; canInstall: boolean; installing: boolean; busy: boolean; onOpen: () => void; onInstall: () => void;
  onChain: () => void;
  onSpaces: () => void; onModels: () => void;
}) {
  const m = props.part;
  const use = usage(m);
  const needsInstall = !!m.extra && !m.installed;
  let action: ReactNode;
  if (needsInstall && props.canInstall) {
    action = (
      <Button size="small" type="primary" icon={<Download size={14} />} loading={props.installing}
        disabled={props.busy && !props.installing} onClick={props.onInstall}>
        Install
      </Button>
    );
  } else if (needsInstall) {
    action = <Button size="small" type="outline" onClick={props.onOpen}>How to install</Button>;
  } else if (use.action === 'add-guardrail') {
    action = <Button size="small" type="primary" icon={<Plus size={14} />} onClick={props.onChain}>Add to guardrails</Button>;
  } else if (use.action === 'spaces') {
    action = <Button size="small" type="outline" onClick={props.onSpaces}>Open Spaces</Button>;
  } else if (use.action === 'models') {
    action = <Button size="small" type="outline" onClick={props.onModels}>Open Models</Button>;
  } else {
    action = <Button size="small" type="text" onClick={props.onOpen}>View details</Button>;
  }
  const keyOpen = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    props.onOpen();
  };
  return (
    <Card bordered hoverable style={{ height: '100%', display: 'flex', flexDirection: 'column' }}
      bodyStyle={{ padding: 0, flex: 1, display: 'flex', flexDirection: 'column' }}>
      <div role="button" tabIndex={0} aria-label={`View details of ${partName(m.name)}`} className="cx-row-clickable"
        onClick={props.onOpen} onKeyDown={keyOpen}
        style={{ flex: 1, padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
          <IconTile size={44}>{KIND_ICONS[m.kind] ?? <Store size={22} />}</IconTile>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h3 style={{ ...HEADING, fontSize: 16, ...ELLIPSIS }}>{partName(m.name)}</h3>
            <span style={CAPTION}>{kindLabel(m.kind)}</span>
          </div>
          <StatusChip active={m.active} installed={m.installed} />
        </div>
        <p style={{ ...SECONDARY, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
          {info(m).summary}
        </p>
      </div>
      {props.installing ? (
        <div role="progressbar" aria-label={`Installing the ${m.extra} module`} style={{ padding: '0 20px', lineHeight: 0 }}>
          <Progress percent={100} animation showText={false} size="small" />
        </div>
      ) : <Divider style={{ margin: 0 }} />}
      <div style={{ display: 'flex', gap: 8, padding: '10px 20px', alignItems: 'center', justifyContent: 'space-between', minHeight: 52 }}>
        <span style={{ ...CAPTION, ...ELLIPSIS, minWidth: 0 }}>
          {m.extra ? `Needs the ${m.extra} module` : 'Built in'}
        </span>
        {action}
      </div>
    </Card>
  );
}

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
      <Button key="install" type="primary" icon={<Download size={16} />} loading={props.installing}
        disabled={props.busy && !props.installing} onClick={props.onInstall}>
        Install the {m.extra} module
      </Button>,
    );
  }
  if (use.action === 'add-guardrail' && usable) {
    actions.push(<Button key="add" type="primary" icon={<Plus size={16} />} onClick={props.onAdd}>Add to guardrails</Button>);
  }
  if (use.action === 'remove-guardrail') {
    actions.push(
      <Button key="remove" type="outline" onClick={props.onRemove}>Remove from guardrails</Button>,
      <Button key="open" type="outline" onClick={() => props.onGo('guardrails')}>Open guardrails</Button>,
    );
  }
  if (use.action === 'spaces' && usable) {
    actions.push(<Button key="spaces" type="outline" onClick={() => props.onGo('spaces')}>Open Spaces</Button>);
  }
  if (use.action === 'models' && usable) {
    actions.push(<Button key="models" type="outline" onClick={() => props.onGo('models')}>Open Models</Button>);
  }

  const facts: [string, ReactNode][] = [
    ['Status', <StatusChip key="s" active={m.active} installed={m.installed} />],
    ['Kind', kindLabel(m.kind)],
    ['Category', category],
    ['Comes with', m.extra ? `The ${m.extra} module` : 'CX, built in'],
    ['Name', <span key="n" style={{ fontSize: 14, fontFamily: MONO }}>{m.name}</span>],
  ];

  return (
    <Page title={partName(m.name)} icon={KIND_ICONS[m.kind] ?? <Store size={22} />} description={about.summary}
      back={props.back} actions={actions.length ? <>{actions}</> : undefined}>
      {m.active && !m.installed && (
        <Alert type="warning" content={<>
          This gateway is configured to use {partName(m.name)}, but the {m.extra} module is not installed, so it cannot
          run. Install it to fix this.
        </>} />
      )}
      <Grid.Row gutter={[24, 24]} align="start">
        <Grid.Col xs={24} lg={16}>
          <Card bordered bodyStyle={{ padding: 24 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
              <Section title="What It Does" first>
                <p style={SECONDARY}>{about.about}</p>
              </Section>
              <Section title="Best For">
                <p style={SECONDARY}>{about.bestFor}</p>
              </Section>
              <Section title="How to Use It">
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {!usable && (
                    <p style={SECONDARY}>
                      1. Install the {m.extra} module
                      {props.canInstall ? ' with the button at the top of this page.' : ' on the gateway server:'}
                    </p>
                  )}
                  {!usable && !props.canInstall && <CopyLine text={command} />}
                  <p style={SECONDARY}>{!usable && '2. '}{use.text}</p>
                  {about.setup && (
                    <>
                      <p style={SECONDARY}>Or set it in the gateway's startup configuration:</p>
                      <CodeBlock language="bash" code={about.setup} />
                    </>
                  )}
                </div>
              </Section>
            </div>
          </Card>
        </Grid.Col>
        <Grid.Col xs={24} lg={8}>
          <Card bordered bodyStyle={{ padding: 24 }}>
            <h2 style={{ ...HEADING, marginBottom: 16 }}>Details</h2>
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: '100px minmax(0, 1fr)', rowGap: 12, columnGap: 16,
              alignItems: 'center' }}>
              {facts.map(([term, value]) => (
                <Fragment key={term}>
                  <dt style={SECONDARY}>{term}</dt>
                  <dd style={{ margin: 0, minWidth: 0, fontSize: 14, color: 'var(--color-text-1)' }}>{value}</dd>
                </Fragment>
              ))}
            </dl>
          </Card>
        </Grid.Col>
      </Grid.Row>
    </Page>
  );
}

function Section({ title, first, children }: { title: string; first?: boolean; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {!first && <Divider style={{ margin: '0 0 8px' }} />}
      <h2 style={HEADING}>{title}</h2>
      {children}
    </div>
  );
}

function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
    }
  };
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', padding: '8px 12px', borderRadius: 4,
      border: '1px solid var(--color-border-2)', background: 'var(--color-fill-1)' }}>
      <Typography.Text style={{ fontFamily: MONO, flex: 1, minWidth: 0, wordBreak: 'break-all' }}>{text}</Typography.Text>
      <Tooltip content={copied ? 'Copied' : 'Copy'}>
        <Button size="small" type="text" aria-label="Copy the install command" onClick={copy}
          icon={copied ? <Check size={16} /> : <Copy size={16} />} />
      </Tooltip>
    </div>
  );
}
