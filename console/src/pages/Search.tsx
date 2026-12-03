// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Anchor, Badge, Button, Card, Group, Select, Skeleton, Stack, Text, TextInput } from '@mantine/core';
import { Search } from '../icons';
import { type FormEvent, useState } from 'react';
import { api, type Result, type Status, useApi } from '../api';
import { EmptyBlock, ErrorBlock, Page } from '../ui';
import { Filter } from '../ui/Filter';
import { StatusBadge } from '../ui/status';

const TOP_K = ['5', '10', '20', '50'];

export default function SearchPage() {
  const caps = useApi<{ search: { modes: string[] } }>('/capabilities');
  const status = useApi<Status>('/admin/status');
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('auto');
  const [spaces, setSpaces] = useState<string[]>([]);
  const [topK, setTopK] = useState('10');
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
      const body = { query, mode: mode === 'auto' ? undefined : mode, top_k: Number(topK), spaces: spaces.length ? spaces : undefined };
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
    <Page title="Playground" description="Search as the signed-in principal, with its permissions and guardrails applied.">
      <form onSubmit={search} aria-label="Search">
        <Stack gap="sm">
          <Group gap={8} wrap="nowrap">
            <TextInput autoFocus size="md" style={{ flex: 1 }} leftSection={<Search size={16} />} value={query}
              placeholder="How do I roll back a deployment?" aria-label="Query" onChange={(e) => setQuery(e.currentTarget.value)} />
            <Button type="submit" size="md" disabled={!query.trim()} loading={loading}>Search</Button>
          </Group>
          <Group gap={8}>
            <Filter label="Spaces" all="All readable spaces" value={spaces} onChange={setSpaces}
              options={(status.data?.spaces ?? []).map((s) => ({ value: s.space_id, label: s.name || s.space_id }))} />
            <Select value={mode} onChange={(v) => v && setMode(v)} aria-label="Mode" w={150}
              data={[{ value: 'auto', label: 'Best mode' }, ...(caps.data?.search.modes ?? []).map((m) => ({ value: m, label: m }))]} />
            <Select value={topK} onChange={(v) => v && setTopK(v)} aria-label="Results" w={130}
              data={TOP_K.map((n) => ({ value: n, label: `${n} results` }))} />
          </Group>
        </Stack>
      </form>

      {error && <ErrorBlock error={error} />}
      {loading && <Stack gap="sm" aria-busy="true">{[0, 1, 2].map((i) => <Skeleton key={i} height={96} radius="md" />)}</Stack>}
      {!loading && results?.length === 0 && (
        <EmptyBlock icon={<Search size={18} />} title="No readable matches"
          description="Try other words or spaces, or sign in with a token that has more groups." />
      )}
      {!loading && !!results?.length && (
        <section aria-label="Results">
          <Text size="xs" c="dimmed" mb="sm">{results.length} {results.length === 1 ? 'result' : 'results'} for “{asked}”</Text>
          <Stack gap="sm">
            {results.map((r, n) => (
              <Card key={r.chunk_id} padding="md">
                <Group gap={8} mb={6} wrap="nowrap">
                  <Text size="xs" c="dimmed" className="mono">{n + 1}</Text>
                  <Text size="sm" fw={600} truncate style={{ flex: 1 }}>{r.metadata.title ?? r.document_id}</Text>
                  {r.flags.map((f) => <StatusBadge key={f} tone="warning">{f.replaceAll('_', ' ')}</StatusBadge>)}
                  <Badge color="gray">{spaceNames.get(r.space_id) ?? r.space_id}</Badge>
                  <Text size="xs" c="dimmed" className="tabular">{r.score.toFixed(2)}</Text>
                </Group>
                <Text size="sm" c="dimmed" style={{ whiteSpace: 'pre-wrap' }} lineClamp={6}>{r.content}</Text>
                <Group gap="md" mt={8}>
                  <Text size="xs" c="dimmed" className="mono">{r.document_id}</Text>
                  {r.metadata.source_url && (
                    <Anchor size="xs" href={r.metadata.source_url} target="_blank" rel="noreferrer" style={{ wordBreak: 'break-all' }}>
                      {r.metadata.source_url}
                    </Anchor>
                  )}
                </Group>
              </Card>
            ))}
          </Stack>
        </section>
      )}
    </Page>
  );
}
