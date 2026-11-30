// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Checkbox, Divider, Drawer, Dropdown, Input, Menu, Pagination, Radio, Select, Skeleton, Space, Table,
  Tag, Tooltip, Typography,
} from '@arco-design/web-react';
import type { TableColumnProps } from '@arco-design/web-react';
import {
  ArrowDownWideNarrow, ArrowUpNarrowWide, Braces, Copy, Download, Eye, ListFilter, RefreshCw, ScrollText,
} from '../icons';
import { Fragment, type ReactNode, useMemo, useState } from 'react';
import { type AuditRecord, useApi } from '../api';
import { ACCENT, Accent, EmptyBlock, Page, rowAction, tint, useListing } from '../ui';
import { useCopy } from '../ui/copy';
import { IdChip } from '../ui/IdChip';
import { type Outcome, OUTCOME_TONE, outcome as status } from '../ui/outcome';
import { RowMenu } from '../ui/RowMenu';
import { StatusBadge } from '../ui/status';

const RANGES: { id: string; label: string; minutes: number | null }[] = [
  { id: '15m', label: 'Last 15 minutes', minutes: 15 },
  { id: '1h', label: 'Last hour', minutes: 60 },
  { id: '24h', label: 'Last 24 hours', minutes: 1440 },
  { id: '7d', label: 'Last 7 days', minutes: 10080 },
  { id: '30d', label: 'Last 30 days', minutes: 43200 },
  { id: 'all', label: 'All time', minutes: null },
];
const LIMIT = 1000;

const COLUMNS = {
  status: { label: 'Status', value: status },
  agent: { label: 'Agent', value: (r: AuditRecord) => r.agent },
  user: { label: 'User', value: (r: AuditRecord) => r.user ?? 'No user' },
  op: { label: 'Action', value: (r: AuditRecord) => r.op },
};
type Column = keyof typeof COLUMNS;
const mono = { fontFamily: 'var(--cx-mono)' } as const;

