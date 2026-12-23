// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Anchor, Group, SegmentedControl, SimpleGrid, Skeleton, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { ArrowDown, ArrowUp, CircleCheck, X } from '../icons';
import { useMemo, useState } from 'react';
import { type AuditRecord, type Status, session, useApi, useLive } from '../api';
import { ErrorBlock, Page, Panel, Quiet, Summary, TimeAgo, useGo } from '../ui';
import { StackedBars } from '../ui/charts';
import { Orb } from '../ui/Orb';
import { OUTCOME_TONE, outcome } from '../ui/outcome';
import { Loading } from '../ui/Loading';

const LIMIT = 1000;
const HOUR = 3_600_000;
const RANGES = [
  { id: '1h', label: '1h', name: 'hour', ms: HOUR, buckets: 12 },
  { id: '24h', label: '24h', name: '24 hours', ms: 24 * HOUR, buckets: 24 },
  { id: '7d', label: '7d', name: '7 days', ms: 168 * HOUR, buckets: 28 },
];
const OP_COLORS = ['--contextgw-chart-1', '--contextgw-chart-2', '--contextgw-chart-3', '--contextgw-chart-4', '--contextgw-chart-5'];

type Range = (typeof RANGES)[number];
interface Metric { total: number; previous: number }

function top(counts: Map<string, number>, n: number) {
  return [...counts].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value || a.name.localeCompare(b.name)).slice(0, n);
}

function analyse(records: AuditRecord[], range: Range, now: number) {
  const start = now - range.ms;
  const size = range.ms / range.buckets;
  const times = records.map((r) => Date.parse(r.ts));
  const current = records.filter((_r, i) => times[i] >= start && times[i] <= now);
  const before = records.filter((_r, i) => times[i] >= start - range.ms && times[i] < start);
  const slot = (r: AuditRecord) => Math.min(range.buckets - 1, Math.floor((Date.parse(r.ts) - start) / size));
  const metric = (keep: (r: AuditRecord) => boolean, distinct?: (r: AuditRecord) => string): Metric => {
    const count = (list: AuditRecord[]) => (distinct ? new Set(list.filter(keep).map(distinct)).size : list.filter(keep).length);
    return { total: count(current), previous: count(before) };
  };
  const ops = new Map<string, number>();
  current.forEach((r) => ops.set(r.op, (ops.get(r.op) ?? 0) + 1));
  const named = top(ops, 4).map((o) => o.name).sort();  // by name, so an operation keeps its colour as counts change
  const names = ops.size > named.length ? [...named, 'Other'] : named;
  const label = (b: number) => new Date(start + b * size).toLocaleString([], range.ms > 24 * HOUR
    ? { month: 'short', day: 'numeric', hour: 'numeric' } : { hour: 'numeric', minute: '2-digit' });
  const tick = (b: number) => {  // a week shows each day once; shorter ranges show times
    const at = new Date(start + b * size);
    if (range.ms <= 24 * HOUR) return at.toLocaleTimeString([], { hour: 'numeric', minute: range.ms <= HOUR ? '2-digit' : undefined });
    const before = new Date(start + (b - 1) * size);
    return b === 0 || at.getDate() !== before.getDate() ? at.toLocaleDateString([], { month: 'short', day: 'numeric' }) : '';
  };
  const buckets = Array.from({ length: range.buckets }, (_, b) => ({
    label: label(b),
    tick: tick(b),
    values: names.map((n) => current.filter((r) => slot(r) === b && (n === 'Other' ? !named.includes(r.op) : r.op === n)).length),
  }));
  const oldest = records.length ? Math.min(...times) : now;
  return {
    requests: metric(() => true), denied: metric((r) => outcome(r) === 'Denied'), failed: metric((r) => outcome(r) === 'Failed'),
    agents: metric(() => true, (r) => r.agent), series: names.map((name, i) => ({ name, color: OP_COLORS[i] })), buckets,
    empty: current.length === 0,
    covered: records.length < LIMIT || oldest <= start - range.ms,
  };
}

const ASKED = ['console_playground_ask', 'console_playground_search', 'my_ask', 'search', 'ask'];
const dismissKey = (org: string) => `contextgw.console.started.${org}`;
const readDismissed = (org: string) => { try { return localStorage.getItem(dismissKey(org)) === '1'; } catch { return false; } };

