// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { ActionIcon, Anchor, Card, Group, SegmentedControl, SimpleGrid, Skeleton, Stack, Table, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { ArrowDown, ArrowUp, ChevronRight, RefreshCw } from '../icons';
import { type ReactNode, useMemo, useState } from 'react';
import { type AuditRecord, type Status, useApi, useLive } from '../api';
import { ErrorBlock, Page, TimeAgo, useGo } from '../ui';
import { Donut, Legend, Sparkline, StackedBars } from '../ui/charts';
import { OUTCOME_TONE, outcome } from '../ui/outcome';

const LIMIT = 1000;
const HOUR = 3_600_000;
const RANGES = [
  { id: '1h', label: '1h', name: 'hour', ms: HOUR, buckets: 12 },
  { id: '24h', label: '24h', name: '24 hours', ms: 24 * HOUR, buckets: 24 },
  { id: '7d', label: '7d', name: '7 days', ms: 168 * HOUR, buckets: 28 },
];
const OP_COLORS = ['--cx-chart-1', '--cx-chart-2', '--cx-chart-3', '--cx-chart-4', '--cx-chart-5'];
const OUTCOME_COLORS = { Succeeded: '--cx-success', Denied: '--cx-warning', Failed: '--cx-danger' } as const;

type Range = (typeof RANGES)[number];
interface Metric { total: number; previous: number; spark: number[] }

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
    const spark = Array.from({ length: range.buckets }, (_, b) => count(current.filter((r) => slot(r) === b)));
    return { total: count(current), previous: count(before), spark };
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
  const outcomes = { Succeeded: 0, Denied: 0, Failed: 0 };
  current.forEach((r) => {
    agents.set(r.agent, (agents.get(r.agent) ?? 0) + 1);
    r.spaces.forEach((s) => spaces.set(s, (spaces.get(s) ?? 0) + 1));
    outcomes[outcome(r)] += 1;
  });
  const oldest = records.length ? Math.min(...times) : now;
  return {
    requests: metric(() => true), denied: metric((r) => outcome(r) === 'Denied'), failed: metric((r) => outcome(r) === 'Failed'),
    agents: metric(() => true, (r) => r.agent), series: names.map((name, i) => ({ name, color: OP_COLORS[i] })), buckets,
    topAgents: top(agents, 5), topSpaces: top(spaces, 5), outcomes, empty: current.length === 0,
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
      <SimpleGrid cols={{ base: 1, xs: 2, lg: 4 }} spacing="md">
        <Kpi label="Requests" failed={!!audit.error} metric={stats?.requests} range={range} color="--cx-chart-1" covered={stats?.covered} />
        <Kpi label="Denied" failed={!!audit.error} metric={stats?.denied} range={range} color="--cx-warning" covered={stats?.covered} worse />
        <Kpi label="Failed" failed={!!audit.error} metric={stats?.failed} range={range} color="--cx-danger" covered={stats?.covered} worse />
        <Kpi label="Active agents" failed={!!audit.error} metric={stats?.agents} range={range} color="--cx-chart-2" covered={stats?.covered} />
      </SimpleGrid>

      <SimpleGrid cols={{ base: 1, lg: 3 }} spacing="md">
        <Panel title="Requests" aside={stats && !stats.empty && <Legend series={stats.series} />} span={2}>
          {!stats ? <Skeleton height={240} /> : stats.empty ? <Quiet text={`No requests in the last ${range.name}.`} />
            : <StackedBars title={`Requests over the last ${range.name}, by operation`} buckets={stats.buckets} series={stats.series} />}
        </Panel>
        <Panel title="Outcomes">
          {!stats ? <Skeleton height={240} /> : stats.empty ? <Quiet text="Nothing to compare yet." /> : (
            <Donut title="Requests by outcome"
              center={<><b style={{ fontSize: 18 }}>{stats.requests.total.toLocaleString()}</b><div className="muted">requests</div></>}
              slices={(Object.keys(OUTCOME_COLORS) as (keyof typeof OUTCOME_COLORS)[]).map((name) => (
                { name: name === 'Succeeded' ? 'Allowed' : name, value: stats.outcomes[name], color: OUTCOME_COLORS[name] }))} />
          )}
        </Panel>
        <Panel title="Top agents">
          {!stats ? <Skeleton height={140} /> : <TopTable name="Agent" items={stats.topAgents} empty="No agents yet." />}
        </Panel>
        <Panel title="Top spaces">
          {!stats ? <Skeleton height={140} /> : (
            <TopTable name="Space" items={stats.topSpaces} empty="No space searched yet." onOpen={(name) => go('spaces', name)} />
          )}
        </Panel>
        <Panel title="Spaces" aside={<Anchor size="xs" onClick={() => go('spaces')}>View all</Anchor>}>
          {status.error ? <Text size="sm" c="red">{status.error}</Text> : status.loading ? <Skeleton height={140} />
            : spaces.length === 0 ? <Quiet text="No spaces yet." /> : (
              <Stack gap={2} mx={-8}>
                {spaces.slice(0, 5).map((space) => (
                  <Row key={space.space_id} title={space.name ?? space.space_id} meta={`${space.document_count} ${space.document_count === 1 ? 'doc' : 'docs'}`}
                    onClick={() => go('spaces', space.space_id)} />
                ))}
              </Stack>
            )}
        </Panel>
      </SimpleGrid>
      {stats && !stats.covered && (
        <Text size="xs" c="dimmed">Based on the latest {LIMIT.toLocaleString()} audit events, so earlier periods are partial.</Text>
      )}

      <Panel title="Recent activity" aside={<Anchor size="xs" onClick={() => go('audit')}>Audit log</Anchor>}>
        {audit.loading && !records ? <Skeleton height={160} /> : !records?.length ? <Quiet text="Nothing has happened yet." /> : (
          <Stack gap={0}>
            {records.slice(0, 6).map((r) => (
              <Group key={r.request_id} gap="md" py={10} wrap="nowrap" style={{ borderTop: '1px solid var(--app-border)' }}>
                <i className={`dot tone-${OUTCOME_TONE[outcome(r)]}`} aria-hidden="true" />
                <Text size="sm" style={{ flex: 1, minWidth: 0 }} truncate>
                  <b style={{ fontWeight: 500 }}>{r.agent}</b> <span style={{ color: 'var(--app-muted)' }}>called</span>{' '}
                  <span className="mono">{r.op}</span>
                  {r.spaces.length > 0 && <span style={{ color: 'var(--app-muted)' }}> on {r.spaces.join(', ')}</span>}
                  {r.error && <span style={{ color: 'var(--app-muted)' }}> · {r.error.replaceAll('_', ' ')}</span>}
                </Text>
                <Text size="xs" c="dimmed" style={{ flexShrink: 0 }}><TimeAgo iso={r.ts} /></Text>
              </Group>
            ))}
          </Stack>
        )}
      </Panel>
    </Page>
  );
}

