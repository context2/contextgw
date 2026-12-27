// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The pages' shared pieces: the page frame, sections, the data grid card, empty and error states, dialogs and toasts.
import { Banner, Breadcrumbs as KumoBreadcrumbs, LayerCard, Surface, Empty as KumoEmpty, Pagination, Table, Text as KumoText } from '@cloudflare/kumo';
import {
  ActionIcon, Badge, Button, DirtyActions, Group, Modal, SimpleGrid, Stack, Text, TextInput, Tooltip, useMediaQuery,
} from './ui/kit';
import { type CSSProperties, Fragment, type ReactNode, type RefObject, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronRight, Copy, Search } from './icons';
import { Navigation, SectionContext, routeHref } from './ui/context';
import { useCopy } from './ui/copy';
import { notice } from './ui/notices';
import { EmptyIcon } from './ui/EmptyArt';
import { InlineBone, TableRows } from './ui/Loading';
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
const loading = (text: string, height: number, width: number) => text || <InlineBone w={width} h={height} />;
const href = ([page, id]: [string, string?]) => routeHref(page, id);

function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  const go = useContext(Navigation);
  const trail: Crumb[] = [{ label: 'Overview', to: ['overview'] }, ...crumbs];
  return (
    <div className="crumbs" role="presentation" onClick={(e) => {
      const a = (e.target as HTMLElement).closest('a');
      const hit = a && trail.find((c) => c.to && a.getAttribute('href') === href(c.to));
      if (hit?.to && !(e.metaKey || e.ctrlKey || e.shiftKey)) { e.preventDefault(); go(...hit.to); }
    }}>
      <KumoBreadcrumbs>
        {trail.map((c, i) => {
          const last = i === trail.length - 1;
          return (
            <Fragment key={i}>
              {i > 0 && <KumoBreadcrumbs.Separator />}
              {!last && c.to
                ? <KumoBreadcrumbs.Link href={href(c.to)}>{loading(c.label, 10, 80)}</KumoBreadcrumbs.Link>
                : <KumoBreadcrumbs.Current>{loading(c.label, 10, 80)}</KumoBreadcrumbs.Current>}
            </Fragment>
          );
        })}
      </KumoBreadcrumbs>
    </div>
  );
}

// A page: breadcrumbs, the title over a short line, actions on the right
export function Page(props: {
  title: string; heading?: ReactNode; description?: ReactNode; actions?: ReactNode; crumbs?: Crumb[]; tabs?: ReactNode; children: ReactNode;
  jump?: boolean;
  /** An edit page: Discard and Save in the header actions, off until dirty (see DirtyActions). */
  dirty?: boolean; onSave?: () => void; onDiscard?: () => void; saving?: boolean; saveReady?: boolean;
}) {
  const edit = props.onSave && (
    <DirtyActions dirty={props.dirty} saving={props.saving} ready={props.saveReady ?? true} onSave={props.onSave} onDiscard={props.onDiscard} />
  );
  useTitle(props.title);
  const section = useContext(SectionContext);
  const root = useRef<HTMLDivElement>(null);
  return (
    <div className="page" ref={root}>
      {props.crumbs && <Breadcrumbs crumbs={props.crumbs} />}
      <div className="page-head">
        <div>
          <KumoText as="h1" variant="heading1">{props.heading ?? (props.title || loading(props.title, 26, 220))}</KumoText>
          {props.description && <div className="mt-1"><KumoText variant="secondary" size="base">{props.description}</KumoText></div>}
        </div>
        {(props.actions || edit) && <div className="page-actions">{props.actions}{edit}</div>}
      </div>
      {props.tabs && <div className="page-tabs" aria-label={section}>{props.tabs}</div>}
      {props.jump !== false && <SectionNav root={root} />}
      <Stack gap={24}>{props.children}</Stack>
    </div>
  );
}

// Pages with three or more framed sections get a bar that jumps to each and marks the one in view
function SectionNav({ root }: { root: RefObject<HTMLDivElement | null> }) {
  const [titles, setTitles] = useState<string[]>([]);
  const [current, setCurrent] = useState(0);
  const picked = useRef(false);  // a clicked section stays marked until you scroll yourself
  const heads = () => [...(root.current?.querySelectorAll<HTMLElement>('.section-card > .section-head h2') ?? [])];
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
        <Button key={t} size="xs" variant={i === current ? 'filled' : 'default'} aria-current={i === current || undefined} className="shrink-0"
          onClick={() => { picked.current = true; heads()[i]?.closest('.section-card')?.scrollIntoView({ behavior: 'smooth' }); setCurrent(i); }}>{t}</Button>
      ))}
    </nav>
  );
}

