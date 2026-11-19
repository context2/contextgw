// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The audit trail, laid out like Agent Manager's audit logs: a time range, search and column filters, rows that open
// into the full record, and each record's OpenTelemetry trace.
import {
  Alert, Box, Button, Card, Checkbox, Chip, Divider, DrawerPanel, IconButton, ListItemText, ListingTable, Menu, MenuItem, SearchBar,
  Select, Skeleton, Stack, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@wso2/oxygen-ui';
import {
  ArrowDownWideNarrow, ArrowUpNarrowWide, ChevronRight, Copy, Download, ListFilter, RefreshCw, ScrollText,
} from '@wso2/oxygen-ui-icons-react';
import { Fragment, type ReactNode, useMemo, useState } from 'react';
import { type AuditRecord, useApi } from '../api';
import { ACCENT, Accent, Page, useListing } from '../ui';

const RANGES: { id: string; label: string; minutes: number | null }[] = [
  { id: '15m', label: 'Last 15 minutes', minutes: 15 },
  { id: '1h', label: 'Last hour', minutes: 60 },
  { id: '24h', label: 'Last 24 hours', minutes: 1440 },
  { id: '7d', label: 'Last 7 days', minutes: 10080 },
  { id: '30d', label: 'Last 30 days', minutes: 43200 },
  { id: 'all', label: 'All time', minutes: null },
];
const LIMIT = 1000;

type Status = 'Succeeded' | 'Denied' | 'Failed';
const status = (r: AuditRecord): Status => (!r.error ? 'Succeeded' : r.error === 'forbidden' ? 'Denied' : 'Failed');
const COLUMNS = {
  status: { label: 'Status', value: status },
  agent: { label: 'Agent', value: (r: AuditRecord) => r.agent },
  user: { label: 'User', value: (r: AuditRecord) => r.user ?? 'No user' },
  op: { label: 'Action', value: (r: AuditRecord) => r.op },
};
type Column = keyof typeof COLUMNS;

/** Every request, including denials: who called what, which spaces and documents it touched, each policy decision,
 * and the trace it ran in. Never content, queries or tokens. */
export default function Audit() {
  const [range, setRange] = useState('24h');
  const [anchor, setAnchor] = useState(() => new Date()); // the end of the window; refresh moves it to now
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

  return (
    <Page title="Audit Log" icon={<ScrollText size={22} />}
      description="Every request, including denials. Content, queries and tokens are never logged.">
      <Card variant="outlined" sx={{ overflow: 'hidden' }}>
        <Stack direction={{ xs: 'column', md: 'row' }} spacing={1.5} sx={{ p: 2, alignItems: { md: 'center' } }}>
          <Select size="small" value={range} onChange={(e) => { setRange(e.target.value as string); setAnchor(new Date()); }}
            inputProps={{ 'aria-label': 'Time range' }} sx={{ minWidth: 180, borderRadius: 5 }}>
            {RANGES.map((r) => <MenuItem key={r.id} value={r.id}>{r.label}</MenuItem>)}
          </Select>
          <SearchBar width="standard" size="small" placeholder="Search audit logs" value={list.search}
            onChange={(e) => list.setSearch(e.target.value)} />
          <Box sx={{ flex: 1 }} />
          <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
            <ToggleButtonGroup size="small" exclusive value={zone} onChange={(_e, next) => next && setZone(next)}
              aria-label="Time zone" sx={{ mr: 1, '& .MuiToggleButton-root': { textTransform: 'none' } }}>
              <ToggleButton value="utc" sx={{ px: 1.5, py: 0.25 }}>UTC</ToggleButton>
              <ToggleButton value="local" sx={{ px: 1.5, py: 0.25 }}>Local</ToggleButton>
            </ToggleButtonGroup>
            <Action title="Download as JSON lines" onClick={download} disabled={list.filtered.length === 0}>
              <Download size={18} />
            </Action>
            <Action title={list.direction === 'desc' ? 'Newest first' : 'Oldest first'}
              onClick={() => list.setSort('when', list.direction === 'desc' ? 'asc' : 'desc')}>
              {list.direction === 'desc' ? <ArrowDownWideNarrow size={18} /> : <ArrowUpNarrowWide size={18} />}
            </Action>
            <Action title="Refresh" onClick={refresh}><RefreshCw size={18} /></Action>
          </Stack>
        </Stack>
        <Divider />
        <Stack direction="row" spacing={1.5} divider={<Divider orientation="vertical" flexItem />}
          sx={{ px: 2, py: 1.25, alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
          <Typography variant="body2" color="text.secondary">
            {records.loading ? 'Loading events…' : `${all.length}${all.length === LIMIT ? '+' : ''} events loaded`}
          </Typography>
          {since && (
            <Chip size="small" variant="outlined" onDelete={() => setRange('all')}
              label={`Time range: ${time(since.toISOString())} – ${time(anchor.toISOString())}`} />
          )}
          {(Object.keys(COLUMNS) as Column[]).filter((c) => filters[c].length > 0).map((c) => (
            <Chip key={c} size="small" variant="outlined" onDelete={() => setFilters({ ...filters, [c]: [] })}
              label={`${COLUMNS[c].label}: ${filters[c].join(', ')}`} />
          ))}
        </Stack>
        <Divider />

        {records.error ? <Box sx={{ p: 2 }}><Alert severity="error">{records.error}</Alert></Box>
          : records.loading && !records.data ? (
            <Stack spacing={1} sx={{ p: 2 }}>{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} height={44} />)}</Stack>
          ) : (
            <ListingTable.Container disablePaper>
              <ListingTable>
                <ListingTable.Head>
                  <ListingTable.Row>
                    <ListingTable.Cell padding="checkbox" />
                    <ListingTable.Cell sx={{ fontWeight: 600 }}>Time</ListingTable.Cell>
                    {(Object.keys(COLUMNS) as Column[]).map((c) => (
                      <ListingTable.Cell key={c} sx={{ fontWeight: 600 }}>
                        <ColumnFilter label={COLUMNS[c].label} options={[...new Set(all.map(COLUMNS[c].value))].sort()}
                          chosen={filters[c]} onChange={(next) => setFilters({ ...filters, [c]: next })} />
                      </ListingTable.Cell>
                    ))}
                  </ListingTable.Row>
                </ListingTable.Head>
                <ListingTable.Body>
                  {list.direction === 'asc' && list.rows.length > 0 && list.rows[0] === list.filtered[0]
                    && <Edge text="Start of the selected time range" />}
                  {list.rows.map((r) => (
                    <ListingTable.Row key={r.request_id} hover selected={open?.request_id === r.request_id} tabIndex={0}
                      aria-label={`Open details for ${r.op} by ${r.agent}`} onClick={() => setOpen(r)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setOpen(r);
                        }
                      }}
                      sx={{ cursor: 'pointer' }}>
                      <ListingTable.Cell padding="checkbox">
                        <Box aria-hidden="true" sx={{ color: ACCENT, display: 'flex', justifyContent: 'center' }}>
                          <ChevronRight size={16} />
                        </Box>
                      </ListingTable.Cell>
                      <ListingTable.Cell sx={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>{time(r.ts)}</ListingTable.Cell>
                      <ListingTable.Cell><StatusChip value={status(r)} /></ListingTable.Cell>
                      <ListingTable.Cell sx={{ fontFamily: 'monospace' }}>{r.agent}</ListingTable.Cell>
                      <ListingTable.Cell sx={{ fontFamily: 'monospace', color: r.user ? undefined : 'text.secondary' }}>
                        {r.user ?? '—'}
                      </ListingTable.Cell>
                      <ListingTable.Cell sx={{ fontFamily: 'monospace' }}>{r.op}</ListingTable.Cell>
                    </ListingTable.Row>
                  ))}
                  {list.rows.length === 0 && (
                    <ListingTable.Row>
                      <ListingTable.Cell colSpan={6}>
                        <ListingTable.EmptyState illustration={<Accent><ScrollText size={56} /></Accent>}
                          title={all.length === 0 ? 'No events in this time range' : 'No events match your search'}
                          description={all.length === 0 ? 'Choose a longer time range, or wait for agents to call the gateway.'
                            : 'Try a different keyword, or clear the filters.'} />
                      </ListingTable.Cell>
                    </ListingTable.Row>
                  )}
                  {list.direction === 'desc' && list.rows.length > 0 && list.rows.at(-1) === list.filtered.at(-1)
                    && <Edge text="End of the selected time range" />}
                </ListingTable.Body>
              </ListingTable>
            </ListingTable.Container>
          )}
        {list.pagination && <><Divider />{list.pagination}</>}
      </Card>
      <DrawerPanel open={!!open} onClose={() => setOpen(null)} width={600}>
        <DrawerPanel.Header>
          <DrawerPanel.Title icon={<ScrollText size={20} />}>Request details</DrawerPanel.Title>
          <DrawerPanel.Actions><DrawerPanel.CloseButton /></DrawerPanel.Actions>
        </DrawerPanel.Header>
        <DrawerPanel.Body>{open && <Details record={open} time={time} />}</DrawerPanel.Body>
      </DrawerPanel>
    </Page>
  );
}

