// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Group, NumberInput, Select, SimpleGrid, Skeleton, Text, TextInput } from '@mantine/core';
import { type ReactNode, useEffect, useState } from 'react';
import { api, useApi } from '../api';
import { ErrorBlock, Page, Section, notify } from '../ui';
import { RestartBanner, SaveBar } from '../ui/restart';

interface Runtime {
  max_top_k: number;
  default_top_k: number;
  cache_ttl: number;
  sync_interval: number;
  analyzer: string;
  freshness_half_life_days: number;
  freshness_weight: number;
  memory_scope: 'agent' | 'user';
  memory_ttl_days: number;
  versions_keep: number;
  golden: string | null;
  nats: string | null;
  otlp_endpoint: string | null;
  restart_needed: boolean;
  storage: { backend: string; location: string; audit: string };
  installed: { multilingual: boolean; nats: boolean; quality: boolean; conformance: boolean };
  golden_exists: boolean;
  reindexing?: boolean;
}
const EDITABLE = ['max_top_k', 'default_top_k', 'cache_ttl', 'sync_interval', 'analyzer', 'freshness_half_life_days',
  'freshness_weight', 'memory_scope', 'memory_ttl_days', 'versions_keep', 'golden', 'nats', 'otlp_endpoint'] as const;
type Draft = Pick<Runtime, (typeof EDITABLE)[number]>;
const draftOf = (r: Runtime) => Object.fromEntries(EDITABLE.map((k) => [k, r[k]])) as Draft;

const LANGUAGES = ['danish', 'dutch', 'finnish', 'french', 'german', 'hungarian', 'italian', 'norwegian', 'portuguese',
  'romanian', 'russian', 'spanish', 'swedish', 'turkish'];
const NATS = /^(env:[A-Za-z_][A-Za-z0-9_]*|(nats|tls):\/\/\S+)$/;
const URL = /^https?:\/\/\S+$/;

