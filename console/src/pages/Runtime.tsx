// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Divider, Form, Grid, Input, InputNumber, Modal, Select, Skeleton, Spin, Typography,
} from '@arco-design/web-react';
import {
  Activity, Database, FlaskConical, Layers, MessageSquare, RefreshCw, RotateCcw, Search, SlidersHorizontal,
} from '../icons';
import { Children, type ReactNode, isValidElement, useEffect, useState } from 'react';
import { api, useApi } from '../api';
import { IconTile, Page, useNotice } from '../ui';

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
  const [restart, setRestart] = useState<'ask' | 'waiting' | null>(null);
  const { notify, element } = useNotice();
  useEffect(() => { if (view.data) setD(draftOf(view.data)); }, [view.data]);

  const title = 'Runtime';
  const description = 'How results are limited and cached, how often spaces sync, how memories and versions are kept, and where events and traces go.';
  if (!view.data || !d) {
    return (
      <Page title={title} icon={<SlidersHorizontal size={22} />} description={description}>
        {view.error ? <Alert type="error" content={view.error} /> : <Card bordered><Skeleton animation text={{ rows: 10 }} /></Card>}
      </Page>
    );
  }
  const r = view.data;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD({ ...d, [key]: value });
  const num = (key: keyof Draft) => (value: number | undefined) => set(key, Number(value ?? 0) as never);
  const dirty = JSON.stringify(d) !== JSON.stringify(draftOf(r));

  const problems: Partial<Record<keyof Draft, string>> = {};
  if (d.max_top_k < 1) problems.max_top_k = 'At least 1.';
  if (d.default_top_k < 1 || d.default_top_k > d.max_top_k) problems.default_top_k = 'Between 1 and the maximum.';
  if (d.sync_interval > 0 && d.sync_interval < 10) problems.sync_interval = 'At least 10 seconds, or 0 for off.';
  if (d.freshness_weight < 0 || d.freshness_weight > 1) problems.freshness_weight = 'Between 0 and 1.';
  if (d.nats && d.nats !== 'set' && !NATS.test(d.nats)) problems.nats = 'A nats:// URL, or env:NAME when it has credentials.';
  if (d.otlp_endpoint && !URL.test(d.otlp_endpoint)) problems.otlp_endpoint = 'An http(s) URL.';
  const ready = Object.keys(problems).length === 0;

  const save = async () => {
    if (!ready) return;
    setSaving(true);
    const saved = await notify(api<Runtime>('/admin/console/runtime', 'PUT', d), 'Runtime settings saved');
    setSaving(false);
    if (saved) {
      view.reload();
      if (saved.reindexing) notify(Promise.resolve(), 'Saved. Spaces are re-indexing for the new analyzer.');
    }
  };
  const restartNow = async () => {
    setRestart('waiting');
    await api('/admin/console/restart', 'POST').catch(() => undefined);
    await new Promise((res) => setTimeout(res, 1500));
    for (let i = 0; i < 60; i++) {
      if (await fetch('/cx/v1/health').then((x) => x.ok).catch(() => false)) {
        window.location.reload();
        return;
      }
      await new Promise((res) => setTimeout(res, 1000));
    }
    setRestart(null);
    notify(Promise.reject(new Error('The gateway did not come back within a minute. Check its logs.')), '');
  };
  const field = (key: keyof Draft, label: string, help: string, extra: { min?: number; max?: number; step?: number } = {}) => (
    <Field label={label} error={problems[key]} help={help}>
      <InputNumber aria-label={label} value={Number(d[key] ?? 0)} onChange={num(key)} {...extra} style={{ width: '100%' }} />
    </Field>
  );

  return (
    <Page title={title} icon={<SlidersHorizontal size={22} />} description={description}
      actions={dirty ? (
        <>
          <Button type="secondary" icon={<RotateCcw size={14} />} disabled={saving} onClick={() => setD(draftOf(r))}>Discard</Button>
          <Button type="primary" loading={saving} disabled={!ready} onClick={save}>
            {saving ? 'Saving' : 'Save Changes'}
          </Button>
        </>
      ) : undefined}>
      {r.restart_needed && (
        <Alert type="warning" action={
          <Button size="small" type="primary" icon={<RefreshCw size={14} />} onClick={() => setRestart('ask')}>Restart Gateway</Button>}
          content="The event stream or telemetry endpoint changed. They connect when the gateway starts, so restart it to switch." />
      )}

      <Section title="Results" icon={<Search size={20} />} text="How many passages a search returns, and how long answers are cached.">
        <Grid2>
          {field('max_top_k', 'Maximum Results', 'The most any caller can ask for.', { min: 1, max: 500 })}
          {field('default_top_k', 'Default Results', 'When a caller does not say.', { min: 1, max: 500 })}
          {field('cache_ttl', 'Result Cache (seconds)', '0 turns caching off. Cached per caller, so permissions still hold.', { min: 0 })}
        </Grid2>
      </Section>

      <Section title="Indexing and Ranking" icon={<Layers size={20} />} text="How often sources are synced, how keywords are matched, and how much recent content is favoured.">
        <Grid2>
          {field('sync_interval', 'Background Sync (seconds)', '0 turns it off; spaces still sync on changes, webhooks and Sync Now.', { min: 0 })}
          <Field label="Keyword Language"
            help={r.installed.multilingual ? 'How words are stemmed for keyword search. A change re-indexes every space.'
              : 'Install the multilingual module for other languages.'}>
            <Select aria-label="Keyword Language" value={d.analyzer} onChange={(v: string) => set('analyzer', v)}>
              <Select.Option value="english">English</Select.Option>
              <Select.Option value="simple">Simple (no stemming)</Select.Option>
              {LANGUAGES.map((l) => (
                <Select.Option key={l} value={`snowball:${l}`} disabled={!r.installed.multilingual}>
                  {l[0].toUpperCase() + l.slice(1)}
                </Select.Option>
              ))}
            </Select>
          </Field>
          {field('freshness_half_life_days', 'Freshness Half-Life (days)', 'How fast the boost for recent content fades. 0 turns it off.', { min: 0 })}
          {field('freshness_weight', 'Freshness Weight', 'How much the boost counts, from 0 to 1.', { min: 0, max: 1, step: 0.05 })}
          {field('versions_keep', 'Versions Kept', 'Per space; labelled snapshots are extra. 0 turns versioning off.', { min: 0, max: 100 })}
        </Grid2>
      </Section>

      <Section title="Memory" icon={<MessageSquare size={20} />} text="Who shares an agent's memories, and when they are forgotten.">
        <Grid2>
          <Field label="Memory Owner" help="Whose memories an agent sees when it acts for a user.">
            <Select aria-label="Memory Owner" value={d.memory_scope}
              onChange={(v: string) => set('memory_scope', v as Draft['memory_scope'])}>
              <Select.Option value="agent">Each agent and user pair</Select.Option>
              <Select.Option value="user">The user, across all of their agents</Select.Option>
            </Select>
          </Field>
          {field('memory_ttl_days', 'Forget After (days)', 'Memories untouched this long are forgotten. 0 keeps them.', { min: 0 })}
        </Grid2>
      </Section>

      <Section title="Evaluation" icon={<FlaskConical size={20} />} text="The golden question set the Quality page scores retrieval against.">
        <Grid2>
          <Field label="Golden Set" optional
            help={d.golden && d.golden === r.golden && !r.golden_exists ? 'This file does not exist on the gateway host.'
              : 'A YAML file on the gateway host.'}>
            <Input aria-label="Golden Set" placeholder="e.g. examples/eval/golden.yaml"
              value={d.golden ?? ''} onChange={(v) => set('golden', v.trim() || null)} />
          </Field>
        </Grid2>
      </Section>

      <Section title="Events and Telemetry" icon={<Activity size={20} />} text="Where document events and the audit stream go, and where traces are exported. Changes take effect after a restart.">
        <Grid2>
          <Field label="NATS Server" optional error={problems.nats}
            help={d.nats === 'set' ? 'A server is set. Leave this to keep it, or enter another.'
              : r.installed.nats ? 'Empty turns events off.' : 'Install the NATS module to use events.'}>
            <Input aria-label="NATS Server" placeholder="e.g. nats://localhost:4222"
              value={d.nats === 'set' ? '' : d.nats ?? ''} onChange={(v) => set('nats', v.trim() || null)} />
          </Field>
          <Field label="OpenTelemetry Collector" optional error={problems.otlp_endpoint} help="Empty turns trace export off.">
            <Input aria-label="OpenTelemetry Collector" placeholder="e.g. http://otel-collector:4318"
              value={d.otlp_endpoint ?? ''} onChange={(v) => set('otlp_endpoint', v.trim() || null)} />
          </Field>
        </Grid2>
      </Section>

      <Section title="Storage" icon={<Database size={20} />} text="Where spaces and the audit log are kept. Chosen when the gateway is deployed, so it is shown here, not changed.">
        <div>
          <Row label="Store" value={r.storage.backend} />
          <Divider style={{ margin: 0 }} />
          <Row label="Location" value={r.storage.location} />
          <Divider style={{ margin: 0 }} />
          <Row label="Audit log" value={r.storage.audit} />
        </div>
      </Section>

      <Modal visible={restart !== null} title={restart === 'waiting' ? 'Restarting the Gateway' : 'Restart the Gateway?'}
        onCancel={() => restart === 'ask' && setRestart(null)} closable={restart === 'ask'} maskClosable={restart === 'ask'}
        style={{ width: 444, maxWidth: 'calc(100vw - 32px)' }}
        footer={restart === 'ask' ? (
          <>
            <Button type="secondary" onClick={() => setRestart(null)}>Cancel</Button>
            <Button type="primary" onClick={restartNow}>Restart</Button>
          </>
        ) : null}>
        {restart === 'waiting' ? (
          <div style={{ display: 'flex', gap: 16, alignItems: 'center' }}>
            <Spin size={20} />
            <Typography.Text type="secondary">Waiting for it to come back.</Typography.Text>
          </div>
        ) : (
          <Typography.Text type="secondary">Agents get errors for a few seconds while it restarts.</Typography.Text>
        )}
      </Modal>
      {element}
    </Page>
  );
}

