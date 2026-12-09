// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Card, Group, Select, Skeleton, Stack, Tabs, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { Download, Plus, Store, Trash } from '../icons';
import { type ReactNode, useState } from 'react';
import { api, type Modules as View, useApi } from '../api';
import { PLUGIN_INFO, type PluginInfo } from './pluginInfo';
import {
  CodeBlock, Confirm, type ConfirmState, ErrorBlock, Facts, ListShell, Page, Section, notify, toast,
  useGo, useListing,
} from '../ui';
import { IdChip } from '../ui/IdChip';
import { PluginIcon } from '../ui/PluginIcon';
import { displayName } from '../ui/names';
import { StatusBadge } from '../ui/status';
import { moduleCall, moduleNow, uninstallState } from '../ui/moduleDialog';
import { ModulesPanel } from './Modules';

type Plugin = View['modules'][number];

const CATEGORIES: { id: string; label: string; kinds: string[] }[] = [
  { id: 'platform', label: 'Platform', kinds: ['store', 'events'] },
  { id: 'connectors', label: 'Connectors', kinds: ['connector'] },
  { id: 'processing', label: 'Processing', kinds: ['parser', 'chunker', 'contextualizer', 'summarizer', 'extractor'] },
  { id: 'guardrails', label: 'Guardrails', kinds: ['guardrail', 'policy', 'limits'] },
  { id: 'models', label: 'Models', kinds: ['embedder', 'reranker', 'tokenizer', 'rewriter', 'memory', 'analyzer'] },
  { id: 'extensions', label: 'Extensions', kinds: ['telemetry', 'quality', 'conformance'] },
];
const categoryOf = (kind: string) => CATEGORIES.find((c) => c.kinds.includes(kind))?.id ?? 'extensions';
const categoryLabel = (kind: string) => CATEGORIES.find((c) => c.id === categoryOf(kind))?.label ?? '';
const kindLabel = (kind: string) => kind.charAt(0).toUpperCase() + kind.slice(1);
const info = (m: Plugin): PluginInfo => PLUGIN_INFO[`${m.kind}/${m.name}`] ?? {
  summary: m.description || 'A plugin registered with the gateway.', about: m.description || '', bestFor: 'See the reference.',
};

type Use = { text: string; action?: 'add-guardrail' | 'remove-guardrail' | 'spaces' | 'models' };
const MODEL_KINDS = ['embedder', 'reranker', 'tokenizer', 'contextualizer', 'extractor', 'summarizer', 'rewriter', 'memory'];
function usage(m: Plugin): Use {
  if (m.kind === 'guardrail') {
    return m.active ? { text: 'It is in the content guardrail chain, so every response passes through it.', action: 'remove-guardrail' }
      : { text: 'Add it to the end of the content guardrail chain. It applies to every response at once.', action: 'add-guardrail' };
  }
  if (m.kind === 'connector' && m.name === 'upload') return { text: 'Open a space, go to Files and turn on uploads.', action: 'spaces' };
  if (m.kind === 'connector' && m.name === 'files') return { text: 'Set as a space\'s folder in values.yaml. To add files in the console, use a space\'s Files tab.' };
  if (m.kind === 'connector') return { text: 'Add it to a space from the space\'s Connectors tab.', action: 'spaces' };
  if (m.kind === 'chunker') return { text: 'Choose it as a space\'s chunking when you create or edit the space.', action: 'spaces' };
  if (MODEL_KINDS.includes(m.kind)) return { text: 'Choose it on the Models page. It applies to the whole gateway.', action: 'models' };
  if (m.kind === 'quality') return { text: 'A command line tool: cx eval scores retrieval, cx train fine-tunes.' };
  if (m.kind === 'conformance') return { text: 'A command line tool: run cx conformance against any context provider.' };
  return { text: 'Chosen in values.yaml when the gateway starts.' };
}

type State = 'active' | 'installed' | 'needed' | 'missing';
export const statusOf = (m: { active: boolean; installed: boolean }): State =>
  (m.active && !m.installed ? 'needed' : m.active ? 'active' : m.installed ? 'installed' : 'missing');