export default function Audit() {
  const [range, setRange] = useState('24h');
  const [anchor, setAnchor] = useState(() => new Date());
  const [zone, setZone] = useState<'utc' | 'local'>('utc');
  const [filters, setFilters] = useState<Record<Column, string[]>>({ status: [], agent: [], user: [], op: [] });
  const [open, setOpen] = useState<AuditRecord | null>(null);

  const minutes = RANGES.find((r) => r.id === range)!.minutes;
  const since = minutes === null ? null : new Date(anchor.getTime() - minutes * 60_000);
  const query = new URLSearchParams({ limit: String(LIMIT) });
  if (since) {
    query.set('since', since.toISOString());
    query.set('until', anchor.toISOString());
  }
  const records = useApi<{ records: AuditRecord[] }>(`/admin/audit?${query}`);
  const all = records.data?.records ?? [];
  const chosen = all.filter((r) => (Object.keys(COLUMNS) as Column[])
    .every((c) => filters[c].length === 0 || filters[c].includes(COLUMNS[c].value(r))));
  const list = useListing(chosen, {
    search: (r) => [r.agent, r.user, r.op, r.error, r.request_id, r.trace_id, ...r.spaces, ...r.document_ids],
    sorts: { when: (r) => r.ts },
    sort: ['when', 'desc'],
    pageSizes: [10, 25, 50],
  });

  const refresh = () => {
    setAnchor(new Date());
    records.reload();
  };
  const download = () => {
    const lines = list.filtered.map((r) => JSON.stringify(r)).join('\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([`${lines}\n`], { type: 'application/x-ndjson' }));
    link.download = `cx-audit-${new Date().toISOString().slice(0, 19).replaceAll(':', '-')}.jsonl`;
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const time = (iso: string) => stamp(iso, zone);

  const columns: TableColumnProps<AuditRecord>[] = [
    {
      key: 'time', title: 'Time',
      render: (_v, r) => <span style={{ ...mono, whiteSpace: 'nowrap' }}>{time(r.ts)}</span>,
    },
    ...(Object.keys(COLUMNS) as Column[]).map((c): TableColumnProps<AuditRecord> => ({
      key: c,
      title: <ColumnFilter label={COLUMNS[c].label} options={[...new Set(all.map(COLUMNS[c].value))].sort()}
        chosen={filters[c]} onChange={(next) => setFilters({ ...filters, [c]: next })} />,
      render: (_v, r) => {
        if (c === 'status') return <StatusChip value={status(r)} />;
        if (c === 'user') return <span style={{ ...mono, color: r.user ? undefined : 'var(--color-text-3)' }}>{r.user ?? '—'}</span>;
        return <span style={mono}>{c === 'agent' ? r.agent : r.op}</span>;
      },
    })),
    { key: 'id', title: 'Request ID', width: 200, render: (_v, r) => <IdChip value={r.request_id} label="request ID" /> },
    {
      key: 'actions', title: <span hidden>Actions</span>, width: 64, align: 'right',
      render: (_v, r) => (
        <RowMenu label={`${r.op} by ${r.agent}`} actions={[
          { key: 'open', label: 'View details', icon: <Eye size={14} />, onClick: () => setOpen(r) },
          { key: 'id', label: 'Copy request ID', icon: <Copy size={14} />, onClick: () => void navigator.clipboard.writeText(r.request_id) },
          { key: 'json', label: 'Copy as JSON', icon: <Braces size={14} />,
            onClick: () => void navigator.clipboard.writeText(JSON.stringify(r, null, 2)) },
        ]} />
      ),
    },
  ];
  const pagination = list.tableProps.pagination;
  const facets = [
    <Typography.Text key="count" type="secondary">
      {records.loading ? 'Loading events…' : `${all.length}${all.length === LIMIT ? '+' : ''} events loaded`}
    </Typography.Text>,
    ...(since ? [
      <Tag key="range" bordered closable onClose={() => setRange('all')}>
        {`Time range: ${time(since.toISOString())} – ${time(anchor.toISOString())}`}
      </Tag>,
    ] : []),
    ...(Object.keys(COLUMNS) as Column[]).filter((c) => filters[c].length > 0).map((c) => (
      <Tag key={c} bordered closable onClose={() => setFilters({ ...filters, [c]: [] })}>
        {`${COLUMNS[c].label}: ${filters[c].join(', ')}`}
      </Tag>
    )),
  ];

  return (
    <Page title="Audit Log" icon={<ScrollText size={22} />}
      description="Every request, including denials. Content, queries and tokens are never logged.">
      <Card bordered style={{ overflow: 'hidden' }} bodyStyle={{ padding: 0 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, padding: 16, alignItems: 'center' }}>
          <Select value={range} onChange={(value: string) => { setRange(value); setAnchor(new Date()); }}
            aria-label="Time range" style={{ width: 180 }}>
            {RANGES.map((r) => <Select.Option key={r.id} value={r.id}>{r.label}</Select.Option>)}
          </Select>
          <Input.Search allowClear placeholder="Search audit logs" value={list.search} aria-label="Search audit logs"
            onChange={(value) => list.setSearch(value)} style={{ width: 320, maxWidth: '100%' }} />
          <div style={{ flex: 1 }} />
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <Radio.Group type="button" size="small" value={zone} onChange={(next) => next && setZone(next)}
              aria-label="Time zone" style={{ marginRight: 8 }}>
              <Radio value="utc">UTC</Radio>
              <Radio value="local">Local</Radio>
            </Radio.Group>
            <Action title="Download as JSON lines" onClick={download} disabled={list.filtered.length === 0}>
              <Download size={18} />
            </Action>
            <Action title={list.direction === 'desc' ? 'Newest first' : 'Oldest first'}
              onClick={() => list.setSort('when', list.direction === 'desc' ? 'asc' : 'desc')}>
              {list.direction === 'desc' ? <ArrowDownWideNarrow size={18} /> : <ArrowUpNarrowWide size={18} />}
            </Action>
            <Action title="Refresh" onClick={refresh}><RefreshCw size={18} /></Action>
          </div>
        </div>
        <Divider style={{ margin: 0 }} />
        <div style={{ display: 'flex', gap: '8px 12px', padding: '10px 16px', alignItems: 'center', flexWrap: 'wrap' }}>
          {facets.map((f, i) => (
            <Fragment key={f.key}>{i > 0 && <Divider type="vertical" style={{ margin: 0 }} />}{f}</Fragment>
          ))}
        </div>
        <Divider style={{ margin: 0 }} />

        {records.error ? <div style={{ padding: 16 }}><Alert type="error" content={records.error} /></div>
          : records.loading && !records.data ? (
            <div style={{ padding: 16 }}><Skeleton animation text={{ rows: 5, width: Array(5).fill('100%') }} /></div>
          ) : (
            <>
              {list.direction === 'asc' && list.rows.length > 0 && list.rows[0] === list.filtered[0]
                && <Edge text="Start of the selected time range" />}
              <Table<AuditRecord> rowKey="request_id" columns={columns} data={list.rows} pagination={false} border={false}
                scroll={{ x: 'max-content' }}
                onRow={(r) => ({
                  ...rowAction(() => setOpen(r)),
                  'aria-label': `Open details for ${r.op} by ${r.agent}`,
                  style: open?.request_id === r.request_id ? { background: tint(0.08) } : undefined,
                })}
                noDataElement={(
                  <div style={{ padding: 8 }}>
                    <EmptyBlock illustration={<ScrollText size={56} />}
                      title={all.length === 0 ? 'No events in this time range' : 'No events match your search'}
                      description={all.length === 0 ? 'Choose a longer time range, or wait for agents to call the gateway.'
                        : 'Try a different keyword, or clear the filters.'} />
                  </div>
                )} />
              {list.direction === 'desc' && list.rows.length > 0 && list.rows.at(-1) === list.filtered.at(-1)
                && <Edge text="End of the selected time range" />}
            </>
          )}
        {pagination && (
          <>
            <Divider style={{ margin: 0 }} />
            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '12px 16px' }}>
              <Pagination {...pagination} size="small" />
            </div>
          </>
        )}
      </Card>
      <Drawer visible={!!open} onCancel={() => setOpen(null)} width={600} footer={null}
        title={<Space size={8}><Accent><ScrollText size={20} /></Accent>Request details</Space>}>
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
  return `${y}-${pad(mo)}-${pad(day)} ${pad(h)}:${pad(mi)}:${pad(s)}.${pad(d.getMilliseconds(), 3)}`;
}

function Action({ title, onClick, disabled, children }: {
  title: string; onClick: () => void; disabled?: boolean; children: ReactNode;
}) {
  return (
    <Tooltip content={title} position="top">
      <span>
        <Button type="text" size="small" shape="circle" aria-label={title} onClick={onClick} disabled={disabled}
          icon={children} style={{ color: disabled ? undefined : ACCENT }} />
      </span>
    </Tooltip>
  );
}

function Edge({ text }: { text: string }) {
  return (
    <div style={{ padding: '10px 16px', textAlign: 'center', background: 'var(--color-fill-1)',
      borderBottom: '1px solid var(--color-border-2)' }}>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>{text}</Typography.Text>
    </div>
  );
}

function StatusChip({ value }: { value: Outcome }) {
  return <StatusBadge tone={OUTCOME_TONE[value]}>{value}</StatusBadge>;
}

function ColumnFilter({ label, options, chosen, onChange }: {
  label: string; options: string[]; chosen: string[]; onChange: (next: string[]) => void;
}) {
  const toggle = (value: string) =>
    onChange(chosen.includes(value) ? chosen.filter((v) => v !== value) : [...chosen, value]);
  const CLEAR = '\u0000clear';
  const menu = (
    <Menu style={{ maxHeight: 360, overflowY: 'auto' }}
      onClickMenuItem={(key) => { if (key === CLEAR) onChange([]); else toggle(key); return false; }}>
      {options.length === 0 && <Menu.Item key="\u0000none" disabled>Nothing to filter yet</Menu.Item>}
      {options.map((o) => (
        <Menu.Item key={o}>
          <Checkbox checked={chosen.includes(o)} style={{ marginRight: 8, pointerEvents: 'none' }} />
          <span style={{ ...mono, fontSize: 13 }}>{o}</span>
        </Menu.Item>
      ))}
      {chosen.length > 0 && <Divider style={{ margin: '4px 0' }} />}
      {chosen.length > 0 && <Menu.Item key={CLEAR}>Clear filter</Menu.Item>}
    </Menu>
  );
  const name = `Filter by ${label.toLowerCase()}`;
  return (
    <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
      <span>{label}</span>
      <Dropdown droplist={menu} trigger="click" position="bl">
        <Button type="text" size="mini" shape="circle" aria-label={name} title={name}
          icon={<ListFilter size={16} />} style={{ color: ACCENT, opacity: chosen.length ? 1 : 0.7 }} />
      </Dropdown>
    </div>
  );
}

function Details({ record, time }: { record: AuditRecord; time: (iso: string) => string }) {
  const [copied, copy] = useCopy();
  const fields = useMemo(() => {
    const rows: [string, ReactNode][] = [
      ['requestId', record.request_id],
      ['time', `${time(record.ts)} (${record.ts})`],
      ['agent', record.agent],
      ['user', record.user ?? '—'],
      ['action', record.op],
      ['status', record.error ? `${status(record).toLowerCase()} (${record.error})` : 'success'],
      ['spaces', record.spaces.join(', ') || '—'],
      ['documents', record.document_ids.join(', ') || '—'],
    ];
    if (record.policy) rows.push(['policy', <Json key="policy" value={record.policy} />]);
    rows.push(['traceId', record.trace_id ?? '— (recorded before tracing was on)'], ['spanId', record.span_id ?? '—']);
    const shown = new Set(['ts', 'request_id', 'agent', 'user', 'op', 'error', 'spaces', 'document_ids', 'policy',
      'trace_id', 'span_id']);
    for (const [key, value] of Object.entries(record)) {
      if (shown.has(key) || value === undefined || value === null) continue;
      const label = key.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());
      rows.push([label, typeof value === 'object' ? <Json key={key} value={value} /> : String(value)]);
    }
    return rows;
  }, [record, time]);
  return (
    <Space direction="vertical" size={16} style={{ width: '100%' }}>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
        <StatusChip value={status(record)} />
        <Button size="small" type="outline" icon={<Copy size={16} />} onClick={() => copy(JSON.stringify(record, null, 2))}>
          {copied ? 'Copied' : 'Copy as JSON'}
        </Button>
      </div>
      <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'max-content minmax(0, 1fr)', columnGap: 24,
        rowGap: 8, fontFamily: 'var(--cx-mono)', fontSize: 14, color: 'var(--color-text-1)' }}>
        {fields.map(([key, value]) => (
          <Fragment key={key}>
            <dt style={{ color: 'var(--color-text-2)' }}>{key}</dt>
            <dd style={{ margin: 0, wordBreak: 'break-all' }}>{value}</dd>
          </Fragment>
        ))}
      </dl>
    </Space>
  );
}

function Json({ value }: { value: unknown }) {
  const text = JSON.stringify(value, null, 2);
  const parts = text.split(/("(?:[^"\\]|\\.)*")(\s*:)?/g);
  return (
    <pre style={{ margin: 0, paddingLeft: 12, borderLeft: '1px solid var(--color-border-2)', font: 'inherit', whiteSpace: 'pre-wrap' }}>
      {parts.map((part, i) => {
        if (part === undefined || part === '') return null;
        if (i % 3 === 1) {
          const isKey = parts[i + 1] !== undefined;
          return <span key={i} style={isKey ? { fontWeight: 700 } : { color: ACCENT }}>{part}</span>;
        }
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </pre>
  );
}