// A section as a settings card, Kumo's LayerCard: the title and its line in the header band, actions on the right, the body below
export function Section({ title, description, actions, children, split, footer }: {
  title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; split?: boolean; footer?: ReactNode;
}) {
  return (
    <LayerCard className="section-card min-w-0" data-split={split || undefined}>
      {(title || actions) && (
        <LayerCard.Secondary className="section-head flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1 basis-64">
            {title && <KumoText as="h2" variant="heading3">{title}</KumoText>}
            {description && <div className="mt-0.5"><KumoText variant="secondary" size="sm">{description}</KumoText></div>}
          </div>
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </LayerCard.Secondary>
      )}
      <LayerCard.Primary className="section-body flex min-w-0 flex-col gap-4 [&_[data-table]]:ring-0! [&_[data-table]]:border-0! [&_[data-table]]:shadow-none! [&_[data-table]]:bg-transparent!">
        {children}
        {footer && <div className="section-foot">{footer}</div>}
      </LayerCard.Primary>
    </LayerCard>
  );
}

// Headline figures: the one summary, tiles side by side (see ui/Summary.tsx)
export { SummaryCard as Summary } from './ui/Summary';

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
        {copied ? <Check size={18} /> : <Copy size={18} />}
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

/** An empty list, Kumo's Empty: its icon, a short title, one line, the one action. */
export function EmptyBlock({ art, title, description, action }: EmptyState) {
  return (
    <KumoEmpty className="empty-card" icon={<EmptyIcon art={art} />} title={title}
      description={typeof description === 'string' ? description : undefined}
      contents={<>{description && typeof description !== 'string' && <KumoText variant="secondary" size="sm">{description}</KumoText>}{action}</>} />
  );
}

export function ErrorBlock({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <Banner variant="error" className="error-block" title="Something went wrong" description={error}
      action={onRetry ? <Button size="xs" variant="default" onClick={onRetry}>Try Again</Button> : undefined} />
  );
}

interface ListState { loading: boolean; error?: string; count: number; filtered: number }

