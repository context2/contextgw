// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import {
  ActionIcon, Badge, Button, DirtyActions, Group, Modal, SimpleGrid, Skeleton, Stack, Text, Tooltip, useMediaQuery,
} from './ui/kit';
import type { DataGrid } from '@wso2/oxygen-ui';
type GridColDef = DataGrid.GridColDef;
type GridRenderCellParams = DataGrid.GridRenderCellParams;
type GridValidRowModel = DataGrid.GridValidRowModel;
import {
  Alert as MuiAlert, AlertTitle as MuiAlertTitle, Box, Breadcrumbs as MuiBreadcrumbs, Button as MuiButton, Card as MuiCard, IconButton, InputAdornment, Link,
  ListingTable, PageTitle, Paper, Stack as MuiStack, TablePagination, TableSortLabel, TextField, Typography,
  Divider, FormControlLabel, Menu as MuiMenu, MenuItem, Popover as MuiPopover, Switch,
} from '@wso2/oxygen-ui';
import { type CSSProperties, Fragment, type ReactNode, isValidElement, type RefObject, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronRight, Columns, Copy, EyeOff, MoreVertical, Search } from './icons';
import { Navigation, SectionContext, routeHref } from './ui/context';
import { useCopy } from './ui/copy';
import { type ToastOptions, notice, updateToast } from './ui/notices';
import { EmptyArt } from './ui/EmptyArt';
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
  const trail: Crumb[] = [{ label: 'Overview', to: ['overview'] }, ...crumbs];
  return (
    <MuiBreadcrumbs aria-label="Breadcrumb" className="ox-crumbs" sx={{ mb: 1, fontSize: '0.8125rem' }}>
      {trail.map((c, i) => (i < trail.length - 1 && c.to
        ? <Link key={i} underline="hover" color="text.secondary" href={href(c.to)} onClick={(e) => { e.preventDefault(); go(...c.to!); }}>{loading(c.label, 10, 80)}</Link>
        : <Typography key={i} variant="body2" color="text.primary" aria-current="page" sx={{ fontSize: 'inherit' }}>{loading(c.label, 10, 80)}</Typography>))}
    </MuiBreadcrumbs>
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
    <Box className="page ox-page" ref={root}>
      {props.crumbs && <Breadcrumbs crumbs={props.crumbs} />}
      <PageTitle>
        <PageTitle.Header>{props.heading ?? (props.title || loading(props.title, 26, 220))}</PageTitle.Header>
        {props.description && <PageTitle.SubHeader component="div">{props.description}</PageTitle.SubHeader>}
        {(props.actions || edit) && <PageTitle.Actions><Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>{props.actions}{edit}</Box></PageTitle.Actions>}
      </PageTitle>
      {props.tabs && <div className="page-tabs" aria-label={section}>{props.tabs}</div>}
      {props.jump !== false && <SectionNav root={root} />}
      <Stack gap={32}>{props.children}</Stack>
    </Box>
  );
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
        <MuiButton key={t} size="small" variant="outlined" color={i === current ? 'primary' : 'inherit'} aria-current={i === current || undefined}
          sx={{ flexShrink: 0, borderColor: i === current ? undefined : 'divider' }}
          onClick={() => { picked.current = true; heads()[i]?.closest('.boxed')?.scrollIntoView({ behavior: 'smooth' }); setCurrent(i); }}>{t}</MuiButton>
      ))}
    </nav>
  );
}