// A new workspace's first steps, ticked from what the console already knows, until all are done or it is dismissed
function GettingStarted({ records }: { records?: AuditRecord[] }) {
  const tenant = session.tenant();
  const go = useGo();
  const [hidden, setHidden] = useState(() => !tenant || readDismissed(tenant.org_id));
  const status = useApi<Status>(hidden ? null : '/admin/status');
  const tokens = useApi<{ tokens: unknown[] }>(hidden || !session.can('tokens:manage') ? null : '/admin/console/tokens');
  if (hidden || !tenant) return null;
  const spaces = status.data?.spaces ?? [];
  const me = session.claims().sub;
  const steps = [
    { label: 'Create a space', done: spaces.length > 0, page: 'spaces' },
    { label: 'Add documents', done: spaces.some((x) => x.document_count > 0), page: 'spaces' },
    { label: 'Issue a token for an agent', done: (tokens.data?.tokens.length ?? 0) > 0, page: 'connect' },
    { label: 'Ask a question in the Playground', done: !!records?.some((r) => r.agent === me && ASKED.includes(r.op)), page: 'search' },
  ];
  const left = steps.filter((x) => !x.done).length;
  if (status.data && left === 0) return null;
  const dismiss = () => { try { localStorage.setItem(dismissKey(tenant.org_id), '1'); } catch { /* storage may be blocked */ } setHidden(true); };
  return (
    <Panel title="Getting started" aside={(
      <Group gap={8}>
        <Text size="xs" c="dimmed" className="tabular">{steps.length - left} of {steps.length} done</Text>
        <Tooltip label="Dismiss"><ActionIcon variant="subtle" size="sm" aria-label="Dismiss getting started" onClick={dismiss}><X size={14} /></ActionIcon></Tooltip>
      </Group>
    )}>
      {!status.data && !status.error ? <Loading compact /> : (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="sm">
          {steps.map((x) => (
            <UnstyledButton key={x.label} className="choice started-step" data-done={x.done || undefined} onClick={() => go(x.page)}>
              {x.done ? <CircleCheck size={18} className="tone-success" aria-hidden="true" /> : <span className="started-dot" aria-hidden="true" />}
              <Text size="sm" fw={500} td={x.done ? 'line-through' : undefined} c={x.done ? 'dimmed' : undefined}>{x.label}</Text>
              <span className="sr-only">{x.done ? ', done' : ', to do'}</span>
            </UnstyledButton>
          ))}
        </SimpleGrid>
      )}
    </Panel>
  );
}

export default function Overview() {
  const audit = useApi<{ records: AuditRecord[] }>(`/admin/audit?limit=${LIMIT}`);
  const [rangeId, setRangeId] = useState('24h');
  const range = RANGES.find((r) => r.id === rangeId)!;
  const go = useGo();
  useLive(() => {
    audit.refresh();
  });
  const records = audit.data?.records;
  const stats = useMemo(() => (records ? analyse(records, range, Date.now()) : null), [records, range]);

  return (
    <Page title="Overview" description="Traffic and outcomes through the gateway."
      actions={
        <Group gap={8}>
          <SegmentedControl value={rangeId} onChange={setRangeId} aria-label="Time range"
            data={RANGES.map((r) => ({ value: r.id, label: r.label }))} />
        </Group>
      }>
      {audit.error && <ErrorBlock error={audit.error} />}
      <GettingStarted records={records} />
      <Summary items={([
        ['Requests', 'Every call to the gateway in this period, including denied ones.', stats?.requests, false, 'audit'],
        ['Denied', 'Calls refused by identity, grants or limits.', stats?.denied, true, 'audit'],
        ['Failed', 'Calls that ended in an error.', stats?.failed, true, 'audit'],
        ['Active agents', 'Different agents that called in this period.', stats?.agents, false, 'agents'],
      ] as const).map(([label, info, metric, worse, page]) => ({
        label, info, onClick: () => go(page),
        value: metric ? metric.total.toLocaleString() : audit.error ? '—' : <Skeleton height={26} width={40} />,
        extra: metric && stats?.covered && <Change metric={metric} range={range} worse={worse} />,
      }))} />

      <SimpleGrid cols={{ base: 1, lg: 3 }} spacing="md">
        <Panel title="Requests by operation" span={2}>
          {!stats ? <Loading compact /> : stats.empty ? <Quiet text={`No requests in the last ${range.name}.`} />
            : <StackedBars title={`Requests over the last ${range.name}, by operation`} buckets={stats.buckets} series={stats.series} />}
        </Panel>
        <Panel title="Recent activity" aside={<Anchor size="xs" onClick={() => go('audit')}>Audit Log</Anchor>}>
          {audit.loading && !records ? <Loading compact /> : !records?.length ? <Quiet text="Nothing has happened yet." /> : (
            <Stack gap={14} className="panel-fill">
              {records.slice(0, 5).map((r) => (
                <Group key={r.request_id} gap={10} wrap="nowrap">
                  <Orb name={r.agent} size={30} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Text size="sm" className="mono" truncate>{r.op}</Text>
                    <Text size="xs" c="dimmed" truncate>{r.agent}{r.spaces.length > 0 && ` on ${r.spaces.join(', ')}`}, <TimeAgo iso={r.ts} /></Text>
                  </div>
                  <Tooltip label={outcome(r)}><i className={`dot tone-${OUTCOME_TONE[outcome(r)]}`} role="img" aria-label={outcome(r)} /></Tooltip>
                </Group>
              ))}
            </Stack>
          )}
        </Panel>
      </SimpleGrid>
      {stats && !stats.covered && (
        <Text size="xs" c="dimmed">Based on the latest {LIMIT.toLocaleString()} audit events, so earlier periods are partial.</Text>
      )}
    </Page>
  );
}

function Change({ metric, range, worse }: { metric: Metric; range: Range; worse: boolean }) {
  if (metric.previous <= 0) return null;
  const change = (metric.total - metric.previous) / metric.previous;
  const tone = change === 0 || !worse ? 'neutral' : change > 0 ? 'danger' : 'success';
  return (
    <Tooltip label={`vs previous ${range.name}`}>
      <span className={`delta tone-${tone}`}>
        {change >= 0 ? <ArrowUp size={11} /> : <ArrowDown size={11} />}{Math.abs(Math.round(change * 100))}%
      </span>
    </Tooltip>
  );
}
