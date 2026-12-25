// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ButtonBase } from '@wso2/oxygen-ui';
import { Anchor, Button, Group, SegmentedControl, Text } from '../ui/kit';
import { useState } from 'react';

import { stamp } from '../ui/stamp';

import { useApi } from '../api';
import { type Column, DataTable, ErrorBlock, ListShell, Page, RowCaret, Section, useGo, useListing } from '../ui';
import { type DetailRow, DetailsCard } from '../ui/DetailParts';
import { Loading } from '../ui/Loading';
import { Filter } from '../ui/Filter';
import { IdChip } from '../ui/IdChip';
import { NameAvatar } from '../ui/NameAvatar';
import { StatusBadge } from '../ui/status';

interface TraceSummary {
  trace_id: string;
  name: string;
  start: string;
  duration_ms: number;
  spans: number;
  error: boolean;
  attributes: Record<string, unknown>;
}

interface Span {
  span_id: string;
  parent_id: string | null;
  name: string;
  start: string;
  offset_ms: number;
  duration_ms: number;
  error: boolean;
  attributes: Record<string, unknown>;
}

const label = (name: string) => name.replace(/^contextgw\./, '');
const ms = (value: number) => (value < 1 ? `${value.toFixed(2)} ms` : value < 1000 ? `${value.toFixed(1)} ms` : `${(value / 1000).toFixed(2)} s`);
const when = (iso: string) => stamp(iso, 'local');
const RANGES = [{ value: '60', label: '1h' }, { value: '1440', label: '24h' }, { value: '10080', label: '7d' }];
const KEYS: Record<string, string> = { agent: 'Agent', user: 'User', org: 'Organization' };
const key = (k: string) => KEYS[k] ?? k;

export default function Traces({ id }: { id?: string }) {
  return id ? <Trace id={id} /> : <TraceList />;
}

