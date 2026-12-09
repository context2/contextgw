// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { ActionIcon, Anchor, Button, Chip, Drawer, Group, SegmentedControl, Select, Stack, Text, Tooltip } from '@mantine/core';
import { Braces, Copy, Download, ScrollText } from '../icons';
import { Fragment, type ReactNode, useMemo, useState } from 'react';
import { type AuditRecord, useApi } from '../api';
import { type Column, DataTable, ListShell, Page, useGo, useListing } from '../ui';
import { useCopy } from '../ui/copy';
import { Filter } from '../ui/Filter';
import { IdChip } from '../ui/IdChip';
import { Orb } from '../ui/Orb';
import { OUTCOME_TONE, outcome as status } from '../ui/outcome';
import { RowMenu } from '../ui/RowMenu';
import { StatusBadge } from '../ui/status';

const RANGES = [
  { value: '15', label: 'Last 15 minutes' }, { value: '60', label: 'Last hour' }, { value: '1440', label: 'Last 24 hours' },
  { value: '10080', label: 'Last 7 days' }, { value: '43200', label: 'Last 30 days' }, { value: 'all', label: 'All time' },
];
const LIMIT = 1000;
const BARS = 48;
const FACETS = {
  status: { label: 'Status', value: status },
  agent: { label: 'Agent', value: (r: AuditRecord) => r.agent },
  op: { label: 'Operation', value: (r: AuditRecord) => r.op },
};
type Facet = keyof typeof FACETS;

