// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { DirtyActions, NumberInput, Select } from '../ui/kit';
import { useEffect, useState } from 'react';
import { api, useApi } from '../api';
import { ErrorBlock, Page, Section, notify } from '../ui';
import { MetaChip, SettingGroup, SettingRow } from '../ui/SettingRow';
import { Loading } from '../ui/Loading';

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
  installed: { multilingual: boolean; quality: boolean; conformance: boolean };
  reindexing?: boolean;
}
const EDITABLE = ['max_top_k', 'default_top_k', 'cache_ttl', 'sync_interval', 'analyzer', 'freshness_half_life_days',
  'freshness_weight', 'memory_scope', 'memory_ttl_days', 'versions_keep'] as const;
type Draft = Pick<Runtime, (typeof EDITABLE)[number]>;
const draftOf = (r: Runtime) => Object.fromEntries(EDITABLE.map((k) => [k, r[k]])) as Draft;

const LANGUAGES = ['danish', 'dutch', 'finnish', 'french', 'german', 'hungarian', 'italian', 'norwegian', 'portuguese',
  'romanian', 'russian', 'spanish', 'swedish', 'turkish'];

export default function RuntimePage() {
  const view = useApi<Runtime>('/admin/console/runtime');
  const [d, setD] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (view.data) setD(draftOf(view.data)); }, [view.data]);

  const description = 'Limits, caching, sync, memory and versions.';
  if (!view.data || !d) {
    return <Page title="Runtime" description={description}>{view.error ? <ErrorBlock error={view.error} onRetry={view.reload} /> : <Loading />}</Page>;
  }
  const r = view.data;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD({ ...d, [key]: value });
  const dirty = JSON.stringify(d) !== JSON.stringify(draftOf(r));

  const problems: Partial<Record<keyof Draft, string>> = {};
  if (d.max_top_k < 1) problems.max_top_k = 'At least 1';
  if (d.default_top_k < 1 || d.default_top_k > d.max_top_k) problems.default_top_k = 'Between 1 and the maximum';
  if (d.sync_interval > 0 && d.sync_interval < 10) problems.sync_interval = 'At least 10, or 0 for off';
  if (d.freshness_weight < 0 || d.freshness_weight > 1) problems.freshness_weight = 'Between 0 and 1';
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
  const number = (key: keyof Draft, label: string, help: string, extra: { min?: number; max?: number; step?: number; decimalScale?: number; suffix?: string } = {}) => (
    <SettingRow title={label} description={help}>
      <NumberInput aria-label={label} error={problems[key]} value={Number(d[key] ?? 0)}
        onChange={(v) => set(key, (Number(v) || 0) as never)} {...extra} />
    </SettingRow>
  );

  return (
    <Page title="Runtime" description={description}
      actions={<DirtyActions dirty={dirty} saving={saving} ready={ready} onSave={save} onDiscard={() => setD(draftOf(r))} hint={dirty && !ready ? 'Fix the fields marked in red.' : undefined} />}>
      <Section title="Search and memory" description="Applies to every space, at once.">
        <SettingGroup title="Results">
          {number('max_top_k', 'Maximum results', 'The most a caller can ask for.', { min: 1, max: 500 })}
          {number('default_top_k', 'Default results', 'Used when a caller does not say.', { min: 1, max: 500 })}
          {number('cache_ttl', 'Cache', 'Kept per caller. 0 turns it off.', { min: 0, suffix: 'seconds' })}
        </SettingGroup>
        <SettingGroup title="Indexing and ranking">
          {number('sync_interval', 'Background sync', 'Webhooks still sync. 0 turns it off.', { min: 0, suffix: 'seconds' })}
          <SettingRow title="Keyword language" description="Word stemming for keyword search." metaWidth={150}
            meta={<MetaChip label={r.installed.multilingual ? 'Re-indexes spaces' : 'More with a plugin'}
              tip={r.installed.multilingual ? 'A change re-indexes every space.' : 'The multilingual plugin adds more languages.'} />}>
            <Select aria-label="Keyword language" value={d.analyzer} onChange={(v) => v && set('analyzer', v)}
              data={[{ value: 'english', label: 'English' }, { value: 'simple', label: 'Simple (no stemming)' },
                ...LANGUAGES.map((l) => ({ value: `snowball:${l}`, label: l[0].toUpperCase() + l.slice(1), disabled: !r.installed.multilingual }))]} />
          </SettingRow>
          {number('freshness_half_life_days', 'Freshness half-life', 'How fast the boost fades. 0 is off.', { min: 0, suffix: 'days' })}
          {number('freshness_weight', 'Freshness weight', 'How much the boost counts, 0 to 1.', { min: 0, max: 1, step: 0.05, decimalScale: 2 })}
          {number('versions_keep', 'Versions kept', 'Per space, plus labelled snapshots.', { min: 0, max: 100, suffix: 'versions' })}
        </SettingGroup>
        <SettingGroup title="Memory">
          <SettingRow title="Owner" description="Whose memories an agent may see.">
            <Select aria-label="Owner" value={d.memory_scope}
              onChange={(v) => v && set('memory_scope', v as Draft['memory_scope'])}
              data={[{ value: 'agent', label: 'Each agent and user pair' }, { value: 'user', label: 'The user, across agents' }]} />
          </SettingRow>
          {number('memory_ttl_days', 'Forget after', 'Untouched memories go. 0 keeps them.', { min: 0, suffix: 'days' })}
        </SettingGroup>
      </Section>
    </Page>
  );
}