/** A list as the data grid card: the search, filters and actions in its toolbar, the grid under it. */
export function ListShell(props: {
  state: ListState; search?: string; onSearch?: (value: string) => void; placeholder?: string; empty: EmptyState;
  toolbar?: ReactNode; children: ReactNode; onClear?: () => void; actions?: ReactNode;
}) {
  const { loading, error, count, filtered } = props.state;
  let body = props.children;
  if (error) body = <ErrorBlock error={error} />;
  else if (loading) body = <TableRows columns={['avatar', 'text', 'badge', 'menu']} rows={5} />;
  else if (count === 0) return <EmptyBlock {...props.empty} />;
  else if (filtered === 0) {
    const clear = () => { props.onSearch?.(''); props.onClear?.(); };
    body = <EmptyBlock art="noMatches" title="No matches" description="Try another search or filter."
      action={<Button variant="default" onClick={clear}>Clear Filters</Button>} />;
  }
  return (
    <div className="flex min-w-0 flex-col gap-3">
      {(props.onSearch || props.toolbar || props.actions) && (
        <div className="flex flex-wrap items-center gap-2">
          {props.onSearch && (
            <TextInput placeholder={props.placeholder} value={props.search} className="w-full max-w-80" aria-label={props.placeholder}
              leftSection={<Search size={16} />} onChange={(e: { currentTarget: { value: string } }) => props.onSearch?.(e.currentTarget.value)} />
          )}
          {props.toolbar}
          {props.actions && <div className="flex flex-wrap items-center gap-2">{props.actions}</div>}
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

/** A tab's count, set apart from its name; nothing while the count is unknown. */
export function TabCount({ n }: { n?: number | string }) {
  return n === undefined || n === '' ? null : <span className="tab-count">{n}</span>;
}

export interface Column<T> {
  key: string; title: ReactNode; render: (row: T) => ReactNode; sortable?: boolean; width?: number | string;
}

/** The id of a row's opened details, which its caret button controls. */
const detailsId = (key: string) => `details-${key.replace(/[^\w-]/g, '_')}`;

/** The one way into a row's details: a real button, so a keyboard and a screen reader can open it as well as the row click. */
export function RowCaret({ rowKey, name, open, onToggle }: { rowKey: string; name: string; open: boolean; onToggle: () => void }) {
  return (
    <ActionIcon size="xs" className="row-caret" data-open={open || undefined} aria-expanded={open} aria-controls={open ? detailsId(rowKey) : undefined}
      aria-label={`${open ? 'Hide' : 'Show'} details for ${name}`} onClick={(e: Event) => { e.stopPropagation(); onToggle(); }}>
      <ChevronRight size={16} aria-hidden="true" style={{ transition: 'transform 120ms ease', transform: open ? 'rotate(90deg)' : 'none' }} />
    </ActionIcon>
  );
}

// The caret and the actions are narrow: they take what their buttons need and the rest goes to the data
const controlWidth = (c: { key: string }) => (c.key === 'open' ? 56 : c.key === 'actions' ? 152 : undefined);

/** A table, Kumo's: one header style, sortable column heads and a rows per page footer past ten rows. `expanded` opens a row in place under it. */
export function DataTable<T>({ columns: cols, rows, rowKey, onRowClick, listing, label, expanded }: {
  columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string; onRowClick?: (row: T) => void; listing?: Listing<T>;
  label: string; expanded?: (row: T) => ReactNode | null;
  /** Kept for the callers that set it: the table scrolls sideways inside its card when it must. */
  minWidth?: number;
}) {
  const shown = listing ? listing.rows : rows;
  const total = listing ? listing.filtered.length : rows.length;
  const open = (row: T) => (e: { target: EventTarget; currentTarget: EventTarget; key: string; preventDefault: () => void }) => {
    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onRowClick?.(row); }
  };
  return (
    <Surface data-table className="min-w-0 overflow-hidden rounded-xl">
      <div className="overflow-x-auto" tabIndex={0}>
        <Table layout="fixed" aria-label={label} style={{ minWidth: cols.reduce((n, c) => n + (controlWidth(c) ?? (typeof c.width === 'number' ? c.width : 140)), 0) }}>
          <Table.Header>
            <Table.Row>
              {cols.map((c) => {
                const active = listing?.column === c.key;
                const canSort = !!(c.sortable && listing);
                return (
                  <Table.Head key={c.key} style={{ width: controlWidth(c) ?? c.width }} aria-sort={active ? (listing!.direction === 'asc' ? 'ascending' : 'descending') : undefined}>
                    {canSort ? (
                      <button type="button" className={`inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-[inherit] ${active ? 'text-kumo-default' : 'text-inherit'}`} onClick={() => listing!.toggleSort(c.key)}>
                        {c.title}
                        <span aria-hidden="true" className="inline-block w-[1ch]">{active ? (listing!.direction === 'asc' ? '↑' : '↓') : ''}</span>
                      </button>
                    ) : c.title}
                  </Table.Head>
                );
              })}
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {shown.map((row) => {
              const below = expanded?.(row) ?? null;
              return (
                <Fragment key={rowKey(row)}>
                  <Table.Row className={onRowClick ? 'cursor-pointer hover:bg-kumo-tint' : undefined} data-open={below ? true : undefined} tabIndex={onRowClick ? 0 : undefined}
                    onClick={onRowClick ? () => onRowClick(row) : undefined} onKeyDown={onRowClick ? open(row) : undefined}>
                    {cols.map((c) => <Table.Cell key={c.key}>{c.render(row)}</Table.Cell>)}
                  </Table.Row>
                  {below && <Table.Row className="row-expanded"><Table.Cell colSpan={cols.length}><div id={detailsId(rowKey(row))} role="region" aria-label="Details">{below}</div></Table.Cell></Table.Row>}
                </Fragment>
              );
            })}
          </Table.Body>
        </Table>
      </div>
      {listing && total > 10 && (
        <div className="border-t border-kumo-hairline px-4 py-3">
          <Pagination page={listing.page} setPage={listing.setPage} perPage={listing.pageSize} totalCount={total}>
            <Pagination.Info />
            <Pagination.PageSize options={[10, 25, 50]} value={listing.pageSize} onChange={(n: number) => listing.setPageSize(n)} />
            <Pagination.Controls />
          </Pagination>
        </div>
      )}
    </Surface>
  );
}

export const matches = (search: string, ...fields: (string | null | undefined)[]) =>
  !search.trim() || fields.some((f) => f?.toLowerCase().includes(search.trim().toLowerCase()));

/** The console's one message for the result of an action: a toast. */
export const toast = (kind: 'success' | 'error' | 'warning' | 'info', text: string, title?: string) => { notice({ kind, text, title }); };

/** Run an action and say how it went, once it is done. */
export async function notify<T>(work: Promise<T>, success: string): Promise<T | undefined> {
  try {
    const result = await work;
    notice({ kind: 'success', text: success });
    return result;
  } catch (e) {
    notice({ kind: 'error', text: (e as Error).message });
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
  const phone = useMediaQuery('(max-width: 599.95px)');
  return (
    <Modal opened={props.opened} fullScreen={phone} onClose={props.onClose} size={props.size ?? 'md'} withCloseButton={!locked}
      closeOnClickOutside={!locked} closeOnEscape={!locked}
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
