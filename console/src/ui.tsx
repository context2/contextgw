// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Card, Input, Message, Skeleton, Tooltip, Typography } from '@arco-design/web-react';
import type { PaginationProps } from '@arco-design/web-react';
import type { SorterInfo } from '@arco-design/web-react/es/Table/interface';
import { Check, Copy, RefreshCw, Search } from './icons';
import { Illustration } from './ui/Illustration';
import { Navigation } from './ui/context';
import { useCopy } from './ui/copy';
import { type Crumb, PageHeader } from './ui/PageHeader';
import {
  type CSSProperties, type KeyboardEvent, type ReactNode, useContext, useEffect, useMemo, useState,
} from 'react';

export const ACCENT = 'rgb(var(--primary-6))';

export const tint = (opacity = 0.12) => `rgba(var(--primary-6), ${opacity})`;

export function Accent({ children }: { children: ReactNode }) {
  return <span aria-hidden="true" style={{ color: ACCENT, display: 'inline-flex', lineHeight: 0 }}>{children}</span>;
}

export function Logo({ size = 20, color = 'var(--color-text-1)' }: { size?: number; color?: string }) {
  return (
    <span aria-label="CXT2" style={{
      display: 'block', fontSize: size, lineHeight: 1, fontWeight: 700, letterSpacing: '0.04em', color,
    }}>
      CXT2
    </span>
  );
}

export function rowAction(onClick: () => void) {
  return {
    className: 'cx-row-clickable', tabIndex: 0, onClick,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      onClick();
    },
  };
}

export { Navigation };
export const useGo = () => useContext(Navigation);

