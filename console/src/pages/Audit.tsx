// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ButtonBase } from '@wso2/oxygen-ui';
import { stamp } from '../ui/stamp';
import { Anchor, Button, Chip, Group, SegmentedControl, Select, Text, Tooltip } from '../ui/kit';
import { Braces, Copy, Download, Link } from '../icons';
import { useEffect, useState } from 'react';
import { type AuditRecord, useApi } from '../api';
import { CodeBlock, type Column, DataTable, ListShell, RowCaret, Page, Section, notify, useGo, useListing } from '../ui';
import { routeHref } from '../ui/context';
import { Filter } from '../ui/Filter';
import { NameAvatar } from '../ui/NameAvatar';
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
  status: { label: 'Status', values: (r: AuditRecord) => [status(r)] },
  agent: { label: 'Who', values: (r: AuditRecord) => [r.agent] },
  op: { label: 'Operation', values: (r: AuditRecord) => [r.op] },
  space: { label: 'Space', values: (r: AuditRecord) => r.spaces },
  document: { label: 'Document', values: (r: AuditRecord) => r.document_ids },
};
type Facet = keyof typeof FACETS;

export default function Audit({ id }: { id?: string }) {
  const go = useGo();
  const [range, setRange] = useState(id ? 'all' : '1440');  // a link to one event looks in all time
  const [anchor, setAnchor] = useState(() => new Date());
  const [zone, setZone] = useState<'utc' | 'local'>('local');
  const [filters, setFilters] = useState<Record<Facet, string[]>>({ status: [], agent: [], op: [], space: [], document: [] });
  const [open, setOpen] = useState<Set<string>>(() => new Set(id ? [id] : []));
  const toggle = (r: AuditRecord) => setOpen((now) => {
    const next = new Set(now);
    if (!next.delete(r.request_id)) next.add(r.request_id);
    return next;
  });

  const since = range === 'all' ? null : new Date(anchor.getTime() - Number(range) * 60_000);
  const query = new URLSearchParams({ limit: String(LIMIT) });
  if (since) {
    query.set('since', since.toISOString());
    query.set('until', anchor.toISOString());
  }
  const records = useApi<{ records: AuditRecord[] }>(`/admin/audit?${query}`);
  const all = records.data?.records ?? [];
  const chosen = all.filter((r) => (Object.keys(FACETS) as Facet[])
    .every((f) => filters[f].length === 0 || FACETS[f].values(r).some((v) => filters[f].includes(v))));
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
  useEffect(() => { if (id) list.setSearch(id); }, [id]);  // eslint-disable-line react-hooks/exhaustive-deps

  const download = () => {
    const lines = list.filtered.map((r) => JSON.stringify(r)).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([`${lines}\n`], { type: 'application/x-ndjson' }));
    link.download = `contextgw-audit-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.jsonl`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const time = (iso: string) => stamp(iso, zone);

  const columns: Column<AuditRecord>[] = [
    { key: 'open', width: '5%', title: <span className="sr-only">Open</span>,
      render: (r) => <RowCaret rowKey={r.request_id} name={`${r.op} by ${r.agent}`} open={open.has(r.request_id)} onToggle={() => toggle(r)} /> },
    { key: 'when', width: '18%', title: 'Time', sortable: true, render: (r) => <span className="mono" style={{ whiteSpace: 'nowrap' }}>{time(r.ts)}</span> },
    { key: 'status', width: '14%', title: 'Status', render: (r) => <StatusBadge upper tone={OUTCOME_TONE[status(r)]}>{status(r)}</StatusBadge> },
    { key: 'agent', width: '26%', title: 'Who', render: (r) => <Group gap={8} wrap="nowrap"><NameAvatar kind="agent" name={r.agent} size={22} /><Text size="sm">{r.agent}{r.user && <Text span c="dimmed" size="sm"> for {r.user}</Text>}</Text></Group> },
    { key: 'op', width: '23%', title: 'Operation', render: (r) => <span className="mono">{r.op}</span> },
    {
      key: 'actions', width: 140, align: 'right' as const, title: <span className="sr-only">Actions</span>,
      render: (r) => (
        <RowMenu label={`${r.op} by ${r.agent}`} actions={[
          { key: 'id', label: 'Copy request ID', icon: <Copy size={14} />, onClick: () => void notify(navigator.clipboard.writeText(r.request_id), 'Request ID copied') },
          { key: 'json', label: 'Copy as JSON', icon: <Braces size={14} />, onClick: () => void notify(navigator.clipboard.writeText(JSON.stringify(r, null, 2)), 'Copied as JSON') },
          { key: 'link', label: 'Copy link', icon: <Link size={14} />, onClick: () => void notify(navigator.clipboard.writeText(`${window.location.origin}${routeHref('audit', r.request_id)}`), 'Link copied') },
        ]} />
      ),
    },
  ];

  const active = (Object.keys(FACETS) as Facet[]).some((f) => filters[f].length > 0) || range !== '1440';
  const clearAll = () => { setFilters({ status: [], agent: [], op: [], space: [], document: [] }); setRange('1440'); setAnchor(new Date()); setSlot(null); list.setPage(1); };
  const axis = [0, 12, 24, 36, BARS - 1].map((i) => bars[i]).filter(Boolean);
  const axisLabel = (from: number) => {
    const span = anchor.getTime() - first;
    const d = new Date(from);
    return span > 2 * 86_400_000 ? d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
      : d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: zone === 'utc' ? 'UTC' : undefined });
  };
  return (
    <Page title="Audit log" description="Every request, without its content."
      actions={
        <Group gap={8}>
          <SegmentedControl value={zone} onChange={(v) => setZone(v as 'utc' | 'local')} aria-label="Time zone"
            data={[{ value: 'local', label: 'Local' }, { value: 'utc', label: 'UTC' }]} />
          <Button variant="default" leftSection={<Download size={16} />} disabled={list.filtered.length === 0} onClick={download}>Export</Button>
        </Group>
      }>
      {records.data && all.length > 0 && (
        <Section title="Requests over time" description={`${list.filtered.length.toLocaleString()} of ${all.length.toLocaleString()}${all.length === LIMIT ? '+' : ''} events shown.`}
          actions={(
            <Group gap={8}>
              {slot && <Button variant="subtle" onClick={() => setSlot(null)}>Clear time selection</Button>}
              <Chip.Group multiple value={filters.status} onChange={(v) => { setFilters({ ...filters, status: v }); setSlot(null); list.setPage(1); }}>
                <Group gap={8}>
                  {(['Succeeded', 'Denied', 'Failed'] as const).map((o) => (
                    <Chip key={o} value={o}>{o} {all.filter((r) => status(r) === o).length.toLocaleString()}</Chip>
                  ))}
                </Group>
              </Chip.Group>
            </Group>
          )}>
          <div className="rq-chart">
            <div className="rq-bars">
              {bars.map((b) => {
                const ok = b.total - b.bad;
                const tip = `${time(new Date(b.from).toISOString())}: ${b.total} ${b.total === 1 ? 'event' : 'events'}${b.bad ? `, ${b.bad} denied or failed` : ''}`;
                return (
                  <Tooltip key={b.from} label={tip}>
                    <ButtonBase disableRipple aria-label={tip} aria-pressed={slot?.[0] === b.from} data-dim={(slot && slot[0] !== b.from) || undefined}
                      onClick={() => { setSlot(slot?.[0] === b.from ? null : [b.from, b.to]); list.setPage(1); }}>
                      <span className="rq-stack" style={{ height: `${(b.total / peak) * 100}%` }}>
                        {b.bad > 0 && <span className="rq-bad" style={{ flexGrow: b.bad }} />}
                        {ok > 0 && <span className="rq-ok" style={{ flexGrow: ok }} />}
                      </span>
                    </ButtonBase>
                  </Tooltip>
                );
              })}
            </div>
            <div className="rq-axis" aria-hidden="true">
              {axis.map((b) => <span key={b.from}>{axisLabel(b.from)}</span>)}
            </div>
          </div>
        </Section>
      )}
      <ListShell state={{ loading: records.loading && !records.data, error: records.error, count: Math.max(all.length, 1), filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search agents, users, IDs" card onClear={clearAll}
        empty={{ art: 'audit', title: 'No events yet', description: 'Every read and change appears here.',
          action: <Button variant="default" onClick={() => go('search')}>Open playground</Button> }}
        toolbar={
          <>
            <Select value={range} onChange={(v) => { if (v) { setRange(v); setAnchor(new Date()); setSlot(null); } }} aria-label="Time range" w={170}
              size="dense" className="grid-select" data={RANGES} />
            {(Object.keys(FACETS) as Facet[]).map((f) => (
              <Filter key={f} label={FACETS[f].label} options={[...new Set(all.flatMap(FACETS[f].values))].sort()} value={filters[f]}
                onChange={(v) => { setFilters({ ...filters, [f]: v }); list.setPage(1); }} />
            ))}
            {active && <Button variant="subtle" onClick={clearAll}>Clear filters</Button>}
          </>
        }>
        <DataTable minWidth={840} label="Audit events" columns={columns} rows={within} listing={list} rowKey={(r) => r.request_id} onRowClick={toggle}
          expanded={(r) => (open.has(r.request_id) ? <Expanded record={r} /> : null)} />
      </ListShell>
    </Page>
  );
}
// One audit record opened in place: the record as it is stored, as JSON, and its trace when it has one
function Expanded({ record }: { record: AuditRecord }) {
  const go = useGo();
  const traceId = record.trace_id;
  return (
    <div className="audit-json">
      <CodeBlock code={JSON.stringify(record, null, 2)} />
      {traceId && (
        <Anchor component="button" type="button" size="sm" mt={8} onClick={() => go('traces', traceId)}>Open its trace</Anchor>
      )}
    </div>
  );
}
