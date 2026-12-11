// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, Code, Group, SegmentedControl, Stack, Table, Text, Textarea, UnstyledButton } from '@mantine/core';
import { Play } from '../icons';
import { type FormEvent, useState } from 'react';
import { api, useApi } from '../api';
import { type Column, DataTable, ErrorBlock, ListShell, Page, Section, ViewSwitch, useGo, useListing } from '../ui';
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
  const go = useGo();
  const list = useListing(tables, {
    search: (t) => [t.table, t.space_id, ...t.columns.map((c) => c.name)],
    sorts: { table: (t) => t.table.toLowerCase() },
    sort: ['table', 'asc'],
  });
  const [layout, setLayout] = useState('cards');
  const pick = (sql: string) => { setTab('sql'); setText(sql); };
  const columns: Column<TableInfo>[] = [
    { key: 'table', title: 'Table', sortable: true, render: (t) => <Text size="sm" fw={500} className="mono">{t.table}</Text> },
    { key: 'space', title: 'Space', render: (t) => <Text size="sm" c="dimmed">{t.space_id}</Text> },
    {
      key: 'columns', title: 'Columns',
      render: (t) => <Text size="xs" c="dimmed" className="mono" lineClamp={1}>{t.columns.map((c) => c.name).join(', ')}</Text>,
    },
  ];

  return (
    <Page title="Tables" description="CSV files in your spaces as read-only SQL tables, filtered to what you may read.">
      <div className="bench" data-solo={tables.length === 0 || layout === 'table' || undefined}>
      <ListShell state={{ loading: view.loading && !view.data, error: view.error, count: tables.length, filtered: list.filtered.length }}
        search={list.search} onSearch={list.setSearch} placeholder="Search tables and columns"
        toolbar={<ViewSwitch value={layout} onChange={setLayout} />}
        skeleton={layout === 'table' ? undefined : <SkeletonTableCards />}
        empty={{ art: 'tables', title: 'No readable tables',
          description: 'Add a CSV file to a space you can read.',
          action: <Button variant="default" onClick={() => go('spaces')}>Open spaces</Button> }}>
        {layout === 'table' ? (
          <DataTable label="Tables" columns={columns} rows={tables} listing={list} rowKey={(t) => t.table}
            onRowClick={(t) => pick(`SELECT * FROM ${t.table} LIMIT 20`)} />
        ) : (
          <div className="cards">
            {list.filtered.map((t) => (
              <article key={t.table} className="card beam">
                <UnstyledButton className="card-body" onClick={() => pick(`SELECT * FROM ${t.table} LIMIT 20`)}>
                  <Text fw={600} className="mono">{t.table}</Text>
                  <Text size="xs" c="dimmed">{t.space_id}, {t.columns.length} columns</Text>
                </UnstyledButton>
                <Group gap={6} px={18} pb={16}>
                  {t.columns.map((c) => (
                    <button key={c.name} type="button" className="id-chip" title={c.example}
                      onClick={() => pick(`SELECT ${c.name}, COUNT(*) FROM ${t.table} GROUP BY ${c.name} LIMIT 20`)}>{c.name}</button>
                  ))}
                </Group>
              </article>
            ))}
          </div>
        )}
      </ListShell>
      <div className="bench-main">
      {tables.length > 0 && (
        <Section title="Query" actions={
          <SegmentedControl value={tab} onChange={(v) => { setTab(v as 'sql' | 'ask'); setOut(null); setError(''); }}
            data={[{ value: 'sql', label: 'SQL' }, { value: 'ask', label: 'Ask' }]} />
        }>
          <form onSubmit={run}>
            <Stack gap="sm">
              <Textarea value={text} onChange={(e) => setText(e.currentTarget.value)} autosize minRows={tab === 'sql' ? 3 : 1}
                aria-label={tab === 'sql' ? 'SQL' : 'Question'}
                placeholder={tab === 'sql' ? 'SELECT … FROM …' : 'Which release had the most incidents?'}
                description={tab === 'sql' ? 'One read-only SELECT. Click a table to start.' : 'An LLM writes the SQL from the visible tables. Needs a provider on Models.'}
                styles={tab === 'sql' ? { input: { fontFamily: 'var(--mantine-font-family-monospace)' } } : undefined} />
              <Group><Button type="submit" disabled={!text.trim()} loading={running} leftSection={<Play size={13} />}>Run</Button></Group>
              {running && <AsciiField className="query-running" cols={90} rows={1} variant="scan" fps={16} />}
            </Stack>
          </form>
        </Section>
      )}
      {error && <ErrorBlock error={error} />}
      {out && (
        <Stack gap="xs">
          {out.sql && <Code block>{out.sql}</Code>}
          <div className="table-wrap">
            <Table.ScrollContainer minWidth={400} mah={480}>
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
        </Stack>
      )}
      </div>
      </div>
    </Page>
  );
}