function Section({ title, text, icon, children }: { title: string; text: string; icon: ReactNode; children: ReactNode }) {
  return (
    <Card bordered bodyStyle={{ padding: 0 }}>
      <div style={{ display: 'flex', gap: 16, padding: '24px 24px 16px', alignItems: 'flex-start' }}>
        <IconTile size={40}>{icon}</IconTile>
        <div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.5, color: 'var(--color-text-1)' }}>{title}</h2>
          <Typography.Text type="secondary">{text}</Typography.Text>
        </div>
      </div>
      <Divider style={{ margin: 0 }} />
      <div style={{ padding: 24 }}>{children}</div>
    </Card>
  );
}

function Grid2({ children }: { children: ReactNode }) {
  return (
    <Form layout="vertical" onSubmit={() => undefined}>
      <Grid.Row gutter={[20, 20]} align="start">
        {Children.toArray(children).filter(isValidElement).map((child) => (
          <Grid.Col key={child.key} xs={24} md={12}>{child}</Grid.Col>
        ))}
      </Grid.Row>
    </Form>
  );
}

function Field({ label, optional, help, error, children }: {
  label: string; optional?: boolean; help: string; error?: string; children: ReactNode;
}) {
  return (
    <Form.Item style={{ marginBottom: 0 }} validateStatus={error ? 'error' : undefined} help={error}
      extra={error ? undefined : help}
      label={<>{label}{optional && <span style={{ color: 'var(--color-text-3)', fontWeight: 400 }}> (optional)</span>}</>}>
      {children}
    </Form.Item>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, padding: '12px 0', justifyContent: 'space-between' }}>
      <span style={{ fontSize: 14, fontWeight: 500, color: 'var(--color-text-1)' }}>{label}</span>
      <span style={{ fontSize: 14, fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace', wordBreak: 'break-all',
        color: 'var(--color-text-1)' }}>{value}</span>
    </div>
  );
}