/** `2026-11-19 06:48:29.779`, in UTC or this browser's zone. */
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
    <Tooltip title={title} placement="top" arrow>
      <span>
        <IconButton size="small" aria-label={title} onClick={onClick} disabled={disabled} sx={{ color: ACCENT }}>
          {children}
        </IconButton>
      </span>
    </Tooltip>
  );
}

function Edge({ text }: { text: string }) {
  return (
    <ListingTable.Row>
      <ListingTable.Cell colSpan={6} align="center" sx={{ py: 1.25, bgcolor: 'action.hover' }}>
        <Typography variant="caption" color="text.secondary">{text}</Typography>
      </ListingTable.Cell>
    </ListingTable.Row>
  );
}

function StatusChip({ value }: { value: Status }) {
  const color = value === 'Succeeded' ? 'success' : value === 'Denied' ? 'warning' : 'error';
  return <Chip size="small" variant={value === 'Succeeded' ? 'outlined' : 'filled'} color={color} label={value} />;
}

/** A column header with a filter menu: tick the values to show. */
function ColumnFilter({ label, options, chosen, onChange }: {
  label: string; options: string[]; chosen: string[]; onChange: (next: string[]) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const toggle = (value: string) =>
    onChange(chosen.includes(value) ? chosen.filter((v) => v !== value) : [...chosen, value]);
  return (
    <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
      <span>{label}</span>
      <Tooltip title={`Filter by ${label.toLowerCase()}`} placement="top" arrow>
        <IconButton size="small" aria-label={`Filter by ${label.toLowerCase()}`} onClick={(e) => setAnchor(e.currentTarget)}
          sx={{ color: ACCENT, opacity: chosen.length ? 1 : 0.7 }}>
          <ListFilter size={16} />
        </IconButton>
      </Tooltip>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
        {options.length === 0 && <MenuItem disabled>Nothing to filter yet</MenuItem>}
        {options.map((o) => (
          <MenuItem key={o} dense onClick={() => toggle(o)}>
            <Checkbox size="small" checked={chosen.includes(o)} sx={{ p: 0.5, mr: 1 }} />
            <ListItemText primary={o} slotProps={{ primary: { sx: { fontFamily: 'monospace', fontSize: 13 } } }} />
          </MenuItem>
        ))}
        {chosen.length > 0 && [
          <Divider key="rule" />,
          <MenuItem key="clear" dense onClick={() => onChange([])}>Clear filter</MenuItem>,
        ]}
      </Menu>
    </Stack>
  );
}

/** The whole record, field by field, with a copy of it as JSON. */
function Details({ record, time }: { record: AuditRecord; time: (iso: string) => string }) {
  const [copied, setCopied] = useState(false);
  const fields = useMemo(() => {
    const rows: [string, ReactNode][] = [
      ['requestId', record.request_id],
      ['time', `${time(record.ts)} (${record.ts})`],
      ['agent', record.agent],
      ['user', record.user ?? '—'],
      ['action', record.op],
      ['status', record.error ? `${status(record).toLowerCase()} · ${record.error}` : 'success'],
      ['spaces', record.spaces.join(', ') || '—'],
      ['documents', record.document_ids.join(', ') || '—'],
    ];
    if (record.policy) rows.push(['policy', <Json key="policy" value={record.policy} />]);
    rows.push(['traceId', record.trace_id ?? '— (recorded before tracing was on)'], ['spanId', record.span_id ?? '—']);
    // Every other field the gateway recorded, so the drawer shows the whole record.
    const shown = new Set(['ts', 'request_id', 'agent', 'user', 'op', 'error', 'spaces', 'document_ids', 'policy',
      'trace_id', 'span_id']);
    for (const [key, value] of Object.entries(record)) {
      if (shown.has(key) || value === undefined || value === null) continue;
      const label = key.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());
      rows.push([label, typeof value === 'object' ? <Json key={key} value={value} /> : String(value)]);
    }
    return rows;
  }, [record, time]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(record, null, 2));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked: the fields are still selectable
    }
  };
  return (
    <Stack spacing={2}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
        <StatusChip value={status(record)} />
        <Button size="small" variant="outlined" startIcon={<Copy size={16} />} onClick={copy}>
          {copied ? 'Copied' : 'Copy as JSON'}
        </Button>
      </Stack>
      <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'max-content minmax(0, 1fr)', columnGap: 3,
        rowGap: 1, fontFamily: 'monospace', fontSize: 14 }}>
        {fields.map(([key, value]) => (
          <Fragment key={key}>
            <Box component="dt" sx={{ color: 'text.secondary' }}>{key}</Box>
            <Box component="dd" sx={{ m: 0, wordBreak: 'break-all' }}>{value}</Box>
          </Fragment>
        ))}
      </Box>
    </Stack>
  );
}

/** A small JSON value, indented, with keys bold and strings in the accent color. */
function Json({ value }: { value: unknown }) {
  const text = JSON.stringify(value, null, 2);
  const parts = text.split(/("(?:[^"\\]|\\.)*")(\s*:)?/g);
  return (
    <Box component="pre" sx={{ m: 0, pl: 1.5, borderLeft: 1, borderColor: 'divider', font: 'inherit', whiteSpace: 'pre-wrap' }}>
      {parts.map((part, i) => {
        if (part === undefined || part === '') return null;
        if (i % 3 === 1) {
          const isKey = parts[i + 1] !== undefined;
          return <Box key={i} component="span" sx={isKey ? { fontWeight: 700 } : { color: ACCENT }}>{part}</Box>;
        }
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </Box>
  );
}
