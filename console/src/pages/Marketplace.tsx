// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Badge, Button, Select, Stack, Tabs, Text, Tooltip } from '../ui/kit';
import { Box } from '@wso2/oxygen-ui';
import { Inline, SettingGroup, SettingRow } from '../ui/SettingRow';
import { Plus } from '../icons';
import { type ReactNode, useState } from 'react';
import { api, type Modules as View, useApi } from '../api';
import { PLUGIN_INFO, type PluginInfo } from './pluginInfo';
import {
  CodeBlock, type Column, DataTable, ErrorBlock, ListShell, Page, Section, notify, useGo, useListing,
} from '../ui';
import { IdChip } from '../ui/IdChip';
import { ModuleName } from '../ui/MarketRow';
import { PluginIcon } from '../ui/PluginIcon';
import { displayName } from '../ui/names';
import { type Extra, ModuleButtons, ModuleNote, type ModuleActions, outdated, useModuleActions } from '../ui/moduleActions';
import { ModulesPanel } from './Modules';
import { Loading } from '../ui/Loading';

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
  if (m.kind === 'connector' && m.name === 'files') {
    return { text: 'Set as a space\'s folder in the gateway settings. To add files here, use a space\'s Files tab.' };
  }
  if (m.kind === 'connector') return { text: 'Add it to a space from the space\'s Connectors tab.', action: 'spaces' };
  if (m.kind === 'chunker') return { text: 'Choose it as a space\'s chunking when you create or edit the space.', action: 'spaces' };
  if (MODEL_KINDS.includes(m.kind)) return { text: 'Choose it on the Models page. It applies to the whole gateway.', action: 'models' };
  if (m.kind === 'quality') return { text: 'A command line tool: cx eval scores retrieval, cx train fine-tunes.' };
  if (m.kind === 'conformance') return { text: 'A command line tool: run cx conformance against any context provider.' };
  return { text: 'Chosen in the gateway settings when it starts.' };
}

type State = 'blocked' | 'active' | 'installed' | 'needed' | 'missing';
export const statusOf = (m: { active: boolean; installed: boolean; blocked?: boolean }): State =>
  (m.blocked ? 'blocked' : m.active && !m.installed ? 'needed' : m.active ? 'active' : m.installed ? 'installed' : 'missing');
export const RANK: Record<State, number> = { blocked: 0, needed: 1, active: 2, installed: 3, missing: 4 };
export const STATUS_FILTER = [
  { value: 'all', label: 'Any status' }, { value: 'active', label: 'In use' }, { value: 'installed', label: 'Installed' },
  { value: 'missing', label: 'Not installed' }, { value: 'needed', label: 'Needed, not installed' },
  { value: 'blocked', label: 'Needs update' },
];

export function StatusChip({ active, installed, blocked }: { active: boolean; installed: boolean; blocked?: boolean }) {
  const s = statusOf({ active, installed, blocked });
  const badge = (text: string) => <Badge color="gray" variant="outline">{text}</Badge>;
  if (s === 'blocked') {
    const why = 'Built for another Context Gateway version, so it cannot run until updated';
    return <Tooltip label={why}><span>{badge('Needs update')}</span></Tooltip>;
  }
  if (s === 'needed') {
    const why = 'Configured but not installed, so it cannot run';
    return <Tooltip label={why}><span>{badge('Needs install')}</span></Tooltip>;
  }
  return badge(s === 'active' ? 'In use' : s === 'installed' ? 'Installed' : 'Not installed');
}

