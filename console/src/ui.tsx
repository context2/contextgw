// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  alpha, Alert, Box, Card, ListingTable, PageContent, PageTitle, RelativeTime, SearchBar, Skeleton, Snackbar, Stack, StatCard,
  TablePagination, type Theme, Typography,
} from '@wso2/oxygen-ui';
import { Search } from '@wso2/oxygen-ui-icons-react';
import { createContext, type KeyboardEvent, type ReactNode, useContext, useEffect, useMemo, useState } from 'react';

export const ACCENT = 'primary.main';

export const tint = (opacity = 0.12) => (theme: Theme) => alpha(theme.palette.primary.main, opacity);

export function Accent({ children }: { children: ReactNode }) {
  return <Box component="span" aria-hidden="true" sx={{ color: ACCENT, display: 'inline-flex', lineHeight: 0 }}>{children}</Box>;
}

export function Logo({ size = 20 }: { size?: number }) {
  return (
    <Typography component="span" aria-label="CX"
      sx={{ display: 'block', fontSize: size, lineHeight: 1, fontWeight: 700, letterSpacing: '0.04em', color: 'text.primary' }}>
      CX
    </Typography>
  );
}

export function rowAction(onClick: () => void) {
  return {
    clickable: true, tabIndex: 0, onClick,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      onClick();
    },
  };
}

export const Navigation = createContext<(page: string, id?: string) => void>(() => undefined);
export const useGo = () => useContext(Navigation);

