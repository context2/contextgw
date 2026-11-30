// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Form, Grid, Input, Link, Select, Skeleton, Space, Tag, Typography,
} from '@arco-design/web-react';
import { Search } from '../icons';
import { type FormEvent, useState } from 'react';
import { api, type Result, type Status, useApi } from '../api';
import { EmptyBlock, IconTile, Page } from '../ui';
import { StatusBadge } from '../ui/status';

const TOP_K = [5, 10, 20, 50];
const muted = { color: 'var(--color-text-2)' } as const;

export default function SearchPage() {
  const caps = useApi<{ search: { modes: string[] } }>('/capabilities');
  const status = useApi<Status>('/admin/status');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('auto');
  const [spaces, setSpaces] = useState<string[]>([]);
  const [topK, setTopK] = useState(10);
  const [results, setResults] = useState<Result[] | null>(null);
  const [asked, setAsked] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const search = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!query.trim() || loading) return;
    setError('');
    setLoading(true);
    try {
      const body = { query, mode: mode === 'auto' ? undefined : mode, top_k: topK, spaces: spaces.length ? spaces : undefined };
      setResults((await api<{ results: Result[] }>('/search', 'POST', body)).results);
      setAsked(query.trim());
    } catch (err) {
      setError((err as Error).message);
      setResults(null);
    } finally {
      setLoading(false);
    }
  };
  const spaceNames = new Map((status.data?.spaces ?? []).map((s) => [s.space_id, s.name || s.space_id]));

  return (
    <Page title="Try Search" icon={<Search size={22} />}
      description="Run a query as the signed-in principal, with its permissions and guardrails applied.">
      <Card bordered>
        <Form layout="vertical" aria-label="Search" onSubmit={() => { void search(); }}>
          <Grid.Row gutter={16} align="start">
            <Grid.Col span={24}>
              <Form.Item label="Query" help="Press Enter to search.">
                <Input id="query" autoFocus value={query} placeholder="e.g. how do I roll back a deployment?"
                  onChange={setQuery} />
              </Form.Item>
            </Grid.Col>
            <Grid.Col xs={24} md={10}>
              <Form.Item label="Spaces" help="Leave empty to search every space this principal can read.">
                {/* Enter picks a space here; it must not also run the search. */}
                <div onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}>
                  <Select mode="multiple" allowClear placeholder="All readable spaces" value={spaces}
                    onChange={(v: string[]) => setSpaces(v)}
                    filterOption={(input, option) => {
                      const id = String((option as { props?: { value?: string } }).props?.value ?? '');
                      return `${spaceNames.get(id) ?? ''} ${id}`.toLowerCase().includes(input.toLowerCase());
                    }}
                    renderFormat={(_option, value) => spaceNames.get(String(value)) ?? String(value)}>
                    {(status.data?.spaces ?? []).map((s) => (
                      <Select.Option key={s.space_id} value={s.space_id}>
                        <div style={{ lineHeight: 1.4, padding: '4px 0' }}>
                          <div>{s.name || s.space_id}</div>
                          {s.name && <div style={{ ...muted, fontSize: 12 }}>{s.space_id}</div>}
                        </div>
                      </Select.Option>
                    ))}
                  </Select>
                </div>
              </Form.Item>
            </Grid.Col>
            <Grid.Col xs={24} sm={12} md={8}>
              <Form.Item label="Mode" help="How matches are found.">
                <Select value={mode} onChange={(v: string) => setMode(v)}>
                  <Select.Option value="auto">Best available</Select.Option>
                  {(caps.data?.search.modes ?? []).map((m) => <Select.Option key={m} value={m}>{m}</Select.Option>)}
                </Select>
              </Form.Item>
            </Grid.Col>
            <Grid.Col xs={24} sm={12} md={6}>
              <Form.Item label="Number of results" help="The most results returned.">
                <Select value={topK} onChange={(v) => setTopK(Number(v))}>
                  {TOP_K.map((n) => <Select.Option key={n} value={n}>{n}</Select.Option>)}
                </Select>
              </Form.Item>
            </Grid.Col>
          </Grid.Row>
          <Button htmlType="submit" type="primary" disabled={!query.trim()} loading={loading}
            icon={<Search size={16} />}>
            {loading ? 'Searching…' : 'Search'}
          </Button>
        </Form>
      </Card>

      {error && <Alert type="error" content={error} />}
      {loading && (
        <Space direction="vertical" size={10} style={{ width: '100%' }} aria-busy="true">
          {[0, 1, 2].map((i) => <Card key={i} bordered><Skeleton animation text={{ rows: 2 }} /></Card>)}
        </Space>
      )}
      {!loading && results?.length === 0 && (
        <EmptyBlock illustration={<Search size={64} />}
          title="Nothing this principal may read matches"
          description="Try other words, choose other spaces, or sign in with a token that carries more groups." />
      )}
      {!loading && !!results?.length && (
        <section aria-label="Search results">
          <Space direction="vertical" size={10} style={{ width: '100%' }}>
            <Typography.Title heading={6} style={{ margin: 0, fontWeight: 600 }}>
              {results.length} {results.length === 1 ? 'result' : 'results'} for “{asked}”
            </Typography.Title>
            {results.map((r, n) => (
              <Card key={r.chunk_id} bordered>
                <div style={{ display: 'flex', gap: 16 }}>
                  <IconTile><span style={{ fontWeight: 600, fontSize: 14 }}>{n + 1}</span></IconTile>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '4px 8px', marginBottom: 4 }}>
                      <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, color: 'var(--color-text-1)' }}>
                        {r.metadata.title ?? r.document_id}
                      </h3>
                      <Tag bordered size="small">{`Space: ${spaceNames.get(r.space_id) ?? r.space_id}`}</Tag>
                      <Tag bordered size="small">{`Score ${r.score.toFixed(2)}`}</Tag>
                      {r.flags.map((f) => (
                        <StatusBadge key={f} tone="warning">{`Flagged: ${f.replaceAll('_', ' ')}`}</StatusBadge>
                      ))}
                    </div>
                    <p style={{ ...muted, fontSize: 14, whiteSpace: 'pre-wrap', margin: '0 0 8px' }}>
                      {r.content}
                    </p>
                    <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}>
                      <span style={{ ...muted, fontSize: 12, fontFamily: 'var(--cx-mono)' }}>
                        {r.document_id}
                      </span>
                      {r.metadata.source_url && (
                        <Link href={r.metadata.source_url} target="_blank" rel="noreferrer"
                          style={{ fontSize: 12, wordBreak: 'break-all' }}>
                          {r.metadata.source_url}
                        </Link>
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            ))}
          </Space>
        </section>
      )}
    </Page>
  );
}