function TraceList() {
  const go = useGo();
  const view = useApi<{ traces: TraceSummary[] }>('/admin/console/traces?limit=1000');
  const [ops, setOps] = useState<string[]>([]);
  const [outcome, setOutcome] = useState<string[]>([]);
  const [orgs, setOrgs] = useState<string[]>([]);
  const [range, setRange] = useState('1440');
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (t: TraceSummary) => setOpen((now) => {
    const next = new Set(now);
    if (!next.delete(t.trace_id)) next.add(t.trace_id);
    return next;
  });
  const all = view.data?.traces ?? [];
  const from = Date.now() - Number(range) * 60_000;
  const chosen = all.filter((t) => new Date(t.start).getTime() >= from && (ops.length === 0 || ops.includes(label(t.name)))
    && (outcome.length === 0 || outcome.includes(t.error ? 'Error' : 'OK'))
    && (orgs.length === 0 || orgs.includes(String(t.attributes.org ?? ''))));
  const list = useListing(chosen, {
    search: (t) => [t.name, String(t.attributes.agent ?? ''), String(t.attributes.user ?? ''), String(t.attributes.org ?? '')],
    sorts: { when: (t) => t.start, duration: (t) => t.duration_ms, spans: (t) => t.spans },
    sort: ['when', 'desc'],
    pageSize: 25,
  });
  const organizations = [...new Set(all.map((t) => String(t.attributes.org ?? '')).filter(Boolean))].sort();
  const columns: Column<TraceSummary>[] = [
    { key: 'open', width: '5%', title: <span className="sr-only">Open</span>,
      render: (t) => <RowCaret rowKey={t.trace_id} name={`${label(t.name)} at ${when(t.start)}`} open={open.has(t.trace_id)} onToggle={() => toggle(t)} /> },
    { key: 'when', title: 'Time', sortable: true, width: '19%', render: (t) => <span className="mono" style={{ whiteSpace: 'nowrap' }}>{when(t.start)}</span> },
    { key: 'op', title: 'Operation', width: '20%', render: (t) => <Text size="sm">{label(t.name)}</Text> },
    { key: 'agent', title: 'Who', width: '22%', render: (t) => <Who attributes={t.attributes} /> },
    { key: 'status', title: 'Status', width: '12%', render: (t) => <StatusBadge tone={t.error ? 'danger' : 'success'}>{t.error ? 'Error' : 'OK'}</StatusBadge> },
    { key: 'duration', title: 'Duration (ms)', sortable: true, align: 'right', width: '12%', render: (t) => <span className="mono">{t.duration_ms.toFixed(t.duration_ms < 10 ? 2 : 1)}</span> },
    { key: 'spans', title: 'Spans', sortable: true, align: 'right', width: '10%', render: (t) => <span className="tabular">{t.spans}</span> },
  ];
  const filtered = ops.length + outcome.length + orgs.length > 0;
  return (
    <Page title="Traces" description="What happened inside each request.">
      <ListShell state={{ loading: view.loading && !view.data, error: view.error, count: all.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search operations and people" card
        onClear={() => { setOps([]); setOutcome([]); setOrgs([]); setRange('10080'); }}
        empty={{ art: 'traces', title: 'No traces yet', description: 'Traces appear as agents call.',
          action: <Button variant="default" onClick={() => go('search')}>Open playground</Button> }}
        toolbar={
          <>
            <Filter label="Operation" options={[...new Set(all.map((t) => label(t.name)))].sort()} value={ops} onChange={(v) => { setOps(v); list.setPage(1); }} />
            <Filter label="Status" options={['OK', 'Error']} value={outcome} onChange={(v) => { setOutcome(v); list.setPage(1); }} />
            {organizations.length > 1 && <Filter label="Organization" options={organizations} value={orgs} onChange={(v) => { setOrgs(v); list.setPage(1); }} />}
            {filtered && <Button variant="subtle" onClick={() => { setOps([]); setOutcome([]); setOrgs([]); list.setPage(1); }}>Clear filters</Button>}
          </>
        }
        actions={<SegmentedControl size="xs" aria-label="Time range" data={RANGES} value={range} onChange={(v) => { setRange(v); list.setPage(1); }} />}>
        <DataTable minWidth={820} label="Traces" columns={columns} rows={chosen} listing={list} rowKey={(t) => t.trace_id} onRowClick={toggle}
          expanded={(t) => (open.has(t.trace_id) ? <TracePeek id={t.trace_id} /> : null)} />
      </ListShell>
    </Page>
  );
}

function Who({ attributes }: { attributes: Record<string, unknown> }) {
  if (attributes.agent) return <Group gap={8} wrap="nowrap"><NameAvatar kind="agent" name={String(attributes.agent)} size={22} /><Text size="sm">{String(attributes.agent)}</Text></Group>;
  if (attributes.user) return <Group gap={8} wrap="nowrap"><NameAvatar name={String(attributes.user)} size={22} /><Text size="sm">{String(attributes.user)}</Text></Group>;
  return <Text size="sm" c="dimmed">System</Text>;
}

const useTrace = (id: string) => useApi<{ trace_id: string; spans: Span[] }>(`/admin/console/traces/${encodeURIComponent(id)}`);

// A trace opened in place under its row: the span timeline and the way to the full page
function TracePeek({ id }: { id: string }) {
  const go = useGo();
  const view = useTrace(id);
  if (view.error) return <ErrorBlock error={view.error} onRetry={view.reload} />;
  if (!view.data) return <Loading compact />;
  return (
    <div className="trace-peek">
      <Timeline spans={view.data.spans} />
      <Anchor component="button" type="button" size="sm" fw={500} onClick={() => go('traces', id)}>Open trace</Anchor>
    </div>
  );
}

function Timeline({ spans, picked, onPick }: { spans: Span[]; picked?: string; onPick?: (id: string) => void }) {
  const byId = new Map(spans.map((s) => [s.span_id, s]));
  const depth = (s: Span): number => {
    let d = 0;
    let parent = s.parent_id ? byId.get(s.parent_id) : undefined;
    while (parent) {
      d += 1;
      parent = parent.parent_id ? byId.get(parent.parent_id) : undefined;
    }
    return d;
  };
  const total = Math.max(0.001, ...spans.map((s) => s.offset_ms + s.duration_ms));
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <div style={{ overflowX: 'auto' }}><div role="list" aria-label="Spans" style={{ minWidth: 520 }}>
      <div className="wf-row wf-axis" aria-hidden="true">
        <span />
        <div className="wf-track">{ticks.map((t) => <span key={t} className="wf-tick" style={{ left: `${t * 100}%` }}>{ms(total * t)}</span>)}</div>
        <span />
      </div>
      {spans.map((s) => {
        const left = (s.offset_ms / total) * 100;
        const width = Math.max((s.duration_ms / total) * 100, 0.6);
        const inner = (
          <>
            <Text size="sm" truncate style={{ paddingLeft: depth(s) * 14 }}>{label(s.name)}</Text>
            <svg className="wf-track" role="img" height="18" width="100%" aria-label={`${label(s.name)} starts at ${ms(s.offset_ms)} and lasts ${ms(s.duration_ms)}${s.error ? ', with an error' : ''}`}>
              <line className="wf-base" x1="0" x2="100%" y1="9" y2="9" />
              <svg x={`${Math.min(left, 100 - width)}%`} width={`${width}%`} height="18" overflow="visible">
                <rect className={s.error ? 'wf-seg wf-error' : 'wf-seg'} x="0" y="5" width="100%" height="8" rx="3" />
              </svg>
            </svg>
            <Text size="xs" c="dimmed" ta="right" className="mono">{ms(s.duration_ms)}</Text>
          </>
        );
        return (
          <div key={s.span_id} role="listitem">
            {onPick ? (
              <ButtonBase disableRipple className="wf-row" onClick={() => onPick(s.span_id)} aria-pressed={picked === s.span_id}>{inner}</ButtonBase>
            ) : <div className="wf-row">{inner}</div>}
          </div>
        );
      })}
    </div></div>
  );
}

function Trace({ id }: { id: string }) {
  const view = useTrace(id);
  const spans = view.data?.spans ?? [];
  const [picked, setPicked] = useState<string | null>(null);
  const total = Math.max(0.001, ...spans.map((s) => s.offset_ms + s.duration_ms));
  const root = spans[0];
  const selected = spans.find((s) => s.span_id === picked) ?? root;
  const failed = spans.some((s) => s.error);
  return (
    <Page title={root ? label(root.name) : 'Trace'} jump={false}
      heading={root ? <span className="detail-title">{label(root.name)}<StatusBadge tone={failed ? 'danger' : 'success'}>{failed ? 'Error' : 'OK'}</StatusBadge></span> : undefined}
      crumbs={[{ label: 'Traces', to: ['traces'] }, { label: root ? when(root.start) : 'Trace' }]}
      description={root ? 'Each step of the request, in time.' : undefined}>
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      {view.loading && !view.data && <Loading compact />}
      {root && (
        <div className="detail-cols">
          <div className="detail-main">
            <Section title="Timeline" description="Pick a step to see its details.">
              <Timeline spans={spans} picked={selected?.span_id} onPick={setPicked} />
            </Section>
            {selected && (
              <DetailsCard title={label(selected.name)} rows={[
                ['Status', <StatusBadge key="s" tone={selected.error ? 'danger' : 'success'}>{selected.error ? 'Error' : 'OK'}</StatusBadge>],
                ['Starts at', <span key="o" className="mono">+{ms(selected.offset_ms)}</span>],
                ['Duration', <span key="d" className="mono">{ms(selected.duration_ms)}</span>],
                ...Object.entries(selected.attributes).map(([k, v]) => [key(k), <span key={k} className="mono">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</span>] as DetailRow),
              ]} />
            )}
          </div>
          <div className="detail-side">
            <DetailsCard rows={[
              ['Operation', label(root.name)],
              ['Who', <Who key="w" attributes={root.attributes} />],
              ['Started', <span key="t" className="mono">{when(root.start)}</span>],
              ['Duration', <span key="d" className="mono">{ms(total)}</span>],
              ['Spans', <span key="n" className="tabular">{spans.length}</span>],
              ['Errors', <span key="e" className="tabular">{spans.filter((s) => s.error).length}</span>],
              ['Trace ID', <IdChip key="i" value={id} label="trace ID" />],
            ]} />
          </div>
        </div>
      )}
    </Page>
  );
}