// A section card: the title and its line in a padded head, the body below
export function Section({ title, description, actions, children, split, footer }: {
  title?: ReactNode; description?: ReactNode; actions?: ReactNode; children: ReactNode; split?: boolean; footer?: ReactNode;
}) {
  const head = (title || actions) && (
    <div className="section-head">
      <div style={{ flex: 1, minWidth: 0 }}>
        {title && <Typography variant="h5" component="h2">{title}</Typography>}
        {description && <Typography variant="body2" component="p" sx={{ mt: 0.5, color: 'text.secondary' }}>{description}</Typography>}
      </div>
      {actions && <div className="section-actions">{actions}</div>}
    </div>
  );
  // `split` joins a surrounding .split-form; a card section draws its own frame
  if (!split) {
    return (
      <Paper component="section" className="boxed ox-section">
        {head}<div className="section-body">{children}</div>{footer && <div className="section-foot">{footer}</div>}
      </Paper>
    );
  }
  return (
    <section className="split-box">
      <div className="split">{head || <div />}<div style={{ minWidth: 0 }}>{children}</div></div>
    </section>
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

// An empty list: an outlined card, its picture, the heading, a line, the one action
export function EmptyBlock({ art, title, description, action }: EmptyState) {
  return (
    <MuiCard variant="outlined" className="ox-empty">
      <MuiStack spacing={2} sx={{ alignItems: 'center', textAlign: 'center', py: 6, px: 3 }}>
        <EmptyArt art={art} />
        <Typography variant="h5" component="h3">{title}</Typography>
        {description && <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 420 }}>{description}</Typography>}
        {action}
      </MuiStack>
    </MuiCard>
  );
}

export function ErrorBlock({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <MuiAlert severity="error" action={onRetry ? <MuiButton size="small" color="inherit" onClick={onRetry}>Try again</MuiButton> : undefined}>
      <MuiAlertTitle>Something went wrong</MuiAlertTitle>
      {error}
    </MuiAlert>
  );
}

interface ListState { loading: boolean; error?: string; count: number; filtered: number }

