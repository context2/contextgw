// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Box, Button, Card, CircularProgress, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle,
  Divider, MenuItem, Skeleton, Stack, TextField, Typography,
} from '@wso2/oxygen-ui';
import { RefreshCw, RotateCcw, SlidersHorizontal } from '@wso2/oxygen-ui-icons-react';
import { type ReactNode, useEffect, useState } from 'react';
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
        {view.error ? <Alert severity="error">{view.error}</Alert> : <Skeleton variant="rounded" height={480} />}
      </Page>
    );
  }
  const r = view.data;
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD({ ...d, [key]: value });
  const num = (key: keyof Draft) => (e: { target: { value: string } }) => set(key, Number(e.target.value) as never);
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
  const field = (key: keyof Draft, label: string, help: string, extra: object = {}) => (
    <TextField label={label} labelPlacement="top" fullWidth type="number" value={d[key] ?? 0} onChange={num(key)}
      error={!!problems[key]} helperText={problems[key] ?? help} {...extra} />
  );

  return (
    <Page title={title} icon={<SlidersHorizontal size={22} />} description={description}
      actions={dirty ? (
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" startIcon={<RotateCcw size={14} />} disabled={saving} onClick={() => setD(draftOf(r))}>Discard</Button>
          <Button variant="contained" disabled={saving || !ready} onClick={save}
            startIcon={saving ? <CircularProgress size={14} color="inherit" /> : undefined}>
            {saving ? 'Saving' : 'Save Changes'}
          </Button>
        </Stack>
      ) : undefined}>
      {r.restart_needed && (
        <Alert severity="warning" action={
          <Button size="small" variant="contained" startIcon={<RefreshCw size={14} />} onClick={() => setRestart('ask')}>Restart Gateway</Button>}>
          The event stream or telemetry endpoint changed. They connect when the gateway starts, so restart it to switch.
        </Alert>
      )}

      <Section title="Results" text="How many passages a search returns, and how long answers are cached.">
        <Grid2>
          {field('max_top_k', 'Maximum Results', 'The most any caller can ask for.', { slotProps: { htmlInput: { min: 1, max: 500 } } })}
          {field('default_top_k', 'Default Results', 'When a caller does not say.', { slotProps: { htmlInput: { min: 1, max: 500 } } })}
          {field('cache_ttl', 'Result Cache (seconds)', '0 turns caching off. Cached per caller, so permissions still hold.', { slotProps: { htmlInput: { min: 0 } } })}
        </Grid2>
      </Section>

      <Section title="Indexing and Ranking" text="How often sources are synced, how keywords are matched, and how much recent content is favoured.">
        <Grid2>
          {field('sync_interval', 'Background Sync (seconds)', '0 turns it off; spaces still sync on changes, webhooks and Sync Now.', { slotProps: { htmlInput: { min: 0 } } })}
          <TextField select label="Keyword Language" labelPlacement="top" fullWidth value={d.analyzer}
            onChange={(e) => set('analyzer', e.target.value)}
            helperText={r.installed.multilingual ? 'How words are stemmed for keyword search. A change re-indexes every space.'
              : 'Install the multilingual module for other languages.'}>
            <MenuItem value="english">English</MenuItem>
            <MenuItem value="simple">Simple · No stemming</MenuItem>
            {LANGUAGES.map((l) => (
              <MenuItem key={l} value={`snowball:${l}`} disabled={!r.installed.multilingual}>{l[0].toUpperCase() + l.slice(1)}</MenuItem>
            ))}
          </TextField>
          {field('freshness_half_life_days', 'Freshness Half-Life (days)', 'How fast the boost for recent content fades. 0 turns it off.', { slotProps: { htmlInput: { min: 0 } } })}
          {field('freshness_weight', 'Freshness Weight', 'How much the boost counts, from 0 to 1.', { slotProps: { htmlInput: { min: 0, max: 1, step: 0.05 } } })}
          {field('versions_keep', 'Versions Kept', 'Per space; labelled snapshots are extra. 0 turns versioning off.', { slotProps: { htmlInput: { min: 0, max: 100 } } })}
        </Grid2>
      </Section>

      <Section title="Memory" text="Who shares an agent's memories, and when they are forgotten.">
        <Grid2>
          <TextField select label="Memory Owner" labelPlacement="top" fullWidth value={d.memory_scope}
            onChange={(e) => set('memory_scope', e.target.value as Draft['memory_scope'])}
            helperText="Whose memories an agent sees when it acts for a user.">
            <MenuItem value="agent">Each agent and user pair</MenuItem>
            <MenuItem value="user">The user, across all of their agents</MenuItem>
          </TextField>
          {field('memory_ttl_days', 'Forget After (days)', 'Memories untouched this long are forgotten. 0 keeps them.', { slotProps: { htmlInput: { min: 0 } } })}
        </Grid2>
      </Section>

      <Section title="Evaluation" text="The golden question set the Quality page scores retrieval against.">
        <Grid2>
          <TextField label="Golden Set" labelPlacement="top" fullWidth optional placeholder="e.g. examples/eval/golden.yaml"
            value={d.golden ?? ''} onChange={(e) => set('golden', e.target.value.trim() || null)}
            helperText={d.golden && d.golden === r.golden && !r.golden_exists ? 'This file does not exist on the gateway host.'
              : 'A YAML file on the gateway host.'} />
        </Grid2>
      </Section>

      <Section title="Events and Telemetry" text="Where document events and the audit stream go, and where traces are exported. Changes take effect after a restart.">
        <Grid2>
          <TextField label="NATS Server" labelPlacement="top" fullWidth optional placeholder="e.g. nats://localhost:4222"
            value={d.nats === 'set' ? '' : d.nats ?? ''} onChange={(e) => set('nats', e.target.value.trim() || null)}
            error={!!problems.nats}
            helperText={problems.nats ?? (d.nats === 'set' ? 'A server is set. Leave this to keep it, or enter another.'
              : r.installed.nats ? 'Empty turns events off.' : 'Install the NATS module to use events.')} />
          <TextField label="OpenTelemetry Collector" labelPlacement="top" fullWidth optional placeholder="e.g. http://otel-collector:4318"
            value={d.otlp_endpoint ?? ''} onChange={(e) => set('otlp_endpoint', e.target.value.trim() || null)}
            error={!!problems.otlp_endpoint} helperText={problems.otlp_endpoint ?? 'Empty turns trace export off.'} />
        </Grid2>
      </Section>

      <Section title="Storage" text="Where spaces and the audit log are kept. Chosen when the gateway is deployed, so it is shown here, not changed.">
        <Stack divider={<Divider />}>
          <Row label="Store" value={r.storage.backend} />
          <Row label="Location" value={r.storage.location} />
          <Row label="Audit log" value={r.storage.audit} />
        </Stack>
      </Section>

      <Dialog open={restart !== null} onClose={() => restart === 'ask' && setRestart(null)} maxWidth="xs" fullWidth>
        <DialogTitle>{restart === 'waiting' ? 'Restarting the Gateway' : 'Restart the Gateway?'}</DialogTitle>
        <DialogContent>
          {restart === 'waiting' ? (
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
              <CircularProgress size={20} />
              <DialogContentText>Waiting for it to come back.</DialogContentText>
            </Stack>
          ) : (
            <DialogContentText>Agents get errors for a few seconds while it restarts.</DialogContentText>
          )}
        </DialogContent>
        {restart === 'ask' && (
          <DialogActions>
            <Button variant="outlined" onClick={() => setRestart(null)}>Cancel</Button>
            <Button variant="contained" onClick={restartNow}>Restart</Button>
          </DialogActions>
        )}
      </Dialog>
      {element}
    </Page>
  );
}

function Section({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <Card variant="outlined">
      <Stack direction="row" spacing={2} sx={{ p: 3, pb: 2, alignItems: 'flex-start' }}>
        <IconTile size={36}><SlidersHorizontal size={18} /></IconTile>
        <Box>
          <Typography variant="h6" component="h2">{title}</Typography>
          <Typography variant="body2" color="text.secondary">{text}</Typography>
        </Box>
      </Stack>
      <Divider />
      <Box sx={{ p: 3 }}>{children}</Box>
    </Card>
  );
}

function Grid2({ children }: { children: ReactNode }) {
  return <Box sx={{ display: 'grid', gap: 2.5, alignItems: 'start', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>{children}</Box>;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ py: 1.5, justifyContent: 'space-between' }}>
      <Typography variant="body2" sx={{ fontWeight: 500 }}>{label}</Typography>
      <Typography variant="body2" sx={{ fontFamily: 'monospace', wordBreak: 'break-all' }}>{value}</Typography>
    </Stack>
  );
}
