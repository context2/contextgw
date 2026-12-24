// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Group, SegmentedControl, Text, Tooltip } from '@mantine/core';
import { ArrowDown, ArrowUp } from '../icons';
import { useMemo, useState } from 'react';
import { type AuditRecord, session, useApi, useLive } from '../api';
import { ErrorBlock, Page, Quiet, Section, useGo } from '../ui';
import { PlanStats, Upgrade, type Usage } from '../ui/PlanUsage';
import { Stat, StatGrid, StatRow } from '../ui/Stat';
import { type SkillList, SKILLS } from './skills/types';
import { StackedBars } from '../ui/charts';
import { outcome } from '../ui/outcome';
import { Loading } from '../ui/Loading';
import { GettingStarted } from '../ui/GettingStarted';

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
    empty: current.length === 0, operations: top(ops, 6),
    covered: records.length < LIMIT || oldest <= start - range.ms,
  };
}

interface Attention { key: string; text: string; page: string; id?: string; action: string }

export default function Overview() {
  const audit = useApi<{ records: AuditRecord[] }>(`/admin/audit?limit=${LIMIT}`);
  const saas = session.saas() && !!session.claims().org;
  const usage = useApi<Usage>(saas ? '/admin/console/usage' : null);
  const skills = useApi<SkillList>(saas ? SKILLS : null);  // a plan without skills answers with an error, which hides the tile
  const [rangeId, setRangeId] = useState('24h');
  const range = RANGES.find((r) => r.id === rangeId)!;
  const go = useGo();
  useLive(() => {
    audit.refresh();
  });
  const records = audit.data?.records;
  const stats = useMemo(() => (records ? analyse(records, range, Date.now()) : null), [records, range]);
  const figure = (key: string) => usage.data?.stats.find((f) => f.key === key);
  const searches = figure('searches_per_day');
  const held = skills.data?.skills ?? [];
  const heldBack = held.filter((s) => s.quarantined > 0);
  const warned = held.filter((s) => s.quarantined === 0 && s.verdict === 'warn');
  const plural = (n: number, one: string, many: string) => (n === 1 ? one : many);
  // One line for each kind of problem, the most serious first
  const attention: Attention[] = [
    ...(heldBack.length ? [{ key: 'held', page: 'skills', id: heldBack.length === 1 ? heldBack[0].name : undefined, action: 'Review',
      text: heldBack.length === 1 ? `${heldBack[0].name} has a version held back by a security check.`
        : `${heldBack.length} skills have versions held back by a security check.` }] : []),
    ...(warned.length ? [{ key: 'warn', page: 'skills', id: warned.length === 1 ? warned[0].name : undefined, action: 'Review',
      text: `${warned.length} ${plural(warned.length, 'skill has', 'skills have')} open security warnings.` }] : []),
    ...(stats && stats.denied.total >= 5 && stats.denied.total > stats.denied.previous * 1.5
      ? [{ key: 'denied', page: 'audit', action: 'Open Audit Log', text: `Denied calls rose to ${stats.denied.total} in the last ${range.name}.` }] : []),
  ].slice(0, 4);
  const skillCap = skills.data?.limits;

  return (
    <Page title="Overview" description="Traffic and outcomes through the gateway." jump={false}
      actions={
        <Group gap={8}>
          <SegmentedControl value={rangeId} onChange={setRangeId} aria-label="Time range"
            data={RANGES.map((r) => ({ value: r.id, label: r.label }))} />
        </Group>
      }>
      {audit.error && <ErrorBlock error={audit.error} />}
      <GettingStarted records={records} />
      <StatGrid columns={searches ? 5 : 4}>
        {([
          ['Requests', 'Every call in this period, denied ones too.', stats?.requests, false, 'audit'],
          ['Denied', 'Calls refused for access or limits.', stats?.denied, true, 'audit'],
          ['Failed', 'Calls that ended in an error.', stats?.failed, true, 'audit'],
          ['Active agents', 'Different agents that called.', stats?.agents, false, 'agents'],
        ] as const).map(([label, hint, metric, worse]) => (
          <Stat key={label} label={label} hint={hint}
            used={metric ? metric.total : audit.error ? '\u2014' : '...'}
            extra={metric && stats?.covered && <Change metric={metric} range={range} worse={worse} />} />
        ))}
        {searches && <Stat label="Searches today" used={searches.used ?? 0} cap={searches.limit} unlimited={searches.limit === null} />}
      </StatGrid>

      <div className="overview-grid">
        <div>
          <Section title="Requests over time" description={`Calls in the last ${range.name}, by operation.`}>
            {!stats ? <Loading compact /> : stats.empty ? <Quiet text={`No requests in the last ${range.name}.`} />
              : (
                <>
                  <StackedBars title={`Requests over the last ${range.name}, by operation`} buckets={stats.buckets} series={stats.series} height={300} />
                  <table className="sr-only">
                    <caption>Requests over the last {range.name}</caption>
                    <thead><tr><th scope="col">Time</th><th scope="col">Requests</th></tr></thead>
                    <tbody>{stats.buckets.map((b, i) => <tr key={i}><td>{b.label}</td><td>{b.values.reduce((n, v) => n + v, 0)}</td></tr>)}</tbody>
                  </table>
                </>
              )}
          </Section>
          <Section title="Requests by operation" description="The busiest calls in this period."
            actions={session.can('audit:read') ? <Anchor component="button" type="button" size="sm" onClick={() => go('audit')}>Audit Log</Anchor> : undefined}>
            {!stats ? <Loading compact /> : stats.operations.length === 0 ? <Quiet text="Nothing to list yet." /> : (
              <div>
                {stats.operations.map((o) => (
                  <div key={o.name} className="op-row">
                    <Text size="sm" className="mono">{o.name}</Text>
                    <Text size="sm" className="tabular">{o.value.toLocaleString()}
                      <Text span size="sm" c="dimmed">{`  ${Math.round((o.value / Math.max(1, stats.requests.total)) * 100)}%`}</Text></Text>
                  </div>
                ))}
              </div>
            )}
          </Section>
        </div>
        <div>
          {attention.length > 0 && (
            <Section title="Needs attention" description="Things to look at today.">
              {attention.map((a) => (
                <div key={a.key} className="attention-row">
                  <Text size="sm">{a.text}</Text>
                  <Anchor component="button" type="button" size="sm" fw={600} style={{ whiteSpace: 'nowrap' }} onClick={() => go(a.page, a.id)}>{a.action}</Anchor>
                </div>
              ))}
            </Section>
          )}
          {saas && (
            <Section title="Plan usage" description={usage.data ? `Plan ${usage.data.plan}.` : 'What your plan allows.'}
              actions={usage.data ? <Upgrade usage={usage.data} /> : undefined}>
              {usage.error ? <ErrorBlock error={usage.error} onRetry={usage.reload} /> : !usage.data ? <Loading compact /> : (
                <PlanStats usage={usage.data} extra={skillCap && (
                  <>
                    {skillCap.skills && <StatRow label="Skills" used={skillCap.skills.used} cap={skillCap.skills.cap} unlimited={!skillCap.skills.cap} />}
                    {skillCap.skill_bytes && (
                      <StatRow label="Skill storage, MB" used={mb(skillCap.skill_bytes.used)} cap={skillCap.skill_bytes.cap ? mb(skillCap.skill_bytes.cap) : null}
                        unlimited={!skillCap.skill_bytes.cap} />
                    )}
                  </>
                )} />
              )}
            </Section>
          )}
          {saas && skills.data && (
            <Section title="Skills" description="Instructions your agents can load."
              actions={<Anchor component="button" type="button" size="sm" onClick={() => go('skills')}>Open Skills</Anchor>}>
              <StatGrid flat>
                <Stat label="Skills" used={held.length} />
                <Stat label="Versions" used={held.reduce((n, s) => n + s.versions, 0)} />
                <Stat label="Held back" used={held.reduce((n, s) => n + s.quarantined, 0)} />
              </StatGrid>
            </Section>
          )}
        </div>
      </div>
      {stats && !stats.covered && (
        <Text size="xs" c="dimmed">Based on the latest {LIMIT.toLocaleString()} audit events, so earlier periods are partial.</Text>
      )}
    </Page>
  );
}

const mb = (bytes: number) => Math.round(bytes / 100_000) / 10;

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
