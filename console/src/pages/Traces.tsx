// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { Fragment, useState } from 'react';

import { useApi } from '../api';
import { type Column, DataTable, ErrorBlock, ListShell, Page, Section, useGo, useListing } from '../ui';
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
const when = (iso: string) => new Date(iso).toLocaleString();

export default function Traces({ id }: { id?: string }) {
  return id ? <Trace id={id} /> : <TraceList />;
}

function TraceList() {
  const go = useGo();
  const view = useApi<{ traces: TraceSummary[] }>('/admin/console/traces?limit=1000');
  const [ops, setOps] = useState<string[]>([]);
  const [outcome, setOutcome] = useState<string[]>([]);
  const all = view.data?.traces ?? [];
  const chosen = all.filter((t) => (ops.length === 0 || ops.includes(label(t.name)))
    && (outcome.length === 0 || outcome.includes(t.error ? 'Error' : 'Ok')));
  const list = useListing(chosen, {
    search: (t) => [t.trace_id, t.name, String(t.attributes.agent ?? ''), String(t.attributes.user ?? ''), String(t.attributes.request_id ?? '')],
    sorts: { when: (t) => t.start, duration: (t) => t.duration_ms },
    sort: ['when', 'desc'],
    pageSize: 25,
  });
  const columns: Column<TraceSummary>[] = [
    { key: 'when', width: '16%', title: 'Time', sortable: true, render: (t) => <span className="mono" style={{ whiteSpace: 'nowrap' }}>{when(t.start)}</span> },
    { key: 'status', width: '10%', title: 'Status', render: (t) => <StatusBadge upper tone={t.error ? 'danger' : 'success'}>{t.error ? 'Error' : 'Ok'}</StatusBadge> },
    { key: 'op', width: '20%', title: 'Operation', render: (t) => <span className="mono">{label(t.name)}</span> },
    {
      key: 'agent', width: '26%', title: 'Agent',
      render: (t) => (t.attributes.agent
        ? <Group gap={8} wrap="nowrap"><Orb name={String(t.attributes.agent)} size={22} /><Text size="sm">{String(t.attributes.agent)}</Text></Group>
        : <Text size="sm" c="dimmed">System</Text>),
    },
    { key: 'spans', width: '12%', align: 'right' as const, title: 'Spans', render: (t) => t.spans },
    { key: 'duration', width: '16%', align: 'right' as const, title: 'Duration', sortable: true, render: (t) => <span className="mono">{ms(t.duration_ms)}</span> },
  ];
  return (
    <Page title="Traces" description="Recent requests this gateway handled, span by span.">
      <ListShell state={{ loading: view.loading && !view.data, error: view.error, count: all.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search operations, agents, IDs"
        empty={{ art: 'traces', title: 'No traces yet', description: 'Traces appear as agents call.',
          action: <Button variant="default" onClick={() => go('search')}>Open Playground</Button> }}
        toolbar={
          <>
            <Filter label="Operation" options={[...new Set(all.map((t) => label(t.name)))].sort()} value={ops} onChange={(v) => { setOps(v); list.setPage(1); }} />
            <Filter label="Status" options={['Ok', 'Error']} value={outcome} onChange={(v) => { setOutcome(v); list.setPage(1); }} />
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
  return (
    <Page title={root ? label(root.name) : 'Trace'} crumbs={[{ label: 'Traces', to: ['traces'] }, { label: id.slice(0, 12) }]}
      description={root && <>{when(root.start)}, {ms(total)}, {spans.length} spans</>}
      actions={<IdChip value={id} label="trace ID" />}>
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      {root && (
        <Section title="Spans" description="Each step of the request, in time.">
          <div style={{ overflowX: 'auto' }}><div role="list" aria-label="Spans" style={{ minWidth: 440 }}>
            {spans.map((s) => (
              <div key={s.span_id} role="listitem">
              <UnstyledButton onClick={() => setPicked(s.span_id)} aria-pressed={selected?.span_id === s.span_id}
                style={{ display: 'grid', gridTemplateColumns: 'minmax(160px, 30%) 1fr 80px', gap: 12, alignItems: 'center', width: '100%',
                  padding: '6px 8px', borderRadius: 6, background: selected?.span_id === s.span_id ? 'var(--mantine-color-default-hover)' : undefined }}>
                <Text size="sm" className="mono" truncate style={{ paddingLeft: depth(s) * 14 }}>{label(s.name)}</Text>
                <Tooltip label={`${ms(s.duration_ms)} at +${ms(s.offset_ms)}`}>
                  <div style={{ position: 'relative', height: 10, background: 'var(--mantine-color-default-border)', borderRadius: 3 }}>
                    <div style={{ position: 'absolute', top: 0, bottom: 0, borderRadius: 3, minWidth: 2,
                      left: `${(s.offset_ms / total) * 100}%`, width: `${(s.duration_ms / total) * 100}%`,
                      background: s.error ? 'var(--mantine-color-red-6)' : 'var(--mantine-color-blue-6)' }} />
                  </div>
                </Tooltip>
                <Text size="xs" c="dimmed" ta="right" className="mono">{ms(s.duration_ms)}</Text>
              </UnstyledButton>
              </div>
            ))}
          </div></div>
        </Section>
      )}
      {selected && (
        <Section title={label(selected.name)} description={selected.error ? 'This span ended in an error.' : `Started ${when(selected.start)}`}>
          <dl className="kv">
            {[['Span ID', selected.span_id], ['Parent', selected.parent_id ?? 'Root span'], ['Duration', ms(selected.duration_ms)],
              ...Object.entries(selected.attributes).map(([k, v]) => [k, typeof v === 'object' ? JSON.stringify(v) : String(v)])]
              .map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd className="mono">{v}</dd></Fragment>)}
          </dl>
        </Section>
      )}
    </Page>
  );
}
