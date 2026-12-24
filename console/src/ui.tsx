// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import {
  ActionIcon, Alert, Badge, Button, Card, Group, Modal, Pagination, SegmentedControl, Select, SimpleGrid, Skeleton, Stack, Table, Text, TextInput, Tooltip,
} from '@mantine/core';
import { type CSSProperties, Fragment, type ReactNode, type RefObject, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronRight, Copy, EMPTY_ICON, Info, Search } from './icons';
import { Navigation, SectionContext, routeHref } from './ui/context';
import { useCopy } from './ui/copy';
import { type ToastOptions, notice, updateToast } from './ui/notices';
import { Loading } from './ui/Loading';
import { shownGrants, useChoices } from './ui/principals';

export const useGo = () => useContext(Navigation);

export function useTitle(title: string) {
  useEffect(() => {
    if (!title) return;  // still loading: keep the tab's title until the real name arrives
    // The landing pages carry the product name; every other tab carries only its page
    document.title = title === 'Overview' || title === 'Sign in' ? 'Context Gateway' : title;
  }, [title]);
}

// An empty label or title is a name still loading: a placeholder holds its place, so a raw id never shows before it
interface Crumb { label: string; to?: [string, string?] }
const loading = (text: string, height: number, width: number) => text || <Skeleton component="span" display="inline-block" height={height} width={width} />;
const href = ([page, id]: [string, string?]) => routeHref(page, id);