export default function Audit() {
  const [range, setRange] = useState('1440');
  const [anchor, setAnchor] = useState(() => new Date());
  const [zone, setZone] = useState<'utc' | 'local'>('local');
  const [filters, setFilters] = useState<Record<Facet, string[]>>({ status: [], agent: [], op: [] });
  const [open, setOpen] = useState<AuditRecord | null>(null);

  const since = range === 'all' ? null : new Date(anchor.getTime() - Number(range) * 60_000);
  const query = new URLSearchParams({ limit: String(LIMIT) });
  if (since) {
    query.set('since', since.toISOString());
    query.set('until', anchor.toISOString());
  }
  const records = useApi<{ records: AuditRecord[] }>(`/admin/audit?${query}`);
  const all = records.data?.records ?? [];
  const chosen = all.filter((r) => (Object.keys(FACETS) as Facet[])
    .every((f) => filters[f].length === 0 || filters[f].includes(FACETS[f].value(r))));
  const [slot, setSlot] = useState<[number, number] | null>(null);  // the bar picked on the chart
  const times = chosen.map((r) => new Date(r.ts).getTime());
  const first = since?.getTime() ?? (times.length ? Math.min(...times) : anchor.getTime() - 60_000);
  const width = Math.max(1, (anchor.getTime() - first) / BARS);
  const bars = Array.from({ length: BARS }, (_, i) => {
    const from = first + i * width;
    const inside = chosen.filter((_, n) => times[n] >= from && (times[n] < from + width || i === BARS - 1));
    return { from, to: i === BARS - 1 ? Infinity : from + width, total: inside.length, bad: inside.filter((r) => status(r) !== 'Succeeded').length };
  });
  const peak = Math.max(1, ...bars.map((b) => b.total));
  const within = slot ? chosen.filter((_, n) => times[n] >= slot[0] && times[n] < slot[1]) : chosen;
  const list = useListing(within, {
    search: (r) => [r.agent, r.user, r.op, r.error, r.request_id, r.trace_id, ...r.spaces, ...r.document_ids],
    sorts: { when: (r) => r.ts },
    sort: ['when', 'desc'],
    pageSize: 25,
  });

  const download = () => {
    const lines = list.filtered.map((r) => JSON.stringify(r)).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([`${lines}\n`], { type: 'application/x-ndjson' }));
    link.download = `cx-audit-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.jsonl`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const time = (iso: string) => stamp(iso, zone);

  const columns: Column<AuditRecord>[] = [
    { key: 'when', title: 'Time', sortable: true, render: (r) => <span className="mono" style={{ whiteSpace: 'nowrap' }}>{time(r.ts)}</span> },
    { key: 'status', title: 'Status', render: (r) => <StatusBadge tone={OUTCOME_TONE[status(r)]}>{status(r)}</StatusBadge> },
    { key: 'agent', title: 'Agent', render: (r) => <Group gap={8} wrap="nowrap"><Orb name={r.agent} size={22} /><Text size="sm">{r.agent}{r.user && <Text span c="dimmed" size="sm"> for {r.user}</Text>}</Text></Group> },
    { key: 'op', title: 'Operation', render: (r) => <span className="mono">{r.op}</span> },
    { key: 'spaces', title: 'Spaces', render: (r) => <Text size="sm" c="dimmed" truncate maw={200}>{r.spaces.join(', ') || '—'}</Text> },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>, width: 96, align: 'right',
      render: (r) => (
        <RowMenu label={`${r.op} by ${r.agent}`} actions={[
          { key: 'id', label: 'Copy request ID', icon: <Copy size={14} />, onClick: () => void navigator.clipboard.writeText(r.request_id) },
          { key: 'json', label: 'Copy as JSON', icon: <Braces size={14} />, onClick: () => void navigator.clipboard.writeText(JSON.stringify(r, null, 2)) },
        ]} />
      ),
    },
  ];

  return (
    <Page title="Audit log" description="Every request, including denials. Content, queries and tokens are never logged."
      actions={
        <Group gap={8}>
          <SegmentedControl value={zone} onChange={(v) => setZone(v as 'utc' | 'local')} aria-label="Time zone"
            data={[{ value: 'local', label: 'Local' }, { value: 'utc', label: 'UTC' }]} />
          <Button variant="default" leftSection={<Download size={14} />} disabled={list.filtered.length === 0} onClick={download}>Export</Button>
        </Group>
      }>
      <ListShell state={{ loading: records.loading && !records.data, error: records.error, count: Math.max(all.length, 1), filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search agents, users, IDs"
        onRefresh={() => { setAnchor(new Date()); records.reload(); }}
        empty={{ icon: <ScrollText size={18} />, title: 'No events' }}
        toolbar={
          <>
            <Select value={range} onChange={(v) => { if (v) { setRange(v); setAnchor(new Date()); setSlot(null); } }} aria-label="Time range" w={150} data={RANGES} />
            {(Object.keys(FACETS) as Facet[]).map((f) => (
              <Filter key={f} label={FACETS[f].label} options={[...new Set(all.map(FACETS[f].value))].sort()} value={filters[f]}
                onChange={(v) => { setFilters({ ...filters, [f]: v }); list.setPage(1); }} />
            ))}
          </>
        }>
        <div>
        <div className="activity">
          <Group justify="space-between" mb={10}>
            <Chip.Group multiple value={filters.status} onChange={(v) => { setFilters({ ...filters, status: v }); setSlot(null); list.setPage(1); }}>
              <Group gap={8}>
                {(['Succeeded', 'Denied', 'Failed'] as const).map((o) => (
                  <Chip key={o} value={o} size="xs" variant="outline">{o} {all.filter((r) => status(r) === o).length.toLocaleString()}</Chip>
                ))}
              </Group>
            </Chip.Group>
            {slot && <Button size="compact-xs" variant="subtle" onClick={() => setSlot(null)}>Clear time selection</Button>}
          </Group>
          <div className="activity-bars">
            {bars.map((b) => (
              <Tooltip key={b.from} label={`${time(new Date(b.from).toISOString())} · ${b.total} events${b.bad ? `, ${b.bad} not successful` : ''}`}>
                <button type="button" aria-label={`${b.total} events from ${time(new Date(b.from).toISOString())}`}
                  aria-pressed={slot?.[0] === b.from} data-dim={(slot && slot[0] !== b.from) || undefined}
                  onClick={() => { setSlot(slot?.[0] === b.from ? null : [b.from, b.to]); list.setPage(1); }}>
                  <i style={{ height: `${(b.total / peak) * 100}%` }}><u style={{ height: b.total ? `${(b.bad / b.total) * 100}%` : 0 }} /></i>
                </button>
              </Tooltip>
            ))}
          </div>
        </div>
        <Text size="xs" c="dimmed" my={8} px={16}>
          {list.filtered.length.toLocaleString()} of {all.length.toLocaleString()}{all.length === LIMIT ? '+' : ''} events
        </Text>
        <DataTable label="Audit events" columns={columns} rows={within} listing={list} rowKey={(r) => r.request_id} onRowClick={setOpen} />
        </div>
      </ListShell>
      <Drawer opened={!!open} onClose={() => setOpen(null)} title="Request" size="lg">
        {open && <Details record={open} time={time} />}
      </Drawer>
    </Page>
  );
}

function stamp(iso: string, zone: 'utc' | 'local'): string {
  const d = new Date(iso);
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  const [y, mo, day, h, mi, s] = zone === 'utc'
    ? [d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()]
    : [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()];
  return `${y}-${pad(mo)}-${pad(day)} ${pad(h)}:${pad(mi)}:${pad(s)}`;
}

function Details({ record, time }: { record: AuditRecord; time: (iso: string) => string }) {
  const [copied, copy] = useCopy();
  const go = useGo();
  const fields = useMemo(() => {
    const rows: [string, ReactNode][] = [
      ['Request ID', <IdChip key="id" value={record.request_id} label="request ID" />],
      ['Time', `${time(record.ts)}`],
      ['Agent', record.agent],
      ['User', record.user ?? '—'],
      ['Operation', record.op],
      ['Error', record.error ?? '—'],
      ['Spaces', record.spaces.join(', ') || '—'],
      ['Documents', record.document_ids.join(', ') || '—'],
    ];
    if (record.policy) rows.push(['Policy', <pre key="policy" className="code">{JSON.stringify(record.policy, null, 2)}</pre>]);
    const traceId = record.trace_id;
    rows.push(['Trace ID', traceId
      ? <Anchor key="trace" component="button" type="button" className="mono" onClick={() => go('traces', traceId)}>{traceId}</Anchor>
      : '—'], ['Span ID', record.span_id ?? '—']);
    const shown = new Set(['ts', 'request_id', 'agent', 'user', 'op', 'error', 'spaces', 'document_ids', 'policy', 'trace_id', 'span_id']);
    for (const [key, value] of Object.entries(record)) {
      if (shown.has(key) || value === undefined || value === null) continue;
      const label = key.replaceAll('_', ' ');
      rows.push([label.charAt(0).toUpperCase() + label.slice(1),
        typeof value === 'object' ? <pre key={key} className="code">{JSON.stringify(value, null, 2)}</pre> : String(value)]);
    }
    return rows;
  }, [record, time, go]);
  return (
    <Stack gap="lg">
      <Group justify="space-between">
        <StatusBadge tone={OUTCOME_TONE[status(record)]}>{status(record)}</StatusBadge>
        <Tooltip label={copied ? 'Copied' : 'Copy as JSON'}>
          <ActionIcon variant="default" aria-label="Copy as JSON" onClick={() => copy(JSON.stringify(record, null, 2))}><Copy size={14} /></ActionIcon>
        </Tooltip>
      </Group>
      <dl className="kv">
        {fields.map(([key, value]) => (
          <Fragment key={key}><dt>{key}</dt><dd>{value}</dd></Fragment>
        ))}
      </dl>
    </Stack>
  );
}
