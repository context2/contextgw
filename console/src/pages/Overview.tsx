// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Card, Divider, Grid, Radio, Skeleton, Tooltip, Typography } from '@arco-design/web-react';
import { ArrowDown, ArrowUp, ArrowRight, Boxes, Database, Gauge, RefreshCw, ScrollText, ShieldCheck, Store } from '../icons';
import { type CSSProperties, type ReactNode, useMemo, useState } from 'react';
import { type AuditRecord, type Guardrails, type Modules, type Status, useApi, useLive } from '../api';
import { IconTile, ACCENT, tint, Accent, Page, TimeAgo, useGo } from '../ui';
import { BarList, Donut, Legend, Sparkline, StackedBars } from '../ui/charts';
import { outcome } from '../ui/outcome';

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
    ? { month: 'short', day: 'numeric', hour: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
  const buckets = Array.from({ length: range.buckets }, (_, b) => ({
    label: label(b),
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
  const guardrails = useApi<Guardrails>('/admin/console/guardrails');
  const modules = useApi<Modules>('/admin/console/modules');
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
    <Page title="Overview" icon={<Gauge size={22} />}
      description="How agents are using this gateway: requests, outcomes and the agents and spaces behind them."
      actions={
        <>
          <Radio.Group type="button" className="cx-range" value={rangeId} aria-label="Time range" onChange={setRangeId}>
            {RANGES.map((r) => <Radio key={r.id} value={r.id}>{r.label}</Radio>)}
          </Radio.Group>
          <Tooltip content="Refresh">
            <Button type="secondary" aria-label="Refresh" icon={<RefreshCw size={16} />}
              onClick={() => { audit.refresh(); status.refresh(); }} />
          </Tooltip>
        </>
      }>
      {audit.error && <Alert type="error" content={audit.error} />}
      <div className="cx-kpis">
        <Kpi label="Requests" metric={stats?.requests} range={range} color="--cx-chart-2" covered={stats?.covered} />
        <Kpi label="Denied" metric={stats?.denied} range={range} color="--cx-warning" covered={stats?.covered} worse="up" />
        <Kpi label="Failed" metric={stats?.failed} range={range} color="--cx-danger" covered={stats?.covered} worse="up" />
        <Kpi label="Active agents" metric={stats?.agents} range={range} color="--cx-chart-3" covered={stats?.covered} />
      </div>

      <Grid.Row gutter={[16, 16]}>
        <Grid.Col xs={24} xl={16}>
          <Panel title="Requests over time" aside={stats && <Legend series={stats.series} />}>
            {!stats ? <Skeleton animation text={{ rows: 6 }} /> : stats.empty ? <Quiet text={`No requests in the last ${range.name}.`} />
              : <StackedBars title={`Requests over the last ${range.name}, by operation`} buckets={stats.buckets} series={stats.series} />}
          </Panel>
        </Grid.Col>
        <Grid.Col xs={24} xl={8}>
          <Panel title="Allowed and denied">
            {!stats ? <Skeleton animation text={{ rows: 6 }} /> : stats.empty ? <Quiet text="Nothing to compare yet." /> : (
              <Donut title="Requests by outcome" center={<><b style={{ fontSize: 20 }}>{stats.requests.total.toLocaleString()}</b><div className="cx-muted">requests</div></>}
                slices={(Object.keys(OUTCOME_COLORS) as (keyof typeof OUTCOME_COLORS)[]).map((name) => (
                  { name: name === 'Succeeded' ? 'Allowed' : name, value: stats.outcomes[name], color: OUTCOME_COLORS[name] }))} />
            )}
          </Panel>
        </Grid.Col>
        <Grid.Col xs={24} lg={12}>
          <Panel title="Top agents">
            {!stats ? <Skeleton animation text={{ rows: 4 }} /> : <BarList items={stats.topAgents} color="--cx-chart-2" empty="No agents called the gateway." />}
          </Panel>
        </Grid.Col>
        <Grid.Col xs={24} lg={12}>
          <Panel title="Top spaces">
            {!stats ? <Skeleton animation text={{ rows: 4 }} /> : (
              <BarList items={stats.topSpaces} color="--cx-chart-3" empty="No space was searched." onOpen={(name) => go('spaces', name)} />
            )}
          </Panel>
        </Grid.Col>
      </Grid.Row>
      {stats && !stats.covered && (
        <span className="cx-muted">Based on the latest {LIMIT.toLocaleString()} audit events, so earlier periods are partial and changes are hidden.</span>
      )}

      <Card bordered bodyStyle={{ padding: 8 }}>
        <div className="cx-kpis" style={{ gap: 0 }}>
          <Shortcut icon={<Database size={20} />} label="Spaces" count={status.data?.spaces.length} onClick={() => go('spaces')} />
          <Shortcut icon={<ShieldCheck size={20} />} label="Guardrails" count={guardrails.data?.active.length} onClick={() => go('guardrails')} />
          <Shortcut icon={<Boxes size={20} />} label="Modules installed" count={modules.data?.extras.filter((x) => x.installed).length}
            onClick={() => go('marketplace', 'modules')} />
          <Shortcut icon={<Store size={20} />} label="Marketplace parts" count={modules.data?.modules.length} onClick={() => go('marketplace')} />
        </div>
      </Card>

      <Grid.Row gutter={[16, 16]}>
        <Grid.Col xs={24} lg={12}>
          <ListCard title="Spaces" count={status.data?.spaces.length} loading={status.loading} error={status.error}
            empty="No spaces are configured." footer="All Spaces" onFooter={() => go('spaces')}>
            {spaces.slice(0, 4).map((space) => (
              <Row key={space.space_id} icon={<Database size={20} />} title={space.name ?? space.space_id}
                subtitle={`${space.document_count} documents`} time={space.last_sync?.synced_at}
                onClick={() => go('spaces', space.space_id)} />
            ))}
          </ListCard>
        </Grid.Col>
        <Grid.Col xs={24} lg={12}>
          <ListCard title="Recent Activity" loading={audit.loading && !records} error={audit.error}
            empty="Nothing has happened yet." footer="Audit Log" onFooter={() => go('audit')}>
            {(records ?? []).slice(0, 5).map((record) => (
              <Row key={record.request_id} icon={<ScrollText size={20} />}
                title={`${record.agent} called ${record.op}`}
                subtitle={record.error ? `Failed with ${record.error.replaceAll("_", " ")}` : record.spaces.join(', ') || 'No spaces touched'}
                time={record.ts} />
            ))}
          </ListCard>
        </Grid.Col>
      </Grid.Row>
    </Page>
  );
}

function Quiet({ text }: { text: string }) {
  return <div style={{ padding: '48px 0', textAlign: 'center' }}><span className="cx-muted" style={{ fontSize: 14 }}>{text}</span></div>;
}

function Panel({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <Card bordered style={{ height: '100%' }}>
      <div className="cx-card-title"><h2>{title}</h2>{aside}</div>
      {children}
    </Card>
  );
}

function Kpi({ label, metric, range, color, worse, covered }: {
  label: string; metric?: Metric; range: Range; color: string; worse?: 'up'; covered?: boolean;
}) {
  const change = metric && covered && metric.previous > 0 ? (metric.total - metric.previous) / metric.previous : null;
  const tone = change === null || change === 0 || !worse ? 'neutral' : change > 0 ? 'danger' : 'success';
  return (
    <Card bordered>
      <div className="cx-kpi">
        <span className="cx-kpi-label">{label}</span>
        <span className="cx-kpi-value">{metric ? metric.total.toLocaleString() : '—'}</span>
        <span className="cx-kpi-foot">
          {change !== null && (
            <span className={`cx-delta cx-tone-${tone}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 2 }}>
              {change >= 0 ? <ArrowUp size={12} /> : <ArrowDown size={12} />}{Math.abs(Math.round(change * 100))}%
            </span>
          )}
          <span>{change === null && metric && metric.total > 0 && covered ? 'New this period' : `vs previous ${range.name}`}</span>
        </span>
        {metric && <Sparkline title={`${label}, last ${range.name}: ${metric.spark.join(', ')}`} values={metric.spark} color={color} />}
      </div>
    </Card>
  );
}

function Shortcut({ icon, label, count, onClick }: { icon: ReactNode; label: string; count?: number; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="cx-shortcut">
      <IconTile>{icon}</IconTile>
      <span style={{ flex: 1, textAlign: 'left' }}>{label}</span>
      <b style={{ fontSize: 18 }}>{count === undefined ? '—' : count}</b>
    </button>
  );
}

const cardStyle: CSSProperties = { display: 'flex', flexDirection: 'column', height: '100%' };
const cardBody: CSSProperties = { padding: 0, display: 'flex', flexDirection: 'column', flex: 1 };

function ListCard(props: {
  title: string; count?: number; loading: boolean; error?: string; empty: string; footer: string; onFooter: () => void;
  children: ReactNode[];
}) {
  return (
    <Card bordered style={{ ...cardStyle, minHeight: 360 }} bodyStyle={cardBody}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 20px' }}>
        <Typography.Title heading={5} style={{ margin: 0, fontWeight: 600 }}>{props.title}</Typography.Title>
        {props.count !== undefined && (
          <>
            <Divider type="vertical" style={{ margin: 0 }} />
            <Typography.Text type="secondary">{props.count}</Typography.Text>
          </>
        )}
      </div>
      <Divider style={{ margin: 0 }} />
      {props.error ? (
        <div style={{ padding: 16 }}><Alert type="error" content={props.error} /></div>
      ) : props.loading ? (
        <div style={{ padding: 20 }}><Skeleton animation text={{ rows: 3, width: '100%' }} /></div>
      ) : props.children.length === 0 ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '48px 0', flex: 1 }}>
          <Typography.Text type="secondary" style={{ fontSize: 14 }}>{props.empty}</Typography.Text>
        </div>
      ) : (
        props.children
      )}
      <div style={{ marginTop: 'auto' }}>
        <Footer label={props.footer} onClick={props.onFooter} end />
      </div>
    </Card>
  );
}

function Row(props: {
  icon: ReactNode; title: string; subtitle: string; time?: string | null; onClick?: () => void;
}) {
  const [hover, setHover] = useState(false);
  const content = (
    <>
      <IconTile>{props.icon}</IconTile>
      <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
        <Typography.Text bold ellipsis style={{ display: 'block', margin: 0 }}>{props.title}</Typography.Text>
        <Typography.Text type="secondary" ellipsis style={{ display: 'block', fontSize: 12, margin: 0 }}>{props.subtitle}</Typography.Text>
      </div>
      <div style={{ color: 'var(--color-text-2)', flexShrink: 0 }}>
        <TimeAgo iso={props.time} />
      </div>
    </>
  );
  const style: CSSProperties = { display: 'flex', alignItems: 'center', gap: 16, padding: '12px 20px', width: '100%', boxSizing: 'border-box' };
  return props.onClick ? (
    <button type="button" onClick={props.onClick} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
      style={{ ...style, justifyContent: 'flex-start', border: 0, font: 'inherit', color: 'inherit', cursor: 'pointer',
        background: hover ? 'var(--color-fill-2)' : 'transparent' }}>
      {content}
    </button>
  ) : <div style={style}>{content}</div>;
}

function Footer({ label, onClick, end }: { label: string; onClick: () => void; end?: boolean }) {
  const [hover, setHover] = useState(false);
  return (
    <>
      <Divider style={{ margin: 0 }} />
      <button type="button" onClick={onClick} onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}
        style={{
          display: 'flex', alignItems: 'center', gap: 8, justifyContent: end ? 'flex-end' : 'space-between',
          padding: '12px 20px', width: '100%', boxSizing: 'border-box', border: 0, background: hover ? tint(0.06) : 'transparent',
          color: ACCENT, cursor: 'pointer', font: 'inherit', fontWeight: 500,
        }}>
        <span>{label}</span>
        <Accent><ArrowRight size={16} /></Accent>
      </button>
    </>
  );
}