function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  const go = useContext(Navigation);
  return (
    <nav aria-label="Breadcrumb">
      <ol className="crumbs">
        {crumbs.map((c, i) => (
          <li key={i} aria-current={i === crumbs.length - 1 ? 'page' : undefined}>
            {c.to ? <a href={href(c.to)} onClick={(e) => { e.preventDefault(); go(...c.to!); }}>{loading(c.label, 10, 80)}</a> : loading(c.label, 10, 80)}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function Page(props: {
  title: string; heading?: ReactNode; description?: ReactNode; actions?: ReactNode; crumbs?: Crumb[]; tabs?: ReactNode; children: ReactNode;
  jump?: boolean;
}) {
  useTitle(props.title);
  const section = useContext(SectionContext);
  const root = useRef<HTMLDivElement>(null);
  return (
    <div className="page" ref={root}>
      {props.crumbs && <Breadcrumbs crumbs={props.crumbs} />}
      <header className="page-head">
        <div style={{ flex: 1, minWidth: 240 }}>
          <h1>{props.heading ?? (props.title || loading(props.title, 26, 220))}</h1>
          {props.description && <p>{props.description}</p>}
        </div>
        {props.actions && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>{props.actions}</div>}
      </header>
      <div className="page-rule" aria-hidden="true" />
      {props.tabs && <div className="page-tabs" aria-label={section}>{props.tabs}</div>}
      {props.jump !== false && <SectionNav root={root} />}
      <Stack gap={32}>{props.children}</Stack>
    </div>
  );
}

export function ViewSwitch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <SegmentedControl value={value} onChange={onChange} aria-label="View" data={[{ value: 'cards', label: 'Cards' }, { value: 'table', label: 'Table' }]} />;
}

// Pages with three or more framed sections get a bar that jumps to each and marks the one in view
function SectionNav({ root }: { root: RefObject<HTMLDivElement | null> }) {
  const [titles, setTitles] = useState<string[]>([]);
  const [current, setCurrent] = useState(0);
  const picked = useRef(false);  // a clicked section stays marked until you scroll yourself
  const heads = () => [...(root.current?.querySelectorAll<HTMLElement>('.boxed > .section-head h2') ?? [])];
  // Runs after every render on purpose: the section titles come from the page's DOM, which changes without any prop
  // oxlint-disable-next-line react/exhaustive-deps
  useEffect(() => {
    const found = heads().map((h) => h.textContent ?? '');
    if (found.join() !== titles.join()) setTitles(found);
  });
  useEffect(() => {
    const scroller = root.current?.closest('.main');
    const release = () => { picked.current = false; };
    const mark = () => {
      if (picked.current) return;
      const passed = heads().filter((h) => h.getBoundingClientRect().top < 200).length;
      setCurrent(Math.max(0, passed - 1));
    };
    scroller?.addEventListener('scroll', mark, { passive: true });
    scroller?.addEventListener('wheel', release, { passive: true });
    scroller?.addEventListener('touchmove', release, { passive: true });
    return () => {
      scroller?.removeEventListener('scroll', mark);
      scroller?.removeEventListener('wheel', release);
      scroller?.removeEventListener('touchmove', release);
    };
  // The listeners attach once; heads() reads the live DOM when they fire
  // oxlint-disable-next-line react/exhaustive-deps
  }, []);
  if (titles.length < 3) return null;
  return (
    <nav className="jump" aria-label="Sections">
      {titles.map((t, i) => (
        <button key={t} type="button" aria-current={i === current || undefined}
          onClick={() => { picked.current = true; heads()[i]?.closest('.boxed')?.scrollIntoView({ behavior: 'smooth' }); setCurrent(i); }}>{t}</button>
      ))}
    </nav>
  );
}

export function Section({ title, description, actions, children, split, footer }: {
  title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; split?: boolean; footer?: ReactNode;
}) {
  const head = (title || actions) && (
    <div className="section-head">
      <div style={{ flex: 1, minWidth: 0 }}>
        {title && <h2>{title}</h2>}
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="section-actions">{actions}</div>}
    </div>
  );
  // `split` joins a surrounding .split-form; a card section draws its own frame
  if (!split) return <section className="boxed">{head}<div className="section-body">{children}</div>{footer && <div className="section-foot">{footer}</div>}</section>;
  return (
    <section className="split-box">
      <div className="split">{head || <div />}<div style={{ minWidth: 0 }}>{children}</div></div>
    </section>
  );
}

// Headline figures in one card, a rule between each; an item with onClick opens what it counts
export function Summary({ items, title = 'Summary', aside, min, columns }: {
  min?: number; columns?: number; items: { label: string; info: string; value: ReactNode; extra?: ReactNode; badge?: ReactNode; onClick?: () => void }[]; title?: string; aside?: ReactNode;
}) {
  return (
    <Card className="summary">
      <h2>{title}</h2>
      {aside && <div className="summary-aside">{aside}</div>}
      <div className="summary-clip">
        <div className="summary-row" data-cols={columns} style={min ? ({ '--summary-min': `${min}px` } as CSSProperties) : undefined}>
          {items.map((item) => (
            <div key={item.label} className="summary-item">
              <span className="summary-label">
                {item.label}
                <Tooltip label={item.info} multiline maw={260}>
                  <span tabIndex={0} role="img" aria-label={item.info}><Info size={14} /></span>
                </Tooltip>
                {item.badge}
              </span>
              <span className="summary-value">
                {item.onClick ? <button type="button" onClick={item.onClick} aria-label={`Open ${item.label}`}>{item.value}</button> : item.value}
                {item.extra}
              </span>
            </div>
          ))}
        </div>
      </div>
    </Card>
  );
}

export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="facts">
      {items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

export function Meta({ items }: { items: ReactNode[] }) {
  const shown = items.filter((item) => item !== null && item !== undefined && item !== false && item !== '');
  return <span className="meta">{shown.map((item, i) => <span key={i}>{item}</span>)}</span>;
}

export function TimeAgo({ iso, action }: { iso?: string | null; action?: ReactNode }) {
  const valid = !!iso && !Number.isNaN(new Date(iso).getTime());
  const text = <>{action && <>{action} </>}{relativeTime(iso)}</>;
  return valid
    ? <Tooltip label={new Date(iso!).toLocaleString()}><time dateTime={iso!}>{text}</time></Tooltip>
    : <span style={{ color: 'var(--app-muted)' }}>{text}</span>;
}

export function CopyButton({ value, label = 'Copy', onCopy }: { value: string; label?: string; onCopy?: () => void }) {
  const [copied, copy] = useCopy();
  return (
    <Tooltip label={copied ? 'Copied' : label}>
      <ActionIcon aria-label={label} onClick={() => { copy(value); onCopy?.(); }}>
        {copied ? <Check size={14} /> : <Copy size={14} />}
      </ActionIcon>
    </Tooltip>
  );
}

export function CodeBlock({ code, style, onCopy, copy }: { code: string; style?: CSSProperties; onCopy?: () => void; copy?: string }) {
  return (
    <div className="code-wrap" style={style}>
      <pre className="code" tabIndex={0}>{code}</pre>
      <span className="code-copy"><CopyButton value={copy ?? code} onCopy={onCopy} /></span>
    </div>
  );
}

interface EmptyState { icon?: ReactNode; art?: string; title: string; description?: ReactNode; action?: ReactNode }

export function EmptyBlock({ icon, art, title, description, action }: EmptyState) {
  const Pic = art ? EMPTY_ICON[art] : undefined;
  return (
    <Card padding={0}>
      <div className="empty">
        {(Pic || icon) && <div className="empty-icon" aria-hidden="true">{Pic ? <Pic size={26} /> : icon}</div>}
        <h3>{title}</h3>
        {description && <p>{description}</p>}
        {action && <div style={{ marginTop: 10 }}>{action}</div>}
      </div>
    </Card>
  );
}

export function ErrorBlock({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <Alert color="red" variant="light" title="Something went wrong">
      {error}
      {onRetry && <div style={{ marginTop: 8 }}><Button size="xs" variant="default" onClick={onRetry}>Try again</Button></div>}
    </Alert>
  );
}


interface ListState { loading: boolean; error?: string; count: number; filtered: number }

export function ListShell(props: {
  state: ListState; search?: string; onSearch?: (value: string) => void; placeholder?: string; empty: EmptyState;
  toolbar?: ReactNode; children: ReactNode; onClear?: () => void;
}) {
  const { loading, error, count, filtered } = props.state;
  let body = props.children;
  if (error) body = <ErrorBlock error={error} />;
  else if (loading) body = <Loading />;
  else if (count === 0) body = <EmptyBlock {...props.empty} />;
  else if (filtered === 0) {
    const clear = () => { props.onSearch?.(''); props.onClear?.(); };
    body = <EmptyBlock art="noMatches" title="No matches" description="Try another search or filter."
      action={<Button variant="default" onClick={clear}>Clear filters</Button>} />;
  }
  return (
    <div className="list-box">
      {(loading || error || count > 0) && (
        <div className="toolbar">
          {props.onSearch && (
            <TextInput leftSection={<Search size={14} />} placeholder={props.placeholder} value={props.search}
              aria-label={props.placeholder} onChange={(e) => props.onSearch?.(e.currentTarget.value)} w={280} maw="100%" />
          )}
          {props.toolbar}
        </div>
      )}
      {body}
    </div>
  );
}

type Key = string | number;
type Direction = 'asc' | 'desc';

export function useListing<T>(items: T[], options: {
  search: (item: T) => (string | null | undefined)[];
  sorts: Record<string, (item: T) => Key>;
  sort: [string, Direction];
  pageSize?: number;
}) {
  const [search, setSearchValue] = useState('');
  const [[column, direction], setSort] = useState(options.sort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(options.pageSize ?? 10);
  const filtered = useMemo(() => {
    const found = items.filter((item) => matches(search, ...options.search(item)));
    const key = options.sorts[column];
    const order = direction === 'asc' ? 1 : -1;
    return key ? [...found].sort((a, b) => (key(a) < key(b) ? -order : key(a) > key(b) ? order : 0)) : found;
  }, [items, search, column, direction, options]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pages);
  return {
    search, filtered, column, direction, page: current, pages, pageSize,
    rows: filtered.slice((current - 1) * pageSize, current * pageSize),
    setSearch: (value: string) => { setSearchValue(value); setPage(1); },
    setPage,
    setPageSize: (size: number) => { setPageSize(size); setPage(1); },
    toggleSort: (key: string) => setSort(([c, d]) => [key, c === key && d === 'asc' ? 'desc' : 'asc']),
  };
}
export type Listing<T> = ReturnType<typeof useListing<T>>;

export interface Column<T> {
  key: string; title: ReactNode; render: (row: T) => ReactNode; sortable?: boolean; width?: number | string;
  align?: 'left' | 'right';
}

/** The id of a row's opened details, which its caret button controls. */
export const detailsId = (key: string) => `details-${key.replace(/[^\w-]/g, '_')}`;

/** The one way into a row's details: a real button, so a keyboard and a screen reader can open it as well as the row click. */
export function RowCaret({ rowKey, name, open, onToggle }: { rowKey: string; name: string; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="row-caret" data-open={open || undefined} aria-expanded={open} aria-controls={open ? detailsId(rowKey) : undefined}
      aria-label={`${open ? 'Hide' : 'Show'} details for ${name}`} onClick={(e) => { e.stopPropagation(); onToggle(); }}>
      <ChevronRight size={14} aria-hidden="true" />
    </button>
  );
}

export function DataTable<T>({ columns, rows, rowKey, onRowClick, listing, label, expanded, minWidth }: {
  columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string; onRowClick?: (row: T) => void; listing?: Listing<T>;
  label: string; expanded?: (row: T) => ReactNode | null;
  /** Width in px below which the table scrolls sideways instead of squeezing its nowrap cells. */
  minWidth?: number;
}) {
  const shown = listing ? listing.rows : rows;
  const total = listing ? listing.filtered.length : rows.length;
  return (
    <div className="table-wrap">
      <Table.ScrollContainer minWidth={0} type="native">
        <Table aria-label={label} highlightOnHover={!!onRowClick} className="table-stack" role="table" w="100%" style={minWidth ? { '--table-min': `${minWidth}px` } as CSSProperties : undefined}>
          <Table.Thead>
            <Table.Tr role="row">
              {columns.map((c) => {
                const active = listing?.column === c.key;
                return (
                  <Table.Th key={c.key} role="columnheader" style={{ width: c.width, textAlign: c.align }}
                    aria-sort={active ? (listing!.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {c.sortable && listing ? (
                      <button type="button" className="sort-button" data-active={active || undefined} data-align={c.align}
                        onClick={() => listing.toggleSort(c.key)}>
                        {c.title}
                        {active && (listing.direction === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}
                      </button>
                    ) : c.title}
                  </Table.Th>
                );
              })}
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {shown.map((row) => {
              const below = expanded ? expanded(row) : null;  // a row opened in place, below its own
              return (
                <Fragment key={rowKey(row)}>
                  <Table.Tr role="row" data-clickable={onRowClick ? true : undefined} data-open={below ? true : undefined}
                    tabIndex={onRowClick ? 0 : undefined}
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    onKeyDown={onRowClick ? (e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onRowClick(row); }
                    } : undefined}>
                    {columns.map((c) => (
                      <Table.Td key={c.key} role="cell" data-label={typeof c.title === 'string' ? c.title : undefined} style={{ textAlign: c.align }} data-align={c.align}>{c.render(row)}</Table.Td>
                    ))}
                  </Table.Tr>
                  {below && <Table.Tr className="row-expanded"><Table.Td colSpan={columns.length}><div id={detailsId(rowKey(row))} role="region" aria-label="Details">{below}</div></Table.Td></Table.Tr>}
                </Fragment>
              );
            })}
          </Table.Tbody>
        </Table>
      </Table.ScrollContainer>
      {listing && total > 10 && (
        <div className="table-foot">
          <span className="tabular">
            {(listing.page - 1) * listing.pageSize + 1}–{Math.min(listing.page * listing.pageSize, total)} of {total}
          </span>
          <div className="table-pager">
            <label className="table-rows">
              <span>Rows</span>
              <Select size="xs" w={72} aria-label="Rows per page" value={String(listing.pageSize)} data={['10', '25', '50']}
                comboboxProps={{ width: 72, position: 'top' }} onChange={(v) => v && listing.setPageSize(Number(v))} />
            </label>
            {listing.pages > 1 && (
              <Pagination size="sm" gap={2} total={listing.pages} value={listing.page} onChange={listing.setPage}
                getControlProps={(control) => ({ 'aria-label': control === 'previous' ? 'Previous page' : control === 'next' ? 'Next page' : undefined })} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export const matches = (search: string, ...fields: (string | null | undefined)[]) =>
  !search.trim() || fields.some((f) => f?.toLowerCase().includes(search.trim().toLowerCase()));

/** The console's one message for the result of an action: a toast, kept in the bell. */
export const toast = (kind: 'success' | 'error' | 'warning' | 'info', text: string, title?: string) => { notice({ kind, text, title }); };

/** Run an action and say how it went. One that takes more than a moment shows a loading toast that turns into the result. */
export async function notify<T>(work: Promise<T>, success: string, loadingText = 'Working\u2026'): Promise<T | undefined> {
  let pending: string | undefined;
  const slow = window.setTimeout(() => { pending = notice({ kind: 'loading', text: loadingText, quiet: true }); }, 700);
  const settle = (o: ToastOptions) => { window.clearTimeout(slow); if (pending) updateToast(pending, o); else notice(o); };
  try {
    const result = await work;
    settle({ kind: 'success', text: success });
    return result;
  } catch (e) {
    settle({ kind: 'error', text: (e as Error).message });
  }
}

export function relativeTime(iso?: string | null): string {
  if (!iso || Number.isNaN(new Date(iso).getTime())) return 'Never';
  const seconds = Math.round((new Date(iso).getTime() - Date.now()) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [['year', 31536000], ['month', 2592000], ['day', 86400],
    ['hour', 3600], ['minute', 60]];
  const format = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
  }
  return 'just now';
}

export interface ConfirmState {
  title: string; body: ReactNode; label: string; danger?: boolean;
  /** Rejecting shows the message in the dialog, with a Retry; resolving closes it. */
  run: () => void | Promise<unknown>;
  icon?: ReactNode; subtitle?: string; details?: [string, ReactNode][];
}

/** The console's one dialog, which every popup is built on; it cannot be closed while it works. */
export function Dialog(props: {
  opened: boolean; onClose: () => void; title?: ReactNode; subtitle?: ReactNode; icon?: ReactNode; busy?: boolean;
  error?: string; size?: 'sm' | 'md' | 'lg'; footer: ReactNode; children?: ReactNode;
}) {
  const locked = !!props.busy;
  return (
    <Modal opened={props.opened} onClose={props.onClose} size={props.size ?? 'md'} withCloseButton={!locked}
      closeOnClickOutside={!locked} closeOnEscape={!locked} trapFocus returnFocus
      title={(
        <span className="dialog-head">
          {props.icon}
          <span><b>{props.title}</b>{props.subtitle && <small>{props.subtitle}</small>}</span>
        </span>
      )}>
      <Stack gap="md" aria-busy={locked}>
        {props.children}
        {props.error && <p className="dialog-error" role="alert">{props.error}</p>}
      </Stack>
      <div className="dialog-foot">{props.footer}</div>
    </Modal>
  );
}

export function Confirm({ state, onClose }: { state: ConfirmState | null; onClose: () => void }) {
  const last = useRef(state);
  if (state) last.current = state;  // kept while the dialog fades out
  const shown = state ?? last.current;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { setError(''); }, [state]);
  const go = async () => {
    setBusy(true);
    setError('');
    try {
      await shown?.run();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog opened={!!state} onClose={onClose} busy={busy} error={error} icon={shown?.icon} title={shown?.title}
      subtitle={shown?.subtitle} footer={(
        <>
          <Button variant="default" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button color={shown?.danger ? 'red' : undefined} loading={busy} onClick={go}>{error ? 'Retry' : shown?.label}</Button>
        </>
      )}>
      <Text size="sm" c="dimmed">{shown?.body}</Text>
      {shown?.details && (
        <dl className="dialog-details">
          {shown.details.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
        </dl>
      )}
    </Dialog>
  );
}

const grantLabel = (g: string) => (g === '*' ? 'Everyone' : g);

export function Grants({ value, empty = 'No one' }: { value: string[]; empty?: string }) {
  const choices = useChoices();
  const shown = shownGrants(value, new Set(choices?.people ?? []));
  if (!shown.length) return <Text size="sm" c="dimmed" component="span">{empty}</Text>;
  return <Group gap={4} component="span">{shown.map((g) => <Badge key={g} color="gray" variant="light">{grantLabel(g)}</Badge>)}</Group>;
}

export function FormGrid({ children }: { children: ReactNode }) {
  return <SimpleGrid className="form-grid" cols={{ base: 1, md: 2 }} spacing="lg" verticalSpacing="lg">{children}</SimpleGrid>;
}

export function Quiet({ text }: { text: string }) {
  return <Text size="sm" c="dimmed" ta="center" py={40}>{text}</Text>;
}

export function Panel({ title, aside, children, span }: { title: string; aside?: ReactNode; children: ReactNode; span?: number }) {
  return (
    <Card style={span ? { gridColumn: `span ${span}` } : undefined} className="panel">
      <Group justify="space-between" gap="sm" className="panel-head">
        <Text className="panel-title">{title}</Text>
        {aside}
      </Group>
      {children}
    </Card>
  );
}