function TopTable({ name, items, empty, onOpen }: {
  name: string; items: { name: string; value: number }[]; empty: string; onOpen?: (name: string) => void;
}) {
  if (items.length === 0) return <Quiet text={empty} />;
  return (
    <Table verticalSpacing={8} horizontalSpacing={0}>
      <Table.Thead>
        <Table.Tr><Table.Th>{name}</Table.Th><Table.Th ta="right">Requests</Table.Th></Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {items.map((item) => (
          <Table.Tr key={item.name}>
            <Table.Td>{onOpen ? <Anchor size="sm" onClick={() => onOpen(item.name)}>{item.name}</Anchor> : item.name}</Table.Td>
            <Table.Td ta="right" className="tabular">{item.value.toLocaleString()}</Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

function Quiet({ text }: { text: string }) {
  return <Text size="sm" c="dimmed" ta="center" py={40}>{text}</Text>;
}

function Panel({ title, aside, children, span }: { title: string; aside?: ReactNode; children: ReactNode; span?: number }) {
  return (
    <Card style={span ? { gridColumn: `span ${span}` } : undefined} className="panel">
      <Group justify="space-between" mb="md" gap="sm">
        <Text size="sm" fw={600}>{title}</Text>
        {aside}
      </Group>
      {children}
    </Card>
  );
}

function Kpi({ label, metric, range, color, worse, covered, failed }: {
  label: string; metric?: Metric; range: Range; color: string; worse?: boolean; covered?: boolean; failed?: boolean;
}) {
  const change = metric && covered && metric.previous > 0 ? (metric.total - metric.previous) / metric.previous : null;
  const tone = change === null || change === 0 ? 'neutral' : worse ? (change > 0 ? 'danger' : 'success') : 'neutral';
  return (
    <Card padding="md">
      <Text size="xs" c="dimmed">{label}</Text>
      <Group gap={8} align="baseline" mt={4}>
        {metric ? <span className="stat-value" style={{ marginTop: 0 }}>{metric.total.toLocaleString()}</span>
          : failed ? <span className="stat-value" style={{ marginTop: 0 }}>—</span> : <Skeleton height={26} width={56} />}
        {change !== null && (
          <Tooltip label={`vs previous ${range.name}`}>
            <span className={`delta tone-${tone}`}>
              {change >= 0 ? <ArrowUp size={11} /> : <ArrowDown size={11} />}{Math.abs(Math.round(change * 100))}%
            </span>
          </Tooltip>
        )}
      </Group>
      {metric ? <Sparkline title={`${label}, last ${range.name}: ${metric.spark.join(', ')}`} values={metric.spark} color={color} />
        : !failed && <Skeleton height={32} mt={8} />}
    </Card>
  );
}

function Row({ title, meta, onClick }: { title: string; meta: string; onClick: () => void }) {
  return (
    <UnstyledButton onClick={onClick} className="list-row">
      <Text size="sm" truncate style={{ flex: 1 }}>{title}</Text>
      <Text size="xs" c="dimmed">{meta}</Text>
      <ChevronRight size={14} style={{ color: 'var(--app-muted)' }} />
    </UnstyledButton>
  );
}
