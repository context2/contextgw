// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Empty, Input, Message, Skeleton, Space, Tooltip, Typography,
} from '@arco-design/web-react';
import type { PaginationProps } from '@arco-design/web-react';
import type { SorterInfo } from '@arco-design/web-react/es/Table/interface';
import { ArrowLeft, Check, Copy, Search } from './icons';
import {
  type CSSProperties, createContext, type KeyboardEvent, type ReactNode, useContext, useEffect, useMemo, useState,
} from 'react';

export const ACCENT = 'rgb(var(--primary-6))';

export const tint = (opacity = 0.12) => `rgba(var(--primary-6), ${opacity})`;

export function Accent({ children }: { children: ReactNode }) {
  return <span aria-hidden="true" style={{ color: ACCENT, display: 'inline-flex', lineHeight: 0 }}>{children}</span>;
}

export function Logo({ size = 20 }: { size?: number }) {
  return (
    <span aria-label="CX" style={{
      display: 'block', fontSize: size, lineHeight: 1, fontWeight: 700, letterSpacing: '0.04em', color: 'var(--color-text-1)',
    }}>
      CX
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
    <div className="cx-page">
      {props.back && (
        <Button type="text" size="small" icon={<ArrowLeft size={14} />} onClick={props.back.onClick}
          style={{ marginBottom: 8, paddingLeft: 0 }}>
          {props.back.label}
        </Button>
      )}
      <div className="cx-page-header">
        <IconTile size={52}>{props.icon}</IconTile>
        <div style={{ flex: 1, minWidth: 240 }}>
          <Typography.Title heading={4} style={{ margin: '0 0 6px' }}>{props.title}</Typography.Title>
          <Typography.Text type="secondary" style={{ fontSize: 14, lineHeight: 1.6 }}>{props.description}</Typography.Text>
        </div>
        {props.actions && <div className="cx-actions">{props.actions}</div>}
      </div>
      <div className="cx-stack">{props.children}</div>
    </div>
  );
}

export function IconTile({ children, size = 40 }: { children: ReactNode; size?: number }) {
  return (
    <div aria-hidden="true" style={{
      width: size, height: size, flexShrink: 0, borderRadius: size >= 44 ? 8 : 6, display: 'flex',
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
  const [copied, setCopied] = useState(false);
  return (
    <div style={{ position: 'relative', ...style }}>
      <pre className="cx-code">{code}</pre>
      <Tooltip content={copied ? 'Copied' : 'Copy'}>
        <Button size="mini" type="secondary" aria-label="Copy" style={{ position: 'absolute', top: 8, right: 8 }}
          icon={copied ? <Check size={14} /> : <Copy size={14} />}
          onClick={() => {
            void navigator.clipboard.writeText(code);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }} />
      </Tooltip>
    </div>
  );
}

export interface ListState { loading: boolean; error?: string; count: number; filtered: number }
export interface EmptyState { illustration: ReactNode; title: string; description: string; action?: ReactNode }

export function EmptyBlock({ illustration, title, description, action }: EmptyState) {
  return (
    <Card bordered>
      <Empty icon={<Accent>{illustration}</Accent>} description={
        <Space direction="vertical" size={4} align="center">
          <Typography.Text bold>{title}</Typography.Text>
          <Typography.Text type="secondary">{description}</Typography.Text>
          {action && <div style={{ marginTop: 8 }}>{action}</div>}
        </Space>
      } />
    </Card>
  );
}

export function ListShell(props: {
  state: ListState; search: string; onSearch: (value: string) => void; placeholder: string; empty: EmptyState;
  toolbar?: ReactNode; children: ReactNode;
}) {
  const { loading, error, count, filtered } = props.state;
  let body = props.children;
  if (error) {
    body = <Alert type="error" content={error} />;
  } else if (loading) {
    body = <Card bordered><Skeleton animation text={{ rows: 4 }} /></Card>;
  } else if (count === 0) {
    body = <EmptyBlock {...props.empty} />;
  } else if (filtered === 0) {
    body = <EmptyBlock illustration={<Search size={48} />} title="No results match your search"
      description="Try a different keyword or clear the search." />;
  }
  return (
    <div className="cx-stack" style={{ gap: 16 }}>
      {(loading || error || count > 0) && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
          <Input.Search allowClear placeholder={props.placeholder} value={props.search} aria-label={props.placeholder}
            onChange={(value) => props.onSearch(value)} style={{ width: 320, maxWidth: '100%' }} />
          {props.toolbar}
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
