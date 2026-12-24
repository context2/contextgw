// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { SegmentedControl, Skeleton, Text, Tooltip } from '@mantine/core';
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowRight, ArrowUp } from '../icons';
import { type AuditRecord, session, useApi, useLive } from '../api';
import { ErrorBlock, Page, Summary, useGo } from '../ui';
import { GettingStarted } from '../ui/GettingStarted';
import { RailIcon } from '../ui/RailIcon';
import { outcome } from '../ui/outcome';
import { type SkillList, SKILLS } from './skills/types';

const LIMIT = 1000;
const HOUR = 3_600_000;
const RANGES = [
  { id: '1h', label: '1h', name: 'hour', ms: HOUR },
  { id: '24h', label: '24h', name: '24 hours', ms: 24 * HOUR },
  { id: '7d', label: '7d', name: '7 days', ms: 168 * HOUR },
];

type Range = (typeof RANGES)[number];
interface Metric { total: number; previous: number }

// Counts for the chosen period and the one before it, from the latest audit events
function analyse(records: AuditRecord[], range: Range, now: number) {
  const start = now - range.ms;
  const times = records.map((r) => Date.parse(r.ts));
  const current = records.filter((_r, i) => times[i] >= start && times[i] <= now);
  const before = records.filter((_r, i) => times[i] >= start - range.ms && times[i] < start);
  const metric = (keep: (r: AuditRecord) => boolean, distinct?: (r: AuditRecord) => string): Metric => {
    const count = (list: AuditRecord[]) => (distinct ? new Set(list.filter(keep).map(distinct)).size : list.filter(keep).length);
    return { total: count(current), previous: count(before) };
  };
  const oldest = records.length ? Math.min(...times) : now;
  return {
    requests: metric(() => true), denied: metric((r) => outcome(r) === 'Denied'), failed: metric((r) => outcome(r) === 'Failed'),
    agents: metric(() => true, (r) => r.agent), covered: records.length < LIMIT || oldest <= start - range.ms,
  };
}

const firstName = () => {
  const c = session.claims();
  const raw = (c.name ?? c.email?.split('@')[0] ?? c.sub ?? '').trim().split(/\s+/)[0];
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'there';
};

interface Quick { id: string; title: string; text: string; go: string; icon: string; show: boolean }

export default function Overview() {
  const audit = useApi<{ records: AuditRecord[] }>(`/admin/audit?limit=${LIMIT}`);
  const saas = session.saas() && !!session.claims().org;
  const skills = useApi<SkillList>(saas ? SKILLS : null);  // a plan without skills answers with an error
  const [rangeId, setRangeId] = useState('24h');
  const range = RANGES.find((r) => r.id === rangeId)!;
  const go = useGo();
  useLive(() => { audit.refresh(); });
  const records = audit.data?.records;
  const stats = useMemo(() => (records ? analyse(records, range, Date.now()) : null), [records, range]);
  const hosted = session.saas();
  const hasSkills = !!skills.data;
  const quick: Quick[] = [
    { id: 'spaces', title: 'Spaces', text: 'Documents your agents can search.', go: 'Open spaces', icon: 'spaces', show: session.can('spaces:view') },
    hasSkills
      ? { id: 'skills', title: 'Skills', text: 'Instructions your agents can load.', go: 'Open skills', icon: 'skills', show: true }
      : { id: 'connect', title: 'Connect', text: 'Give an agent access in minutes.', go: 'Connect an agent', icon: 'connect', show: session.can('tokens:issue') },
    { id: 'agents', title: 'Agents', text: 'Who connects and what they do.', go: 'Open agents', icon: 'agents', show: session.can('agents:own') },
    { id: 'guardrails', title: 'Guardrails', text: 'Checks every request, in order.', go: 'Open guardrails', icon: 'guardrails',
      show: session.can('guardrails:view') || hosted },
  ].filter((q) => q.show);

  const traffic = ([
    ['Requests', 'Every call in this period, denied ones too.', stats?.requests, false, 'audit'],
    ['Denied', 'Calls refused for access or limits.', stats?.denied, true, 'audit'],
    ['Failed', 'Calls that ended in an error.', stats?.failed, true, 'audit'],
    ['Active agents', 'Different agents that called.', stats?.agents, false, 'agents'],
  ] as const).map(([label, info, metric, worse, page]) => ({
    label, info, onClick: session.can(page === 'audit' ? 'audit:read' : 'agents:own') ? () => go(page) : undefined,
    value: metric ? metric.total.toLocaleString() : audit.error ? '\u2014' : <Skeleton height={26} width={40} />,
    extra: metric && stats?.covered && <Change metric={metric} range={range} worse={worse} />,
  }));

  return (
    <Page title="Overview" jump={false}
      heading={<span className="greet">Hello, <span className="greet-name">{firstName()}</span></span>}
      description="What do you want to ask today?"
      actions={(
        <SegmentedControl value={rangeId} onChange={setRangeId} aria-label="Time range"
          data={RANGES.map((r) => ({ value: r.id, label: r.label }))} />
      )}>
      {audit.error && <ErrorBlock error={audit.error} />}
      <GettingStarted records={records} />
      <Summary items={traffic} columns={4} />
      {quick.length > 0 && (
        <section aria-labelledby="quick-links">
          <h2 className="quick-title" id="quick-links">Quick links</h2>
          <div className="quick-grid">
            {quick.map((q) => (
              <button key={q.id} type="button" className="quick" onClick={() => go(q.id)}>
                <span className="quick-tile" aria-hidden="true"><RailIcon name={q.icon} size={20} /></span>
                <b>{q.title}</b>
                <span className="quick-text">{q.text}</span>
                <span className="quick-go">{q.go}<ArrowRight size={14} /></span>
              </button>
            ))}
          </div>
        </section>
      )}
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