export default function Marketplace({ id }: { id?: string }) {
  const view = useApi<View>('/admin/console/modules');
  const go = useGo();
  const [category, setCategory] = useState('all');
  const [state, setState] = useState('all');
  const actions = useModuleActions(view.reload);
  const plugins = view.data?.modules ?? [];
  const canInstall = !!view.data?.install_enabled;
  const extraOf = (m: Plugin) => (m.extra ? view.data?.extras.find((x) => x.name === m.extra) : undefined);

  const blocked = (m: Plugin) => !!extraOf(m)?.blocked;
  const inScope = plugins
    .filter((m) => category === 'all' || categoryOf(m.kind) === category)
    .filter((m) => state === 'all' || statusOf({ ...m, blocked: blocked(m) }) === state || (state === 'installed' && m.installed));
  const list = useListing(inScope, {
    search: (m) => [m.name, displayName(m.name), m.kind, m.description, info(m).summary, m.extra],
    sorts: {
      status: (m) => `${RANK[statusOf({ ...m, blocked: blocked(m) })]}${displayName(m.name).toLowerCase()}`,
      name: (m) => displayName(m.name).toLowerCase(),
      kind: (m) => `${CATEGORIES.findIndex((c) => c.id === categoryOf(m.kind))}${m.kind}/${m.name}`,
    },
    sort: ['kind', 'asc'],  // grouped by category in a fixed order: a row stays where it is while it installs
    pageSize: 25,
  });

  const chain = async (plugin: Plugin, add: boolean) => {
    const current = await api<{ active: string[] }>('/admin/console/guardrails').catch(() => null);
    if (!current) return;
    const next = add ? [...current.active.filter((g) => g !== plugin.name), plugin.name] : current.active.filter((g) => g !== plugin.name);
    const done = await notify(api('/admin/console/guardrails', 'PUT', { guardrails: next }),
      add ? `Added ${displayName(plugin.name)} to the guardrails` : `Removed ${displayName(plugin.name)} from the guardrails`);
    if (done) view.refresh();
  };
  const showing = id === 'modules' ? 'modules' : 'plugins';
  const tabs = (
    <Tabs value={showing} onChange={(v) => (v === 'modules' ? go('marketplace', 'modules') : go('marketplace'))}>
      <Tabs.List>
        <Tabs.Tab value="plugins">Plugins<Text span c="dimmed" size="xs">{view.data ? `${plugins.length}` : ''}</Text></Tabs.Tab>
        <Tabs.Tab value="modules">Modules<Text span c="dimmed" size="xs">{view.data ? `${view.data.extras.length}` : ''}</Text></Tabs.Tab>
      </Tabs.List>
    </Tabs>
  );
  const description = 'What the gateway runs, and modules that add more.';

  if (id && id !== 'modules') {
    const plugin = plugins.find((m) => `${m.kind}/${m.name}` === id);
    if (!plugin) {
      return (
        <Page title="Plugins" crumbs={[{ label: 'Plugins', to: ['marketplace'] }, { label: view.data || view.error ? id : '' }]}>
          {view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : !view.data ? <Loading />
            : <ErrorBlock error={`There is no plugin called ${id}.`} />}
        </Page>
      );
    }
    return (
      <PluginPage plugin={plugin} extra={extraOf(plugin)} actions={actions} canInstall={canInstall}
        onAdd={() => chain(plugin, true)} onRemove={() => chain(plugin, false)} onGo={(page) => go(page)} />
    );
  }

  if (showing === 'modules') {
    return <Page title="Plugins" description={description} tabs={tabs}><ModulesPanel /></Page>;
  }

  const columns: Column<Plugin>[] = [
    {
      key: 'name', title: 'Plugin', sortable: true, width: 260,
      render: (m) => (
        <ModuleName icon={<PluginIcon name={m.name} kind={m.kind} size={36} />} title={displayName(m.name)}
          id={m.name} />
      ),
    },
    {
      key: 'kind', title: 'Type', sortable: true, width: 150,
      render: (m) => <Text size="sm">{kindLabel(m.kind)}</Text>,
    },
    {
      key: 'about', title: 'What it does',
      render: (m) => {
        const x = extraOf(m);
        return (
          <Stack gap={2} py={4}>
            <Text size="sm" c="dimmed" lineClamp={2}>{info(m).summary}</Text>
            {x && (x.blocked || actions.phases[x.name]) && <ModuleNote x={x} actions={actions} />}
          </Stack>
        );
      },
    },
    {
      key: 'status', title: 'Status', sortable: true, width: 160,
      render: (m) => <StatusChip active={m.active} installed={m.installed} blocked={blocked(m)} />,
    },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>,
      render: (m) => {
        const x = extraOf(m);
        const addable = usage(m).action === 'add-guardrail' && (m.installed || !m.extra);
        const manage = !!x && canInstall && (!x.version || outdated(x) || !!x.blocked || x.uses.length === 0);
        // A button acts on its own: the row's click, which opens the plugin, does not fire with it
        return (
          <Box onClick={(e) => e.stopPropagation()} sx={{ display: 'flex' }}>
            {manage && x ? <ModuleButtons x={x} actions={actions} canInstall={canInstall} />
              : addable
                ? <Button variant="default" leftSection={<Plus size={14} />} onClick={() => chain(m, true)}>Add</Button>
                : <Button variant="default" onClick={() => go('marketplace', `${m.kind}/${m.name}`)}>View</Button>}
          </Box>
        );
      },
    },
  ];

  return (
    <Page title="Plugins" description={description} tabs={tabs}>
      <ListShell state={{ loading: view.loading && !view.data, error: view.error, count: plugins.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search plugins"
        onClear={() => { setCategory('all'); setState('all'); }}
        empty={{ art: 'marketplace', title: 'No plugins yet', description: 'The gateway reports none.',
          action: <Button variant="default" onClick={view.reload}>Refresh</Button> }}
        toolbar={
          <>
            <Select value={category} onChange={(v) => { if (v) { setCategory(v); list.setPage(1); } }} aria-label="Category" w={170}
              data={[{ value: 'all', label: 'All categories' }, ...CATEGORIES.map((c) => ({ value: c.id, label: c.label }))]} />
            <Select value={state} onChange={(v) => { if (v) { setState(v); list.setPage(1); } }} aria-label="Status" w={190} data={STATUS_FILTER} />
          </>
        }>
        <DataTable label="Plugins" columns={columns} rows={list.rows} listing={list}
          rowKey={(m) => `${m.kind}/${m.name}`}
          onRowClick={(m) => go('marketplace', `${m.kind}/${m.name}`)} />
      </ListShell>
    </Page>
  );
}

function PluginPage(props: {
  plugin: Plugin; extra?: Extra; actions: ModuleActions; canInstall: boolean;
  onAdd: () => void; onRemove: () => void; onGo: (page: string) => void;
}) {
  const m = props.plugin;
  const about = info(m);
  const use = usage(m);
  const usable = m.installed || !m.extra;
  const command = m.extra ? `cx module install ${m.extra}` : '';

  const actions: ReactNode[] = [];
  if (use.action === 'add-guardrail' && usable) actions.push(<Button key="add" leftSection={<Plus size={14} />} onClick={props.onAdd}>Add to guardrails</Button>);
  if (use.action === 'remove-guardrail') {
    actions.push(
      <Button key="open" variant="default" onClick={() => props.onGo('guardrails')}>Open guardrails</Button>,
      <Button key="remove" variant="default" onClick={props.onRemove}>Remove from guardrails</Button>,
    );
  }
  if (use.action === 'spaces' && usable) actions.push(<Button key="spaces" variant="default" onClick={() => props.onGo('spaces')}>Open spaces</Button>);
  if (use.action === 'models' && usable) actions.push(<Button key="models" variant="default" onClick={() => props.onGo('models')}>Open models</Button>);

  return (
    <Page title={displayName(m.name)} description={about.summary}
      crumbs={[{ label: 'Plugins', to: ['marketplace'] }, { label: categoryLabel(m.kind) }, { label: displayName(m.name) }]}
      actions={actions.length ? <>{actions}</> : undefined}>
      {m.active && !m.installed && (
        <Alert color="gray" variant="light">
          This gateway is set to use {displayName(m.name)}, but the {m.extra} module is not installed, so it cannot run.
        </Alert>
      )}
      <Section title="About" description="What it is and where it comes from."
        actions={<StatusChip active={m.active} installed={m.installed} blocked={!!props.extra?.blocked} />}
        footer={props.extra && props.canInstall ? (
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 1.5, width: '100%' }}>
            <ModuleNote x={props.extra} actions={props.actions} />
            <ModuleButtons x={props.extra} actions={props.actions} canInstall={props.canInstall} />
          </Box>
        ) : undefined}>
        <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2 }}>
          <PluginIcon name={m.name} kind={m.kind} size={56} />
          <Text size="sm" style={{ flex: 1, minWidth: 0 }}>{about.about || about.summary}</Text>
        </Box>
        <SettingGroup title="Details">
          <SettingRow title="ID" description="How settings name it."><Inline><IdChip value={m.name} label="plugin ID" /></Inline></SettingRow>
          <SettingRow title="Type" description={categoryLabel(m.kind)}><Inline><Text size="sm">{kindLabel(m.kind)}</Text></Inline></SettingRow>
          <SettingRow title="Ships with" description="The package that holds it."><Inline><Text size="sm">{m.extra ? `${m.extra} module` : 'Core'}</Text></Inline></SettingRow>
          <SettingRow title="Best for" description={about.bestFor} />
        </SettingGroup>
      </Section>
      <Section title="How to use it" description="Steps to put it to work.">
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
              <Text size="sm" c="dimmed">Or set it in the gateway settings:</Text>
              <CodeBlock code={about.setup} />
            </>
          )}
        </Stack>
      </Section>
    </Page>
  );
}