export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} / CXT2`;
  }, [title]);
}

export function Page(props: {
  title: string; icon: ReactNode; description: string; actions?: ReactNode; children: ReactNode; crumbs?: Crumb[];
  tabs?: ReactNode;
}) {
  useTitle(props.title);
  return (
    <div className="cx-page-wrap">
      <PageHeader title={props.title} description={props.description} crumbs={props.crumbs} actions={props.actions}
        tabs={props.tabs} icon={<IconTile size={40}>{props.icon}</IconTile>} />
      <div className="cx-inner cx-page"><div className="cx-stack">{props.children}</div></div>
    </div>
  );
}

export function IconTile({ children, size = 40 }: { children: ReactNode; size?: number }) {
  return (
    <div aria-hidden="true" style={{
      width: size, height: size, flexShrink: 0, borderRadius: 8, display: 'flex',
      alignItems: 'center', justifyContent: 'center', color: ACCENT, background: tint(0.12),
    }}>
      {children}
    </div>
  );
}

export function Stat({ label, value, icon }: { label: string; value: ReactNode; icon: ReactNode }) {
  return (
    <Card bordered className="cx-stat" style={{ height: '100%' }}>
      <div className="cx-stat-body">
        <div style={{ minWidth: 0, flex: 1 }}>
          <div className="cx-stat-label">{label}</div>
          <div className={`cx-stat-value${typeof value === 'string' && value.length > 8 ? ' cx-stat-text' : ''}`} title={typeof value === 'string' ? value : undefined}>{value}</div>
        </div>
        <IconTile size={44}>{icon}</IconTile>
      </div>
    </Card>
  );
}

export function Meta({ items, style }: { items: ReactNode[]; style?: CSSProperties }) {
  const shown = items.filter((item) => item !== null && item !== undefined && item !== false && item !== '');
  return (
    <span className="cx-meta" style={style}>
      {shown.map((item, i) => <span key={i}>{item}</span>)}
    </span>
  );
}

export function TimeAgo({ iso, action, size = 'medium' }: { iso?: string | null; action?: ReactNode; size?: 'small' | 'medium' }) {
  const valid = !!iso && !Number.isNaN(new Date(iso).getTime());
  const text = <span style={{ fontSize: size === 'small' ? 12 : 14 }}>{action && <>{action} </>}{relativeTime(iso)}</span>;
  return valid
    ? <Tooltip content={new Date(iso!).toLocaleString()}><time dateTime={iso!} style={{ color: 'var(--color-text-2)' }}>{text}</time></Tooltip>
    : <Typography.Text type="secondary">{text}</Typography.Text>;
}

export function CodeBlock({ code, style }: { code: string; language?: string; style?: CSSProperties }) {
  const [copied, copy] = useCopy();
  return (
    <div style={{ position: 'relative', ...style }}>
      <pre className="cx-code">{code}</pre>
      <Tooltip content={copied ? 'Copied' : 'Copy'}>
        <Button size="mini" type="secondary" aria-label="Copy" style={{ position: 'absolute', top: 8, right: 8 }}
          icon={copied ? <Check size={14} /> : <Copy size={14} />} onClick={() => copy(code)} />
      </Tooltip>
    </div>
  );
}

export interface ListState { loading: boolean; error?: string; count: number; filtered: number }
export interface EmptyState { illustration: ReactNode; title: string; description: string; action?: ReactNode }

export function EmptyBlock({ illustration, title, description, action, plain }: EmptyState & { plain?: boolean }) {
  const body = (
    <div className={`cx-empty${plain ? ' cx-empty-plain' : ''}`}>
      <Illustration>{illustration}</Illustration>
      <h3>{title}</h3>
      <p>{description}</p>
      {action && <div style={{ marginTop: 8 }}>{action}</div>}
    </div>
  );
  return plain ? body : <Card bordered>{body}</Card>;
}

function ListSkeleton() {
  return (
    <Card bordered>
      <div className="cx-stack" style={{ gap: 20 }} aria-busy="true" aria-label="Loading">
        {[0, 1, 2, 3].map((n) => (
          <Skeleton key={n} animation image={{ shape: 'square', style: { width: 36, height: 36 } }} text={{ rows: 2, width: ['40%', '65%'] }} />
        ))}
      </div>
    </Card>
  );
}

export function ListShell(props: {
  state: ListState; search: string; onSearch: (value: string) => void; placeholder: string; empty: EmptyState;
  toolbar?: ReactNode; onRefresh?: () => void; children: ReactNode;
}) {
  const { loading, error, count, filtered } = props.state;
  let body = props.children;
  if (error) {
    body = <Alert type="error" content={error} />;
  } else if (loading) {
    body = <ListSkeleton />;
  } else if (count === 0) {
    body = <EmptyBlock {...props.empty} />;
  } else if (filtered === 0) {
    body = <EmptyBlock illustration={<Search size={48} />} title="No results match your search"
      description="Try a different keyword or clear the search." />;
  }
  return (
    <div className="cx-stack" style={{ gap: 16 }}>
      {(loading || error || count > 0) && (
        <div className="cx-toolbar">
          <Input.Search allowClear placeholder={props.placeholder} value={props.search} aria-label={props.placeholder}
            onChange={(value) => props.onSearch(value)} style={{ width: 320, maxWidth: '100%' }} />
          {props.toolbar}
          {props.onRefresh && (
            <>
              <span className="cx-toolbar-grow" />
              <Tooltip content="Refresh">
                <Button type="text" shape="circle" aria-label="Refresh" icon={<RefreshCw size={16} />} onClick={props.onRefresh} />
              </Tooltip>
            </>
          )}
        </div>
      )}
      {body}
    </div>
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

  const sortable = (key: string) => ({
    sorter: true as const,
    sortOrder: column === key ? (direction === 'asc' ? 'ascend' as const : 'descend' as const) : undefined,
    sortDirections: ['ascend', 'descend'] as ('ascend' | 'descend')[],
  });
  const pagination: PaginationProps | false = filtered.length > rowsPerPage || filtered.length > sizes[0] ? {
    current: page + 1, pageSize: rowsPerPage, total: filtered.length, sizeCanChange: true, sizeOptions: sizes,
    showTotal: true, onChange: (current, size) => {
      if (size !== rowsPerPage) { setRowsPerPage(size); setPage(0); } else setPage(current - 1);
    },
  } : false;
  const tableProps = {
    data: filtered,
    pagination,
    onChange: (_p: PaginationProps, sorter: SorterInfo | SorterInfo[]) => {
      const s = Array.isArray(sorter) ? sorter[0] : sorter;
      if (s?.field && s.direction) setSort([String(s.field), s.direction === 'ascend' ? 'asc' : 'desc']);
    },
  };
  return {
    search, setSearch: (value: string) => { setSearch(value); setPage(0); }, filtered, sortable, tableProps,
    column, direction, setSort: (key: string, to: 'asc' | 'desc') => setSort([key, to]),
    rows: filtered.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage),
  };
}

export const matches = (search: string, ...fields: (string | null | undefined)[]) =>
  !search.trim() || fields.some((f) => f?.toLowerCase().includes(search.trim().toLowerCase()));

export function useNotice() {
  const [message, element] = Message.useMessage();
  const notify = async <T,>(work: Promise<T>, success: string): Promise<T | undefined> => {
    try {
      const result = await work;
      message.success?.({ content: success, duration: 5000 });
      return result;
    } catch (e) {
      message.error?.({ content: (e as Error).message, duration: 5000, closable: true });
    }
  };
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
