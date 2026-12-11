// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, Code, SegmentedControl, Table, Text, Textarea, TextInput } from '@mantine/core';
import { Play, Search } from '../icons';
import { type FormEvent, type KeyboardEvent, useState } from 'react';
import { api, useApi } from '../api';
import { EmptyBlock, ErrorBlock, Page, useGo, useListing } from '../ui';
import { AsciiField } from '../ui/Ascii';
import { SkeletonTableCards } from '../ui/Skeletons';

interface TableInfo { table: string; space_id: string; document_id?: string; columns: { name: string; example?: string }[] }
interface Rows { columns: string[]; rows: unknown[][]; truncated?: boolean; sql?: string }

export default function TablesPage() {
  const view = useApi<{ tables: TableInfo[] }>('/tables');
  const [tab, setTab] = useState<'sql' | 'ask'>('sql');
  const [text, setText] = useState('');
  const [out, setOut] = useState<Rows | null>(null);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);
  const [current, setCurrent] = useState<string | null>(null);
  const go = useGo();

  const run = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!text.trim() || running) return;
    setRunning(true);
    setError('');
    try {
      setOut(tab === 'sql' ? await api<Rows>('/tables/query', 'POST', { sql: text })
        : await api<Rows>('/tables/ask', 'POST', { question: text }));
    } catch (err) {
      setError((err as Error).message);
      setOut(null);
    } finally {
      setRunning(false);
    }
  };
  const tables = view.data?.tables ?? [];
  const list = useListing(tables, {
    search: (t) => [t.table, t.space_id, ...t.columns.map((c) => c.name)],
    sorts: { table: (t) => t.table.toLowerCase() },
    sort: ['table', 'asc'],
  });
  const open = tables.find((t) => t.table === current) ?? tables[0];
  const pick = (t: TableInfo, sql = `SELECT * FROM ${t.table} LIMIT 20`) => { setCurrent(t.table); setTab('sql'); setText(sql); };
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void run(); };

  let body;
  if (view.error) body = <ErrorBlock error={view.error} />;
  else if (view.loading && !view.data) body = <SkeletonTableCards />;
  else if (tables.length === 0) {
    body = <EmptyBlock art="tables" title="No readable tables" description="Add a CSV file to a space you can read."
      action={<Button variant="default" onClick={() => go('spaces')}>Open spaces</Button>} />;
  } else {
    body = (
      <div className="wb">
        <aside className="wb-side" aria-label="Tables">
          <div className="wb-head"><span>Tables</span><span className="wb-n">{tables.length}</span></div>
          {tables.length > 4 && (
            <TextInput size="xs" leftSection={<Search size={13} />} placeholder="Search" aria-label="Search tables and columns"
              value={list.search} onChange={(e) => list.setSearch(e.currentTarget.value)} />
          )}
          <ul className="wb-tree">
            {list.filtered.map((t) => (
              <li key={t.table}>
                <button type="button" className="wb-table" data-open={t.table === open?.table || undefined} onClick={() => pick(t)}>
                  <i>{t.table === open?.table ? 'v' : '>'}</i><span>{t.table}</span>
                </button>
                {t.table === open?.table && (
                  <ul className="wb-cols">
                    {t.columns.map((c, i) => (
                      <li key={c.name}>
                        <button type="button" className="wb-col" title={c.example ? `e.g. ${c.example}` : undefined}
                          onClick={() => pick(t, `SELECT ${c.name}, COUNT(*) FROM ${t.table} GROUP BY ${c.name} LIMIT 20`)}>
                          <i>{i === t.columns.length - 1 ? '`-' : '|-'}</i><span>{c.name}</span>{c.example && <em>{c.example}</em>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
            {list.filtered.length === 0 && <li className="wb-none">No matches.</li>}
          </ul>
          <Text size="xs" c="dimmed">{open?.space_id}, read only</Text>
        </aside>
        <section className="wb-main">
          <form onSubmit={run} className="wb-form">
            <div className="wb-bar">
              <SegmentedControl size="xs" value={tab} onChange={(v) => { setTab(v as 'sql' | 'ask'); setOut(null); setError(''); }}
                data={[{ value: 'sql', label: 'SQL' }, { value: 'ask', label: 'Ask' }]} />
              <span className="wb-hint">{tab === 'sql' ? 'One read-only SELECT.' : 'An LLM writes the SQL from the visible tables. Needs a provider on Models.'}</span>
            </div>
            <div className="wb-editor">
              <span className="wb-prompt" aria-hidden="true">{tab === 'sql' ? 'sql>' : 'ask>'}</span>
              <Textarea value={text} onChange={(e) => setText(e.currentTarget.value)} onKeyDown={onKey} autosize minRows={3} variant="unstyled"
                aria-label={tab === 'sql' ? 'SQL' : 'Question'} placeholder={tab === 'sql' ? 'SELECT … FROM …' : 'Which release had the most incidents?'}
                styles={tab === 'sql' ? { input: { fontFamily: 'var(--mantine-font-family-monospace)' } } : undefined} />
            </div>
            <div className="wb-run">
              <Button type="submit" size="xs" disabled={!text.trim()} loading={running} leftSection={<Play size={12} />}>Run</Button>
              <span className="wb-keys">cmd + enter</span>
              {running && <AsciiField className="query-running" cols={60} rows={1} variant="scan" fps={16} />}
            </div>
          </form>
          {error && <ErrorBlock error={error} />}
          {out ? (
            <div className="wb-out">
              {out.sql && <Code block>{out.sql}</Code>}
              <div className="table-wrap">
                <Table.ScrollContainer minWidth={400} mah={420}>
                  <Table stickyHeader>
                    <Table.Thead><Table.Tr>{out.columns.map((c) => <Table.Th key={c}>{c}</Table.Th>)}</Table.Tr></Table.Thead>
                    <Table.Tbody>
                      {out.rows.map((row, i) => (
                        <Table.Tr key={i}>{row.map((v, j) => <Table.Td key={j}>{v === null ? '—' : String(v)}</Table.Td>)}</Table.Tr>
                      ))}
                    </Table.Tbody>
                  </Table>
                </Table.ScrollContainer>
              </div>
              <Text size="xs" c="dimmed">{out.rows.length} {out.rows.length === 1 ? 'row' : 'rows'}{out.truncated ? ', truncated' : ''}</Text>
            </div>
          ) : !error && <p className="wb-empty">Pick a table or a column to start. Results appear here.</p>}
        </section>
      </div>
    );
  }

  return (
    <Page title="Tables" description="CSV files in your spaces as read-only SQL tables, filtered to what you may read.">
      {body}
    </Page>
  );
}
