// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Grid, Input, Skeleton, Space, Table, Tabs, Tag, Typography,
} from '@arco-design/web-react';
import { Play, Sheet } from '../icons';
import { type FormEvent, useState } from 'react';
import { api, useApi } from '../api';
import { EmptyBlock, Page } from '../ui';

interface TableInfo { table: string; space_id: string; document_id?: string; columns: { name: string; example?: string }[] }
interface Rows { columns: string[]; rows: unknown[][]; truncated?: boolean; sql?: string }

const muted = { color: 'var(--color-text-2)' } as const;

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

  return (
    <Page title="Tables" icon={<Sheet size={22} />}
      description="CSV files in your spaces, as read-only SQL tables. Queries run as the signed-in principal, so only tables it may read appear.">
      {view.error && <Alert type="error" content={view.error} />}
      {!view.data && !view.error && <Card bordered><Skeleton animation text={{ rows: 4 }} /></Card>}
      {view.data && tables.length === 0 && (
        <EmptyBlock illustration={<Sheet size={64} />} title="No tables this principal may read"
          description="Add a CSV file to a space, or sign in with a token that can read the spaces that have them." />
      )}
      {tables.length > 0 && (
        <Grid.Row gutter={[16, 16]}>
          {tables.map((t) => (
            <Grid.Col key={t.table} xs={24} md={12} lg={8}>
              <Card bordered style={{ height: '100%' }}>
                <div style={{ fontFamily: 'var(--cx-mono)', fontWeight: 600, fontSize: 16 }}>{t.table}</div>
                <span style={{ ...muted, fontSize: 12 }}>Space: {t.space_id}</span>
                <Space size={4} wrap style={{ display: 'flex', marginTop: 8 }}>
                  {t.columns.map((c) => (
                    <Tag key={c.name} bordered size="small" title={c.example ? `e.g. ${c.example}` : undefined}>{c.name}</Tag>
                  ))}
                </Space>
                <Button size="small" type="text" style={{ marginTop: 8, paddingLeft: 0 }}
                  onClick={() => { setTab('sql'); setText(`SELECT * FROM ${t.table} LIMIT 20`); }}>
                  Query this table
                </Button>
              </Card>
            </Grid.Col>
          ))}
        </Grid.Row>
      )}
      {tables.length > 0 && (
        <Card bordered bodyStyle={{ paddingTop: 8 }}>
          <Tabs activeTab={tab} onChange={(v) => { setTab(v as 'sql' | 'ask'); setOut(null); setError(''); }}>
            <Tabs.TabPane key="sql" title="SQL" />
            <Tabs.TabPane key="ask" title="Ask in Words" />
          </Tabs>
          <form onSubmit={run}>
            <Input.TextArea value={text} onChange={setText} autoSize={{ minRows: tab === 'sql' ? 3 : 1 }}
              placeholder={tab === 'sql' ? 'SELECT … FROM …' : 'e.g. which release had the most incidents?'}
              style={tab === 'sql' ? { fontFamily: 'var(--cx-mono)' } : undefined} />
            <div style={{ ...muted, fontSize: 12, marginTop: 4 }}>
              {tab === 'sql' ? 'One read-only SELECT.' : 'The language model writes the SQL from the visible tables; it needs a provider on the Models page.'}
            </div>
            <Button htmlType="submit" type="primary" style={{ marginTop: 16 }} disabled={!text.trim()} loading={running}
              icon={<Play size={14} />}>
              {running ? 'Running' : 'Run'}
            </Button>
          </form>
        </Card>
      )}
      {error && <Alert type="error" content={error} />}
      {out && (
        <Space direction="vertical" size={8} style={{ width: '100%' }}>
          {out.sql && <Typography.Text style={{ fontFamily: 'var(--cx-mono)' }}>{out.sql}</Typography.Text>}
          <Table size="small" border pagination={false} scroll={{ y: 480, x: 'max-content' }} rowKey="__key"
            columns={out.columns.map((c, j) => ({ title: c, dataIndex: `c${j}`, key: `c${j}` }))}
            data={out.rows.map((row, i) => Object.fromEntries([['__key', i],
              ...row.map((v, j) => [`c${j}`, v === null ? '—' : String(v)])]))} />
          <span style={{ ...muted, fontSize: 12 }}>
            {out.rows.length} {out.rows.length === 1 ? 'row' : 'rows'}{out.truncated ? ', more were left out' : ''}
          </span>
        </Space>
      )}
    </Page>
  );
}