export const RANK: Record<State, number> = { needed: 0, active: 1, installed: 2, missing: 3 };
export const STATUS_FILTER = [
  { value: 'all', label: 'Any status' }, { value: 'active', label: 'In use' }, { value: 'installed', label: 'Installed' },
  { value: 'missing', label: 'Not installed' }, { value: 'needed', label: 'Needed, not installed' },
];

export function StatusChip({ active, installed }: { active: boolean; installed: boolean }) {
  const s = statusOf({ active, installed });
  if (s === 'needed') {
    return <Tooltip label="Configured but not installed, so it cannot run"><span><StatusBadge tone="warning">Needs install</StatusBadge></span></Tooltip>;
  }
  if (s === 'active') return <StatusBadge tone="success">In use</StatusBadge>;
  if (s === 'installed') return <StatusBadge tone="neutral">Installed</StatusBadge>;
  return <Text size="sm" c="dimmed" component="span">Not installed</Text>;
}

export default function Marketplace({ id }: { id?: string }) {
  const view = useApi<View>('/admin/console/modules');
  const go = useGo();
  const [category, setCategory] = useState('all');
  const [state, setState] = useState('all');
  const [installing, setInstalling] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const plugins = view.data?.modules ?? [];
  const canInstall = !!view.data?.install_enabled;

  const inScope = plugins
    .filter((m) => category === 'all' || categoryOf(m.kind) === category)
    .filter((m) => state === 'all' || statusOf(m) === state || (state === 'installed' && m.installed));
  const list = useListing(inScope, {
    search: (m) => [m.name, displayName(m.name), m.kind, m.description, info(m).summary, m.extra],
    sorts: {
      status: (m) => `${RANK[statusOf(m)]}${displayName(m.name).toLowerCase()}`,
      name: (m) => displayName(m.name).toLowerCase(),
    },
    sort: ['status', 'asc'],
  });

  const chain = async (plugin: Plugin, add: boolean) => {
    const current = await api<{ active: string[] }>('/admin/console/guardrails').catch(() => null);
    if (!current) return;
    const next = add ? [...current.active.filter((g) => g !== plugin.name), plugin.name] : current.active.filter((g) => g !== plugin.name);
    const done = await notify(api('/admin/console/guardrails', 'PUT', { guardrails: next }),
      add ? `Added ${displayName(plugin.name)} to the guardrails` : `Removed ${displayName(plugin.name)} from the guardrails`);
    if (done) view.refresh();
  };
  const install = async (name: string) => {
    const extra = view.data?.extras.find((x) => x.name === name);
    if (!extra) return;
    setInstalling(name);
    try {
      await moduleNow('install', { extra: name, version: extra.latest ?? undefined }, `Installed the ${extra.title} module`,
        `Could not install ${extra.title}`);
    } finally {
      setInstalling(null);
      view.reload();
    }
  };
  const uninstall = (name: string) => {
    const extra = view.data?.extras.find((x) => x.name === name);
    if (!extra) return;
    if (extra.uses.length) {
      toast('info', `Remove it from ${extra.uses.join(', ')} first, then uninstall.`, `${extra.title} is in use`);
      return;
    }
    setConfirm(uninstallState(extra, async () => {
      setInstalling(name);
      try {
        await moduleCall('uninstall', { extra: name }, `Uninstalled the ${extra.title} module`);
      } finally {  // a failure goes on to the dialog, which shows it
        setInstalling(null);
        view.reload();
      }
    }));
  };
  const removeFromChain = (m: Plugin) => setConfirm({
    title: `Remove ${displayName(m.name)} from the guardrails?`, label: 'Remove', danger: true,
    body: 'Responses will no longer pass through it. You can add it back at any time.', run: () => chain(m, false),
  });

  const showing = id === 'modules' ? 'modules' : 'plugins';
  const tabs = (
    <Tabs value={showing} onChange={(v) => (v === 'modules' ? go('marketplace', 'modules') : go('marketplace'))}>
      <Tabs.List>
        <Tabs.Tab value="plugins">Plugins<Text span c="dimmed" size="xs">{view.data ? ` ${plugins.length}` : ''}</Text></Tabs.Tab>
        <Tabs.Tab value="modules">Modules<Text span c="dimmed" size="xs">{view.data ? ` ${view.data.extras.length}` : ''}</Text></Tabs.Tab>
      </Tabs.List>
    </Tabs>
  );
  const description = 'Plugins are the stores, connectors, parsers, guardrails and models the gateway runs. Modules install the optional ones.';

  if (id && id !== 'modules') {
    const plugin = plugins.find((m) => `${m.kind}/${m.name}` === id);
    if (!plugin) {
      return (
        <Page title="Marketplace" crumbs={[{ label: 'Marketplace', to: ['marketplace'] }, { label: id }]}>
          {view.error ? <ErrorBlock error={view.error} /> : !view.data ? <Skeleton height={240} radius="md" />
            : <ErrorBlock error={`There is no plugin called ${id}.`} />}
        </Page>
      );
    }
    return (
      <>
        <PluginPage plugin={plugin} canInstall={canInstall} installing={installing === plugin.extra} busy={!!installing}
          onInstall={() => plugin.extra && install(plugin.extra)} onAdd={() => chain(plugin, true)}
          onUninstall={plugin.extra && view.data?.extras.find((x) => x.name === plugin.extra)?.version
            ? () => plugin.extra && uninstall(plugin.extra) : undefined}
          onRemove={() => removeFromChain(plugin)} onGo={(page) => go(page)} />
        <Confirm state={confirm} onClose={() => setConfirm(null)} />
      </>
    );
  }

  if (showing === 'modules') {
    return <Page title="Marketplace" description={description} tabs={tabs}><ModulesPanel /></Page>;
  }

  return (
    <Page title="Marketplace" description={description} tabs={tabs}>
      <ListShell state={{ loading: view.loading && !view.data, error: view.error, count: plugins.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search plugins" onRefresh={view.refresh}
        empty={{ icon: <Store size={18} />, title: 'No plugins', description: 'The gateway reports no plugins.' }}
        toolbar={
          <>
            <Select value={category} onChange={(v) => { if (v) { setCategory(v); list.setPage(1); } }} aria-label="Category" w={170}
              data={[{ value: 'all', label: 'All categories' }, ...CATEGORIES.map((c) => ({ value: c.id, label: c.label }))]} />
            <Select value={state} onChange={(v) => { if (v) { setState(v); list.setPage(1); } }} aria-label="Status" w={190} data={STATUS_FILTER} />
          </>
        }>
        <Stack gap={32} mt={12}>
          {CATEGORIES.map((c) => {
            const found = list.filtered.filter((m) => categoryOf(m.kind) === c.id);
            if (!found.length) return null;
            return (
              <section key={c.id} aria-label={c.label}>
                <div className="section-head"><h2>{c.label}</h2></div>
                <div className="catalog">
                  {found.map((m) => {
                    const open = () => go('marketplace', `${m.kind}/${m.name}`);
                    const installable = !!m.extra && !m.installed && canInstall;
                    const addable = usage(m).action === 'add-guardrail' && (m.installed || !m.extra);
                    return (
                      <article key={`${m.kind}/${m.name}`} className="tile beam">
                        <UnstyledButton className="tile-body" onClick={open}>
                          <Text fw={600}>{displayName(m.name)}</Text>
                          <span className="tile-icon"><PluginIcon name={m.name} kind={m.kind} size={64} /></span>
                          <Text size="sm" c="dimmed" lineClamp={2}>{info(m).summary}</Text>
                          <StatusChip active={m.active} installed={m.installed} />
                        </UnstyledButton>
                        <div className="tile-foot">
                          {installable || addable ? (
                            <PluginAction plugin={m} canInstall={canInstall} installing={!!m.extra && installing === m.extra}
                              busy={!!installing} onInstall={() => m.extra && install(m.extra)} onAdd={() => chain(m, true)} />
                          ) : <Button variant="light" onClick={open}>View</Button>}
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </Stack>
      </ListShell>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

function PluginAction(props: {
  plugin: Plugin; canInstall: boolean; installing: boolean; busy: boolean; onInstall: () => void; onAdd: () => void;
}) {
  const m = props.plugin;
  const stop = (run: () => void) => (e: { stopPropagation: () => void }) => { e.stopPropagation(); run(); };
  if (m.extra && !m.installed && props.canInstall) {
    return (
      <Button variant="light" leftSection={<Download size={13} />} loading={props.installing}
        disabled={props.busy && !props.installing} onClick={stop(props.onInstall)}>Install</Button>
    );
  }
  if (usage(m).action === 'add-guardrail' && (m.installed || !m.extra)) {
    return <Button variant="light" leftSection={<Plus size={13} />} onClick={stop(props.onAdd)}>Add</Button>;
  }
  return null;
}

function PluginPage(props: {
  plugin: Plugin; canInstall: boolean; installing: boolean; busy: boolean;
  onInstall: () => void; onAdd: () => void; onRemove: () => void; onGo: (page: string) => void; onUninstall?: () => void;
}) {
  const m = props.plugin;
  const about = info(m);
  const use = usage(m);
  const usable = m.installed || !m.extra;
  const command = m.extra ? `cx module install ${m.extra}` : '';

  const actions: ReactNode[] = [];
  if (m.extra && !m.installed && props.canInstall) {
    actions.push(
      <Button key="install" leftSection={<Download size={14} />} loading={props.installing}
        disabled={props.busy && !props.installing} onClick={props.onInstall}>
        Install {m.extra} module
      </Button>,
    );
  }
  if (use.action === 'add-guardrail' && usable) actions.push(<Button key="add" leftSection={<Plus size={14} />} onClick={props.onAdd}>Add to guardrails</Button>);
  if (use.action === 'remove-guardrail') {
    actions.push(
      <Button key="open" variant="default" onClick={() => props.onGo('guardrails')}>Open guardrails</Button>,
      <Button key="remove" variant="default" onClick={props.onRemove}>Remove from guardrails</Button>,
    );
  }
  if (use.action === 'spaces' && usable) actions.push(<Button key="spaces" variant="default" onClick={() => props.onGo('spaces')}>Open spaces</Button>);
  if (use.action === 'models' && usable) actions.push(<Button key="models" variant="default" onClick={() => props.onGo('models')}>Open models</Button>);
  if (props.onUninstall && m.installed) {
    actions.push(
      <Button key="uninstall" variant="default" className="btn-danger" leftSection={<Trash size={14} />} loading={props.installing}
        disabled={props.busy && !props.installing} onClick={props.onUninstall}>
        Uninstall module
      </Button>,
    );
  }

  return (
    <Page title={displayName(m.name)} description={about.summary}
      crumbs={[{ label: 'Marketplace', to: ['marketplace'] }, { label: categoryLabel(m.kind) }, { label: displayName(m.name) }]}
      actions={actions.length ? <>{actions}</> : undefined}>
      {m.active && !m.installed && (
        <Alert color="yellow" variant="light">
          This gateway is configured to use {displayName(m.name)}, but the {m.extra} module is not installed, so it cannot run.
        </Alert>
      )}
      <Card>
        <Group justify="space-between" mb="lg"><span className="tile-icon"><PluginIcon name={m.name} kind={m.kind} size={64} /></span><StatusChip active={m.active} installed={m.installed} /></Group>
        <Facts items={[
          ['ID', <IdChip key="n" value={m.name} label="plugin ID" />],
          ['Type', kindLabel(m.kind)],
          ['Category', categoryLabel(m.kind)],
          ['Ships with', m.extra ? `${m.extra} module` : 'Core'],
        ]} />
      </Card>
      <Section title="What it does"><Text size="sm">{about.about}</Text></Section>
      <Section title="Best for"><Text size="sm">{about.bestFor}</Text></Section>
      <Section title="How to use it">
        <Stack gap="sm">
          {!usable && (
            <Text size="sm">
              1. Install the {m.extra} module{props.canInstall ? ' with the button above.' : ' on the gateway server:'}
            </Text>
          )}
          {!usable && !props.canInstall && <CodeBlock code={command} />}
          <Text size="sm">{!usable && '2. '}{use.text}</Text>
          {about.setup && (
            <>
              <Text size="sm" c="dimmed">Or set it in values.yaml:</Text>
              <CodeBlock code={about.setup} />
            </>
          )}
        </Stack>
      </Section>
    </Page>
  );
}
