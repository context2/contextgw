// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { ActionIcon, Anchor, Card, Group, SegmentedControl, SimpleGrid, Skeleton, Stack, Text, Tooltip } from '@mantine/core';
import { ArrowDown, ArrowUp, RefreshCw } from '../icons';
import { type ReactNode, useMemo, useState } from 'react';
import { type AuditRecord, type Status, useApi, useLive } from '../api';
import { ErrorBlock, Page, Summary, TimeAgo, useGo } from '../ui';
import { Legend, StackedBars } from '../ui/charts';
import { Orb } from '../ui/Orb';
import { OUTCOME_TONE, outcome } from '../ui/outcome';
import { TrafficMap } from '../ui/TrafficMap';

const LIMIT = 1000;
const HOUR = 3_600_000;
const RANGES = [
  { id: '1h', label: '1h', name: 'hour', ms: HOUR, buckets: 12 },
  { id: '24h', label: '24h', name: '24 hours', ms: 24 * HOUR, buckets: 24 },
  { id: '7d', label: '7d', name: '7 days', ms: 168 * HOUR, buckets: 28 },
];
const OP_COLORS = ['--cx-chart-1', '--cx-chart-2', '--cx-chart-3', '--cx-chart-4', '--cx-chart-5'];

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
  const named = top(ops, 4).map((o) => o.name);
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
  const agents = new Map<string, number>();
  const spaces = new Map<string, number>();
  current.forEach((r) => {
    agents.set(r.agent, (agents.get(r.agent) ?? 0) + 1);
    r.spaces.forEach((s) => spaces.set(s, (spaces.get(s) ?? 0) + 1));
  });
  const oldest = records.length ? Math.min(...times) : now;
  return {
    requests: metric(() => true), denied: metric((r) => outcome(r) === 'Denied'), failed: metric((r) => outcome(r) === 'Failed'),
    agents: metric(() => true, (r) => r.agent), series: names.map((name, i) => ({ name, color: OP_COLORS[i] })), buckets,
    topAgents: top(agents, 5), spaceCounts: spaces, empty: current.length === 0,
    covered: records.length < LIMIT || oldest <= start - range.ms,
  };
}

export default function Overview() {
  const status = useApi<Status>('/admin/status');
  const audit = useApi<{ records: AuditRecord[] }>(`/admin/audit?limit=${LIMIT}`);
  const [rangeId, setRangeId] = useState('24h');
  const range = RANGES.find((r) => r.id === rangeId)!;
  const go = useGo();
  useLive(() => {
    status.refresh();
    audit.refresh();
  });
  const spaces = status.data?.spaces ?? [];
  const records = audit.data?.records;
  const stats = useMemo(() => (records ? analyse(records, range, Date.now()) : null), [records, range]);

  return (
    <Page title="Overview" description="Traffic, outcomes and the agents and spaces behind them."
      actions={
        <Group gap={8}>
          <SegmentedControl value={rangeId} onChange={setRangeId} aria-label="Time range"
            data={RANGES.map((r) => ({ value: r.id, label: r.label }))} />
          <Tooltip label="Refresh">
            <ActionIcon variant="default" size="lg" aria-label="Refresh" onClick={() => { audit.refresh(); status.refresh(); }}>
              <RefreshCw size={15} />
            </ActionIcon>
          </Tooltip>
        </Group>
      }>
      {audit.error && <ErrorBlock error={audit.error} />}
      {!stats ? <Skeleton height={300} radius="lg" /> : (
        <TrafficMap onAgent={() => go('agents')} onSpace={(id) => go('spaces', id)}
          agents={stats.topAgents.map((a) => ({ id: a.name, label: a.name, count: a.value }))}
          spaces={spaces.map((sp) => ({ id: sp.space_id, label: sp.name ?? sp.space_id, count: stats.spaceCounts.get(sp.space_id) ?? 0 }))
            .sort((x, y) => y.count - x.count).slice(0, 5)}
          center={<><b>{stats.requests.total.toLocaleString()}</b><span>requests, last {range.name}</span></>} />
      )}
      {status.error && <ErrorBlock error={status.error} />}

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
        <Panel title="Requests by operation" aside={stats && !stats.empty && <Legend series={stats.series} />} span={2}>
          {!stats ? <Skeleton height={240} /> : stats.empty ? <Quiet text={`No requests in the last ${range.name}.`} />
            : <StackedBars title={`Requests over the last ${range.name}, by operation`} buckets={stats.buckets} series={stats.series} />}
        </Panel>
        <Panel title="Recent activity" aside={<Anchor size="xs" onClick={() => go('audit')}>Audit log</Anchor>}>
          {audit.loading && !records ? <Skeleton height={240} /> : !records?.length ? <Quiet text="Nothing has happened yet." /> : (
            <Stack gap={14}>
              {records.slice(0, 5).map((r) => (
                <Group key={r.request_id} gap={10} wrap="nowrap">
                  <Orb name={r.agent} size={30} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Text size="sm" className="mono" truncate>{r.op}</Text>
                    <Text size="xs" c="dimmed" truncate>{r.agent}{r.spaces.length > 0 && ` on ${r.spaces.join(', ')}`} · <TimeAgo iso={r.ts} /></Text>
                  </div>
                  <Tooltip label={outcome(r)}><i className={`dot tone-${OUTCOME_TONE[outcome(r)]}`} aria-label={outcome(r)} /></Tooltip>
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

function Quiet({ text }: { text: string }) {
  return <Text size="sm" c="dimmed" ta="center" py={40}>{text}</Text>;
}

function Panel({ title, aside, children, span }: { title: string; aside?: ReactNode; children: ReactNode; span?: number }) {
  return (
    <Card style={span ? { gridColumn: `span ${span}` } : undefined} className="panel">
      <Group justify="space-between" gap="sm" className="panel-head">
        <Text fw={700}>{title}</Text>
        {aside}
      </Group>
      {children}
    </Card>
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
