// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, SegmentedControl, Text } from '@mantine/core';
import { Fragment, useState } from 'react';

import { stamp } from '../ui/stamp';

import { useApi } from '../api';
import { type Column, DataTable, ErrorBlock, ListShell, Page, Section, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { Filter } from '../ui/Filter';
import { IdChip } from '../ui/IdChip';
import { Orb } from '../ui/Orb';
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
    { key: 'when', title: 'Time', sortable: true, width: '20%', render: (t) => <span className="mono" style={{ whiteSpace: 'nowrap' }}>{when(t.start)}</span> },
    { key: 'op', title: 'Operation', width: '24%', render: (t) => <Text size="sm">{label(t.name)}</Text> },
    {
      key: 'agent', title: 'Agent', width: '22%',
      render: (t) => (t.attributes.agent
        ? <Group gap={8} wrap="nowrap"><Orb name={String(t.attributes.agent)} size={22} /><Text size="sm">{String(t.attributes.agent)}</Text></Group>
        : <Text size="sm" c="dimmed">System</Text>),
    },
    { key: 'status', title: 'Status', width: '12%', render: (t) => <StatusBadge tone={t.error ? 'danger' : 'success'}>{t.error ? 'Error' : 'OK'}</StatusBadge> },
    { key: 'duration', title: 'Duration (ms)', sortable: true, align: 'right', width: '12%', render: (t) => <span className="mono">{t.duration_ms.toFixed(t.duration_ms < 10 ? 2 : 1)}</span> },
    { key: 'spans', title: 'Spans', sortable: true, align: 'right', width: '10%', render: (t) => t.spans },
  ];
  return (
    <Page title="Traces" description="What happened inside each request.">
      <ListShell state={{ loading: view.loading && !view.data, error: view.error, count: all.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search operations and agents"
        onClear={() => { setOps([]); setOutcome([]); setOrgs([]); setRange('10080'); }}
        empty={{ art: 'traces', title: 'No traces yet', description: 'Traces appear as agents call.',
          action: <Button variant="default" onClick={() => go('search')}>Open Playground</Button> }}
        toolbar={
          <>
            <Filter label="Operation" options={[...new Set(all.map((t) => label(t.name)))].sort()} value={ops} onChange={(v) => { setOps(v); list.setPage(1); }} />
            <Filter label="Status" options={['OK', 'Error']} value={outcome} onChange={(v) => { setOutcome(v); list.setPage(1); }} />
            {organizations.length > 1 && <Filter label="Organization" options={organizations} value={orgs} onChange={(v) => { setOrgs(v); list.setPage(1); }} />}
            <SegmentedControl size="xs" aria-label="Time range" data={RANGES} value={range} onChange={(v) => { setRange(v); list.setPage(1); }} />
          </>
        }>
        <DataTable label="Traces" columns={columns} rows={chosen} listing={list} rowKey={(t) => t.trace_id} onRowClick={(t) => go('traces', t.trace_id)} />
      </ListShell>
    </Page>
  );
}

function Trace({ id }: { id: string }) {
  const view = useApi<{ trace_id: string; spans: Span[] }>(`/admin/console/traces/${encodeURIComponent(id)}`);
  const spans = view.data?.spans ?? [];
  const [picked, setPicked] = useState<string | null>(null);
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
  const root = spans[0];
  const selected = spans.find((s) => s.span_id === picked) ?? root;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  return (
    <Page title={root ? label(root.name) : 'Trace'} crumbs={[{ label: 'Traces', to: ['traces'] }, { label: root ? when(root.start) : 'Trace' }]}
      description={root && <>{when(root.start)}, {ms(total)}, {spans.length} spans</>}
      actions={root && <IdChip value={id} label="trace ID" />}>
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      {view.loading && !view.data && <Loading compact />}
      {root && (
        <Section title="Timeline" description="Each step of the request, in time.">
          <div style={{ overflowX: 'auto' }}><div role="list" aria-label="Spans" style={{ minWidth: 520 }}>
            <div className="wf-row wf-axis" aria-hidden="true">
              <span />
              <div className="wf-track">{ticks.map((t) => <span key={t} className="wf-tick" style={{ left: `${t * 100}%` }}>{ms(total * t)}</span>)}</div>
              <span />
            </div>
            {spans.map((s) => {
              const left = (s.offset_ms / total) * 100;
              const width = Math.max((s.duration_ms / total) * 100, 0.6);
              return (
                <div key={s.span_id} role="listitem">
                  <button type="button" className="wf-row" onClick={() => setPicked(s.span_id)} aria-pressed={selected?.span_id === s.span_id}>
                    <Text size="sm" truncate style={{ paddingLeft: depth(s) * 14 }}>{label(s.name)}</Text>
                    <svg className="wf-track" role="img" height="18" width="100%" aria-label={`${label(s.name)} starts at ${ms(s.offset_ms)} and lasts ${ms(s.duration_ms)}${s.error ? ', with an error' : ''}`}>
                      <line className="wf-base" x1="0" x2="100%" y1="9" y2="9" />
                      <svg x={`${Math.min(left, 100 - width)}%`} width={`${width}%`} height="18" overflow="visible">
                        <rect className={s.error ? 'wf-seg wf-error' : 'wf-seg'} x="0" y="6" width="100%" height="6" rx="2" />
                      </svg>
                    </svg>
                    <Text size="xs" c="dimmed" ta="right" className="mono">{ms(s.duration_ms)}</Text>
                  </button>
                </div>
              );
            })}
          </div></div>
        </Section>
      )}
      {selected && (
        <Section title={label(selected.name)} description={selected.error ? 'This step ended in an error.' : 'This step finished normally.'}>
          <dl className="kv">
            {[['Status', selected.error ? 'Error' : 'OK'], ['Starts at', `+${ms(selected.offset_ms)}`], ['Duration', ms(selected.duration_ms)],
              ...Object.entries(selected.attributes).map(([k, v]) => [key(k), typeof v === 'object' ? JSON.stringify(v) : String(v)])]
              .map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd className="mono">{v}</dd></Fragment>)}
          </dl>
        </Section>
      )}
    </Page>
  );
}