export default function RuntimePage() {
  const view = useApi<Runtime>('/admin/console/runtime');
  const [d, setD] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (view.data) setD(draftOf(view.data)); }, [view.data]);

  const description = 'Result limits, caching, sync, memory retention, versions, events and traces.';
  if (!view.data || !d) {
    return <Page title="Runtime" description={description}>{view.error ? <ErrorBlock error={view.error} /> : <Skeleton height={400} radius="md" />}</Page>;
  }
  const r = view.data;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD({ ...d, [key]: value });
  const dirty = JSON.stringify(d) !== JSON.stringify(draftOf(r));

  const problems: Partial<Record<keyof Draft, string>> = {};
  if (d.max_top_k < 1) problems.max_top_k = 'At least 1';
  if (d.default_top_k < 1 || d.default_top_k > d.max_top_k) problems.default_top_k = 'Between 1 and the maximum';
  if (d.sync_interval > 0 && d.sync_interval < 10) problems.sync_interval = 'At least 10, or 0 for off';
  if (d.freshness_weight < 0 || d.freshness_weight > 1) problems.freshness_weight = 'Between 0 and 1';
  if (d.nats && d.nats !== 'set' && !NATS.test(d.nats)) problems.nats = 'A nats:// URL, or env:NAME';
  if (d.otlp_endpoint && !URL.test(d.otlp_endpoint)) problems.otlp_endpoint = 'An http(s) URL';
  const ready = Object.keys(problems).length === 0;

  const save = async () => {
    if (!ready) return;
    setSaving(true);
    const saved = await notify(api<Runtime>('/admin/console/runtime', 'PUT', d), 'Runtime settings saved');
    setSaving(false);
    if (saved) {
      view.reload();
      if (saved.reindexing) notify(Promise.resolve(), 'Spaces are re-indexing for the new analyzer');
    }
  };
  const number = (key: keyof Draft, label: string, help: string, extra: { min?: number; max?: number; step?: number; decimalScale?: number } = {}) => (
    <NumberInput label={label} description={help} error={problems[key]} value={Number(d[key] ?? 0)}
      onChange={(v) => set(key, (Number(v) || 0) as never)} {...extra} />
  );

  return (
    <Page title="Runtime" description={description}>
      {r.restart_needed && <RestartBanner seconds={60}>The event stream or telemetry endpoint changed. Restart to connect.</RestartBanner>}

      <Section title="Results" description="How many passages a search returns, and how long answers are cached.">
        <Grid>
          {number('max_top_k', 'Maximum results', 'The most a caller can ask for', { min: 1, max: 500 })}
          {number('default_top_k', 'Default results', 'When a caller does not say', { min: 1, max: 500 })}
          {number('cache_ttl', 'Cache (seconds)', 'Per caller, so permissions hold. 0 is off', { min: 0 })}
        </Grid>
      </Section>

      <Section title="Indexing and ranking" description="Sync cadence, keyword matching and the boost for recent content.">
        <Grid>
          {number('sync_interval', 'Background sync (seconds)', 'Spaces still sync on webhooks and manual sync. 0 is off', { min: 0 })}
          <Select label="Keyword language" value={d.analyzer} onChange={(v) => v && set('analyzer', v)}
            description={r.installed.multilingual ? 'Word stemming. A change re-indexes every space.' : 'Install the multilingual module for more'}
            data={[{ value: 'english', label: 'English' }, { value: 'simple', label: 'Simple (no stemming)' },
              ...LANGUAGES.map((l) => ({ value: `snowball:${l}`, label: l[0].toUpperCase() + l.slice(1), disabled: !r.installed.multilingual }))]} />
          {number('freshness_half_life_days', 'Freshness half-life (days)', 'How fast the boost fades. 0 is off', { min: 0 })}
          {number('freshness_weight', 'Freshness weight', 'How much the boost counts, 0 to 1', { min: 0, max: 1, step: 0.05, decimalScale: 2 })}
          {number('versions_keep', 'Versions kept', 'Per space, plus labelled snapshots. 0 is off', { min: 0, max: 100 })}
        </Grid>
      </Section>

      <Section title="Memory" description="Who shares an agent's memories, and when they are forgotten.">
        <Grid>
          <Select label="Owner" description="Whose memories an agent sees when acting for a user" value={d.memory_scope}
            onChange={(v) => v && set('memory_scope', v as Draft['memory_scope'])}
            data={[{ value: 'agent', label: 'Each agent and user pair' }, { value: 'user', label: 'The user, across agents' }]} />
          {number('memory_ttl_days', 'Forget after (days)', 'Untouched memories are forgotten. 0 keeps them', { min: 0 })}
        </Grid>
      </Section>

      <Section title="Evaluation" description="The golden question set Quality scores against.">
        <Grid>
          <TextInput label="Golden set" placeholder="examples/eval/golden.yaml" value={d.golden ?? ''}
            description="A YAML file on the gateway host"
            error={d.golden && d.golden === r.golden && !r.golden_exists ? 'File not found on the gateway host' : undefined}
            onChange={(e) => set('golden', e.currentTarget.value.trim() || null)} />
        </Grid>
      </Section>

      <Section title="Events and telemetry" description="Where document events, the audit stream and traces go. Applies after a restart.">
        <Grid>
          <TextInput label="NATS server" placeholder="nats://localhost:4222" error={problems.nats}
            description={d.nats === 'set' ? 'A server is set. Leave empty to keep it.' : r.installed.nats ? 'Empty turns events off' : 'Install the NATS module first'}
            value={d.nats === 'set' ? '' : d.nats ?? ''} onChange={(e) => set('nats', e.currentTarget.value.trim() || null)} />
          <TextInput label="OpenTelemetry collector" placeholder="http://otel-collector:4318" error={problems.otlp_endpoint}
            description="Empty turns trace export off" value={d.otlp_endpoint ?? ''}
            onChange={(e) => set('otlp_endpoint', e.currentTarget.value.trim() || null)} />
        </Grid>
      </Section>

      <Section title="Storage" description="Chosen at deploy time, so shown here and not changed.">
        <div className="rows">
          {([['Store', r.storage.backend], ['Location', r.storage.location], ['Audit log', r.storage.audit]] as const).map(([k, v]) => (
            <Group key={k} justify="space-between" className="row" gap="xs">
              <Text size="sm" fw={500}>{k}</Text>
              <Text size="sm" className="mono" style={{ wordBreak: 'break-all' }}>{v}</Text>
            </Group>
          ))}
        </div>
      </Section>
      <SaveBar dirty={dirty} saving={saving} ready={ready} onSave={save} onDiscard={() => setD(draftOf(r))} />
    </Page>
  );
}

function Grid({ children }: { children: ReactNode }) {
  return <SimpleGrid cols={{ base: 1, md: 2 }} spacing="lg" verticalSpacing="lg">{children}</SimpleGrid>;
}