export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} / CX`;
  }, [title]);
}

export function Page(props: {
  title: string; icon: ReactNode; description: string; actions?: ReactNode; children: ReactNode;
  back?: { label: string; onClick: () => void };
}) {
  useTitle(props.title);
  return (
    <PageContent fullWidth>
      <PageTitle>
        {props.back && <PageTitle.BackButton onClick={props.back.onClick}>{props.back.label}</PageTitle.BackButton>}
        <PageTitle.Avatar sx={{ bgcolor: tint(0.12), color: ACCENT }}>
          {props.icon}
        </PageTitle.Avatar>
        <PageTitle.Header>{props.title}</PageTitle.Header>
        <PageTitle.SubHeader>{props.description}</PageTitle.SubHeader>
        {props.actions && <PageTitle.Actions>{props.actions}</PageTitle.Actions>}
      </PageTitle>
      <Stack spacing={3}>{props.children}</Stack>
    </PageContent>
  );
}

export function IconTile({ children, size = 40 }: { children: ReactNode; size?: number }) {
  return (
    <Box aria-hidden="true" sx={{
      width: size, height: size, flexShrink: 0, borderRadius: size >= 44 ? 1.5 : 1, display: 'flex',
      alignItems: 'center', justifyContent: 'center', color: ACCENT, bgcolor: tint(0.12),
    }}>
      {children}
    </Box>
  );
}

export function Stat({ label, value, icon }: { label: string; value: ReactNode; icon: ReactNode }) {
  if (typeof value === 'string' || typeof value === 'number') {
    return <StatCard label={label} value={value} icon={icon} iconColor="primary" variant="outlined" sx={{ height: '100%' }} />;
  }
  return (
    <Card variant="outlined" sx={{ display: 'flex', alignItems: 'center', gap: 2, p: 2, height: '100%' }}>
      <IconTile size={44}>{icon}</IconTile>
      <Box sx={{ minWidth: 0 }}>
        <Typography variant="h5" component="p" sx={{ fontWeight: 600 }} noWrap>{value}</Typography>
        <Typography variant="body2" color="text.secondary">{label}</Typography>
      </Box>
    </Card>
  );
}

export function TimeAgo({ iso, action, size = 'medium' }: { iso?: string | null; action?: ReactNode; size?: 'small' | 'medium' }) {
  const valid = !!iso && !Number.isNaN(new Date(iso).getTime());
  return (
    <RelativeTime time={relativeTime(iso)} action={action} size={size} hideIcon={!valid} dateTime={valid ? iso! : undefined}
      tooltip={valid ? new Date(iso!).toLocaleString() : undefined} />
  );
}

export interface ListState { loading: boolean; error?: string; count: number; filtered: number }
export interface EmptyState { illustration: ReactNode; title: string; description: string; action?: ReactNode }

export function ListShell(props: {
  state: ListState; search: string; onSearch: (value: string) => void; placeholder: string; empty: EmptyState;
  toolbar?: ReactNode; children: ReactNode;
}) {
  const { loading, error, count, filtered } = props.state;
  let body = props.children;
  if (error) {
    body = <Alert severity="error">{error}</Alert>;
  } else if (loading) {
    body = <Stack spacing={1}>{[0, 1, 2, 3].map((i) => <Skeleton key={i} variant="rounded" height={64} />)}</Stack>;
  } else if (count === 0) {
    body = (
      <ListingTable.Container>
        <ListingTable.EmptyState {...props.empty} illustration={<Accent>{props.empty.illustration}</Accent>} />
      </ListingTable.Container>
    );
  } else if (filtered === 0) {
    body = (
      <ListingTable.Container>
        <ListingTable.EmptyState illustration={<Accent><Search size={64} /></Accent>} title="No results match your search"
          description="Try a different keyword or clear the search." />
      </ListingTable.Container>
    );
  }
  return (
    <Stack spacing={2}>
      {(loading || error || count > 0) && (
        <Stack direction="row" spacing={2} sx={{ alignItems: 'center', justifyContent: 'space-between' }}>
          <SearchBar width="standard" size="small" placeholder={props.placeholder} value={props.search} aria-label={props.placeholder}
            onChange={(e) => props.onSearch(e.target.value)} />
          {props.toolbar}
        </Stack>
      )}
      {body}
    </Stack>
  );
}

type Key = string | number;

export function useListing<T>(items: T[], options: {
  search: (item: T) => (string | null | undefined)[];
  sorts: Record<string, (item: T) => Key>;
  sort: [string, 'asc' | 'desc'];
  pageSizes?: number[];
}) {
  const sizes = options.pageSizes ?? [5, 10, 25];
  const [search, setSearch] = useState('');
  const [[column, direction], setSort] = useState(options.sort);
  const [page, setPage] = useState(0);
  const [rowsPerPage, setRowsPerPage] = useState(sizes[1] ?? sizes[0]);
  const filtered = useMemo(() => {
    const found = items.filter((item) => matches(search, ...options.search(item)));
    const key = options.sorts[column];
    const order = direction === 'asc' ? 1 : -1;
    return [...found].sort((a, b) => (key(a) < key(b) ? -order : key(a) > key(b) ? order : 0));
  }, [items, search, column, direction]);
  useEffect(() => {
    if (page !== 0 && page * rowsPerPage >= filtered.length) setPage(0);
  }, [filtered.length, page, rowsPerPage]);

  const sortLabel = (key: string, label: string) => (
    <ListingTable.SortLabel active={column === key} direction={column === key ? direction : 'asc'}
      onClick={() => setSort([key, column === key && direction === 'asc' ? 'desc' : 'asc'])}>
      {label}
    </ListingTable.SortLabel>
  );
  const pagination = filtered.length > 0 && (
    <TablePagination component="div" count={filtered.length} page={page} rowsPerPage={rowsPerPage}
      rowsPerPageOptions={sizes} onPageChange={(_e, next) => setPage(next)}
      onRowsPerPageChange={(e) => { setRowsPerPage(parseInt(e.target.value, 10)); setPage(0); }} />
  );
  return {
    search, setSearch: (value: string) => { setSearch(value); setPage(0); }, filtered, sortLabel, pagination,
    direction, setSort: (key: string, to: 'asc' | 'desc') => setSort([key, to]),
    rows: filtered.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
  };
}

export const matches = (search: string, ...fields: (string | null | undefined)[]) =>
  !search.trim() || fields.some((f) => f?.toLowerCase().includes(search.trim().toLowerCase()));

export function useNotice() {
  const [notice, setNotice] = useState<{ text: string; severity: 'success' | 'error' } | null>(null);
  const notify = async <T,>(work: Promise<T>, success: string): Promise<T | undefined> => {
    try {
      const result = await work;
      setNotice({ text: success, severity: 'success' });
      return result;
    } catch (e) {
      setNotice({ text: (e as Error).message, severity: 'error' });
    }
  };
  const element = (
    <Snackbar open={!!notice} autoHideDuration={5000} onClose={() => setNotice(null)}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}>
      {notice ? <Alert severity={notice.severity} onClose={() => setNotice(null)}>{notice.text}</Alert> : undefined}
    </Snackbar>
  );
  return { notify, element };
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