export function ListShell(props: {
  state: ListState; search?: string; onSearch?: (value: string) => void; placeholder?: string; empty: EmptyState;
  toolbar?: ReactNode; children: ReactNode; onClear?: () => void;
  /** One bordered card: the search, filters and `actions` in its toolbar, the table under it. */
  card?: boolean; actions?: ReactNode;
}) {
  const { loading, error, count, filtered } = props.state;
  let body = props.children;
  if (error) body = <ErrorBlock error={error} />;
  else if (loading) body = <Loading />;
  else if (count === 0) body = <EmptyBlock {...props.empty} />;
  else if (filtered === 0) {
    const clear = () => { props.onSearch?.(''); props.onClear?.(); };
    body = <EmptyBlock art="noMatches" title="No matches" description="Try another search or filter."
      action={<MuiButton variant="outlined" onClick={clear}>Clear filters</MuiButton>} />;
  }
  const framed = props.card && !(count === 0 && !loading && !error);
  return (
    <div className={framed ? 'list-box grid-card' : 'list-box'}>
      {(loading || error || count > 0) && (
        <div className="toolbar">
          {props.onSearch && (
            <TextField size="small" placeholder={props.placeholder} value={props.search} className={`ox-search-field${props.card ? ' kit-dense' : ''}`}
              onChange={(e) => props.onSearch?.(e.currentTarget.value)} sx={{ width: 320, maxWidth: '100%' }}
              slotProps={{ htmlInput: { 'aria-label': props.placeholder }, input: { startAdornment: <InputAdornment position="start"><Search size={16} /></InputAdornment> } }} />
          )}
          {props.toolbar}
          {props.actions && <div className="toolbar-actions">{props.actions}</div>}
        </div>
      )}
      {framed && (error || loading || filtered === 0) ? <div className="grid-card-body">{body}</div> : body}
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
type Listing<T> = ReturnType<typeof useListing<T>>;

export interface Column<T> {
  key: string; title: ReactNode; render: (row: T) => ReactNode; sortable?: boolean; width?: number | string;
  /** False keeps the column on screen: its menu has no Hide column. The caret, actions and first column never hide. */
  hideable?: boolean;
}

/** The id of a row's opened details, which its caret button controls. */
const detailsId = (key: string) => `details-${key.replace(/[^\w-]/g, '_')}`;

/** The one way into a row's details: a real button, so a keyboard and a screen reader can open it as well as the row click. */
export function RowCaret({ rowKey, name, open, onToggle }: { rowKey: string; name: string; open: boolean; onToggle: () => void }) {
  return (
    <IconButton size="small" className="row-caret" data-open={open || undefined} aria-expanded={open} aria-controls={open ? detailsId(rowKey) : undefined}
      aria-label={`${open ? 'Hide' : 'Show'} details for ${name}`} onClick={(e) => { e.stopPropagation(); onToggle(); }}
      sx={{ m: -0.5, transition: 'transform 120ms ease', transform: open ? 'rotate(90deg)' : 'none' }}>
      <ChevronRight size={16} aria-hidden="true" />
    </IconButton>
  );
}

// Hidden columns per table, kept in this browser under the table's label
const columnsKey = (label: string) => `contextgw-columns:${label}`;
function useHiddenColumns(label: string): [string[], (next: string[]) => void] {
  const [hidden, setHidden] = useState<string[]>(() => {
    try { const v = JSON.parse(window.localStorage.getItem(columnsKey(label)) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
  });
  const save = (next: string[]) => {
    setHidden(next);
    try { if (next.length) window.localStorage.setItem(columnsKey(label), JSON.stringify(next)); else window.localStorage.removeItem(columnsKey(label)); } catch { /* storage off */ }
  };
  return [hidden, save];
}
const isControl = (c: { key: string }) => c.key === 'open' || c.key === 'actions';
const fixedKeys = <T,>(columns: Column<T>[]) => {
  const first = columns.find((c) => !isControl(c))?.key;
  return new Set(columns.filter((c) => isControl(c) || c.hideable === false || c.key === first).map((c) => c.key));
};
const titleText = (c: { key: string; title: ReactNode }) => (typeof c.title === 'string' ? c.title : c.key);
const MENU_PAPER = { sx: { minWidth: 200, borderRadius: '12px', mt: 0.5, bgcolor: 'var(--surface-card-raised, var(--oxygen-palette-background-paper))', backgroundImage: 'none',
  border: '1px solid var(--oxygen-palette-divider)', boxShadow: '0 12px 32px rgb(0 0 0 / 14%)', '& .MuiMenuItem-root': { minHeight: 40, gap: 1.5, fontSize: '0.875rem' } } };
const GRID_TEXT = {
  columnMenuSortAsc: 'Sort ascending', columnMenuSortDesc: 'Sort descending', columnMenuUnsort: 'Unsort', columnMenuHideColumn: 'Hide column',
  columnMenuManageColumns: 'Manage columns', columnMenuLabel: 'Column options', columnsManagementShowHideAllText: 'Show/hide all',
  columnsManagementReset: 'Reset', columnsManagementSearchTitle: 'Search columns', columnsManagementNoColumns: 'No columns',
};
const GRID_ICONS = {
  columnMenuIcon: () => <MoreVertical size={18} />, columnMenuSortAscendingIcon: () => <ArrowUp size={16} />, columnMenuSortDescendingIcon: () => <ArrowDown size={16} />,
  columnMenuHideIcon: () => <EyeOff size={16} />, columnMenuManageColumnsIcon: () => <Columns size={16} />,
};

// A header cell's menu in the expandable table, the same items as the data grid's column menu
function HeaderMenu({ title, sortable, hideable, onSort, onHide, onManage }: {
  title: string; sortable: boolean; hideable: boolean; onSort: (d: Direction) => void; onHide: () => void; onManage: (anchor: HTMLElement) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => setAnchor(null);
  return (
    <>
      <IconButton ref={button} size="small" className="head-menu" aria-label={`Column options for ${title}`} aria-haspopup="menu" aria-expanded={!!anchor}
        onClick={(e) => { e.stopPropagation(); setAnchor(e.currentTarget); }}>
        <MoreVertical size={16} />
      </IconButton>
      <MuiMenu open={!!anchor} anchorEl={anchor} onClose={close} slotProps={{ paper: MENU_PAPER }}>
        {sortable && <MenuItem onClick={() => { close(); onSort('asc'); }}><ArrowUp size={16} />Sort ascending</MenuItem>}
        {sortable && <MenuItem onClick={() => { close(); onSort('desc'); }}><ArrowDown size={16} />Sort descending</MenuItem>}
        {sortable && <Divider />}
        {hideable && <MenuItem onClick={() => { close(); onHide(); }}><EyeOff size={16} />Hide column</MenuItem>}
        <MenuItem onClick={() => { close(); if (button.current) onManage(button.current); }}><Columns size={16} />Manage columns</MenuItem>
      </MuiMenu>
    </>
  );
}

// The columns panel of the expandable table: a switch per column, Show all, Hide all and Reset columns
function ColumnsPanel<T>({ anchor, onClose, columns, fixed, hidden, onChange }: {
  anchor: HTMLElement | null; onClose: () => void; columns: Column<T>[]; fixed: Set<string>; hidden: string[]; onChange: (next: string[]) => void;
}) {
  const optional = columns.filter((c) => !isControl(c));
  const free = optional.filter((c) => !fixed.has(c.key)).map((c) => c.key);
  return (
    <MuiPopover open={!!anchor} anchorEl={anchor} onClose={onClose} anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      slotProps={{ paper: { sx: { ...MENU_PAPER.sx, p: 1, minWidth: 240 }, role: 'dialog', 'aria-label': 'Manage columns' } as object }}>
      <MuiStack sx={{ py: 0.5 }}>
        {optional.map((c) => (
          <FormControlLabel key={c.key} sx={{ mx: 0, px: 1, minHeight: 40 }} label={titleText(c)}
            control={<Switch checked={!hidden.includes(c.key)} disabled={fixed.has(c.key)}
              onChange={(e) => onChange(e.target.checked ? hidden.filter((k) => k !== c.key) : [...hidden, c.key])} />} />
        ))}
      </MuiStack>
      <Divider />
      <MuiStack direction="row" sx={{ gap: 0.5, pt: 1, flexWrap: 'wrap' }}>
        <MuiButton size="small" onClick={() => onChange([])}>Show all</MuiButton>
        <MuiButton size="small" onClick={() => onChange(free)}>Hide all</MuiButton>
        <MuiButton size="small" onClick={() => onChange([])} sx={{ ml: 'auto' }}>Reset columns</MuiButton>
      </MuiStack>
    </MuiPopover>
  );
}

const sortTo = <T,>(listing: Listing<T>, field: string, dir: Direction) => {
  if (field === listing.column && dir === listing.direction) return;
  listing.toggleSort(field);
  if (field !== listing.column && dir === 'desc') listing.toggleSort(field);
};

// The text a cell would show, read from its element tree: how wide a column needs to be comes from the longest of these
function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(' ');
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children);
  return '';
}

// A column's share of the width and its smallest width, from the longest text in it and its header
function sizeOf<T>(c: Column<T>, rows: T[]): { flex: number; minWidth: number } {
  const texts = rows.slice(0, 60).map((r) => textOf(c.render(r)));
  const header = typeof c.title === 'string' ? c.title.length + 4 : 8;
  // A cell with no readable text (a component of its own) gets a middling share
  const longest = Math.max(header, ...texts.map((s) => (s.trim() ? s.length * (/^[A-Z0-9 ,.:-]+$/.test(s.trim()) ? 1.15 : 1) : 18)));
  const chars = Math.min(Math.max(longest, 6), 44);
  return { flex: chars, minWidth: Math.min(Math.max(Math.min(chars, 26) * 7.5 + 36, 110), 200) };
}

// A list's table: the data grid in a card with its own
// rows-per-page footer; on a phone the grid scrolls sideways inside its card.
export function DataTable<T>({ columns: all, rows, rowKey, onRowClick, listing, label, expanded, minWidth }: {
  columns: Column<T>[]; rows: T[]; rowKey: (row: T) => string; onRowClick?: (row: T) => void; listing?: Listing<T>;
  label: string; expanded?: (row: T) => ReactNode | null;
  /** Width in px below which an expanding table scrolls sideways inside its card. */
  minWidth?: number;
}) {
  const [hiddenRaw, setHidden] = useHiddenColumns(label);
  const [panel, setPanel] = useState<HTMLElement | null>(null);
  const fixed = fixedKeys(all);
  const hidden = hiddenRaw.filter((k) => !fixed.has(k));
  const shown = listing ? listing.rows : rows;
  const total = listing ? listing.filtered.length : rows.length;
  const column = listing?.column;
  const direction = listing?.direction;
  const sortable = all.some((c) => c.key === column && c.sortable);
  const sortModel = useMemo(() => (sortable && column && direction ? [{ field: column, sort: direction }] : []), [sortable, column, direction]);
  const page = listing?.page ?? 1;
  const pageSize = listing?.pageSize ?? 100;  // a table without paging shows every row
  const pageModel = useMemo(() => ({ page: page - 1, pageSize }), [page, pageSize]);
  // Rows that open in place: ListingTable's own table, drawn to match the grid card; every other list is the data grid
  if (expanded) {
    const columns = all.filter((c) => !hidden.includes(c.key));
    return (
    <ListingTable.Provider variant="table">
      <ListingTable.Container className="table-wrap ox-table">
        <ListingTable aria-label={label} className="table-stack ox-expand" style={minWidth ? { '--table-min': `${minWidth}px` } as CSSProperties : undefined}>
          <ListingTable.Head>
            <ListingTable.Row>
              {columns.map((c) => {
                const active = listing?.column === c.key;
                const canSort = !!(c.sortable && listing);
                return (
                  <ListingTable.Cell key={c.key} style={{ width: c.width }} sortDirection={active ? listing!.direction : false}>
                    <span className="head-cell">
                      {canSort ? (
                        <TableSortLabel className="sort-button" active={active} direction={active ? listing!.direction : 'asc'} onClick={() => listing!.toggleSort(c.key)}>
                          {c.title}
                        </TableSortLabel>
                      ) : c.title}
                      {!isControl(c) && (
                        <HeaderMenu title={titleText(c)} sortable={canSort} hideable={!fixed.has(c.key)}
                          onSort={(d) => listing && sortTo(listing, c.key, d)} onHide={() => setHidden([...hidden, c.key])} onManage={setPanel} />
                      )}
                    </span>
                  </ListingTable.Cell>
                );
              })}
            </ListingTable.Row>
          </ListingTable.Head>
          <ListingTable.Body>
            {shown.map((row) => {
              const below = expanded ? expanded(row) : null;  // a row opened in place, below its own
              return (
                <Fragment key={rowKey(row)}>
                  <ListingTable.Row hover={!!onRowClick} clickable={!!onRowClick} data-clickable={onRowClick ? true : undefined} data-open={below ? true : undefined}
                    tabIndex={onRowClick ? 0 : undefined} onClick={onRowClick ? () => onRowClick(row) : undefined}
                    onKeyDown={onRowClick ? (e) => {
                      if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onRowClick(row); }
                    } : undefined}>
                    {columns.map((c) => (
                      <ListingTable.Cell key={c.key} data-label={typeof c.title === 'string' ? c.title : undefined}> {c.render(row)}</ListingTable.Cell>
                    ))}
                  </ListingTable.Row>
                  {below && <ListingTable.Row className="row-expanded"><ListingTable.Cell colSpan={columns.length}><div id={detailsId(rowKey(row))} role="region" aria-label="Details">{below}</div></ListingTable.Cell></ListingTable.Row>}
                </Fragment>
              );
            })}
          </ListingTable.Body>
        </ListingTable>
      </ListingTable.Container>
      {listing && total > 10 && (
        <TablePagination component="div" className="table-foot" count={total} page={listing.page - 1} rowsPerPage={listing.pageSize}
          rowsPerPageOptions={[10, 25, 50]} onPageChange={(_, p) => listing.setPage(p + 1)}
          onRowsPerPageChange={(e) => listing.setPageSize(Number(e.target.value))}
          labelDisplayedRows={({ from, to, count }) => `${from}–${to} of ${count}`} />
      )}
      <ColumnsPanel anchor={panel} onClose={() => setPanel(null)} columns={all} fixed={fixed} hidden={hidden} onChange={setHidden} />
    </ListingTable.Provider>
    );
  }
  const grid: GridColDef[] = all.map((c) => {
    return {
      field: c.key, headerName: typeof c.title === 'string' ? c.title : '', renderHeader: typeof c.title === 'string' ? undefined : () => c.title,
      sortable: !!(c.sortable && listing), align: 'left', headerAlign: 'left', disableColumnMenu: isControl(c), hideable: !fixed.has(c.key),
      ...(typeof c.width === 'number' ? { width: c.width } : sizeOf(c, shown)),
      renderCell: (p: GridRenderCellParams) => c.render(p.row as T),
      valueGetter: () => null,
    };
  });
  const visibility = Object.fromEntries(hidden.map((k) => [k, false]));
  return (
    <ListingTable.Provider variant="data-grid">
      <ListingTable.Container disablePaper className="table-wrap ox-grid">
        <ListingTable.DataGrid aria-label={label} rows={shown as GridValidRowModel[]} columns={grid} getRowId={(r) => rowKey(r as T)}
          onRowClick={onRowClick ? (p) => onRowClick(p.row as T) : undefined}
          onCellKeyDown={onRowClick ? (p, e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onRowClick(p.row as T); } : undefined}
          getRowHeight={() => 'auto'} getRowSpacing={() => ({ top: 0, bottom: 0 })} columnHeaderHeight={48} autoHeight disableRowSelectionOnClick disableColumnFilter
          localeText={GRID_TEXT} slots={GRID_ICONS}
          columnVisibilityModel={visibility}
          onColumnVisibilityModelChange={(m) => setHidden(Object.entries(m).filter(([, v]) => v === false).map(([k]) => k))}
          sortingMode="server" sortModel={sortModel}
          onSortModelChange={(m) => {
            const f = m[0];
            if (listing && f?.sort) sortTo(listing, f.field, f.sort);
          }}
          paginationMode="server" rowCount={total} hideFooter={!listing || total <= 10} sortingOrder={['asc', 'desc']} pageSizeOptions={[10, 25, 50, 100]}
          paginationModel={pageModel}
          onPaginationModelChange={(m) => {
            if (!listing) return;
            if (m.pageSize !== listing.pageSize) listing.setPageSize(m.pageSize);
            else if (m.page + 1 !== listing.page) listing.setPage(m.page + 1);
          }}
          slotProps={{ columnMenu: { className: 'grid-col-menu' }, basePopper: { className: 'grid-popper' },
            columnsManagement: { getTogglableColumns: (cols: GridColDef[]) => cols.filter((c) => !isControl({ key: c.field })).map((c) => c.field) } } as object}
          sx={{ '& .MuiDataGrid-row': { cursor: onRowClick ? 'pointer' : 'default' }, '& .MuiDataGrid-cell': { py: 1.25, display: 'flex', alignItems: 'center' } }} />
      </ListingTable.Container>
    </ListingTable.Provider>
  );
}

export const matches = (search: string, ...fields: (string | null | undefined)[]) =>
  !search.trim() || fields.some((f) => f?.toLowerCase().includes(search.trim().toLowerCase()));

/** The console's one message for the result of an action: a toast. */
export const toast = (kind: 'success' | 'error' | 'warning' | 'info', text: string, title?: string) => { notice({ kind, text, title }); };

/** Run an action and say how it went. One that takes more than a moment shows a loading toast that turns into the result. */
export async function notify<T>(work: Promise<T>, success: string, loadingText = 'Working\u2026'): Promise<T | undefined> {
  let pending: string | undefined;
  const slow = window.setTimeout(() => { pending = notice({ kind: 'loading', text: loadingText }); }, 700);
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
  const phone = useMediaQuery('(max-width: 599.95px)');  // full screen under the theme's sm breakpoint, as MUI dialogs on phones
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
