// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Anchor, Badge, Button, Card, Group, Highlight, Progress, Select, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { Search } from '../icons';
import { type FormEvent, useState } from 'react';
import { api, type Result, type Status, useApi } from '../api';
import { EmptyBlock, ErrorBlock, Page } from '../ui';
import { Filter } from '../ui/Filter';
import { StatusBadge } from '../ui/status';
import { Loading } from '../ui/Loading';

const TOP_K = ['5', '10', '20', '50'];
const EXAMPLES = ['How do I roll back a deployment?', 'What happens in my first week?', 'Which vendors do we integrate with?'];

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
  const [open, setOpen] = useState<string | null>(null);

  const search = async (e?: FormEvent, text = query) => {
    e?.preventDefault();
    if (!text.trim() || loading) return;
    setQuery(text);
    setError('');
    setLoading(true);
    try {
      const body = { query: text, mode: mode === 'auto' ? undefined : mode, top_k: Number(topK), spaces: spaces.length ? spaces : undefined };
      setResults((await api<{ results: Result[] }>('/search', 'POST', body)).results);
      setAsked(text.trim());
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
            <Select value={mode} onChange={(v) => v && setMode(v)} aria-label="Mode" w={{ base: 'auto', sm: 150 }} flex={{ base: '1 1 130px', sm: '0 0 auto' }}
              data={[{ value: 'auto', label: 'Best mode' }, ...(caps.data?.search.modes ?? []).map((m) => ({ value: m, label: m }))]} />
            <Select value={topK} onChange={(v) => v && setTopK(v)} aria-label="Results" w={{ base: 'auto', sm: 130 }} flex={{ base: '1 1 120px', sm: '0 0 auto' }}
              data={TOP_K.map((n) => ({ value: n, label: `${n} results` }))} />
          </Group>
        </Stack>
      </form>

      {results === null && !loading && !error && (
        <div className="examples">
          <Text size="sm" c="dimmed">Try one of these</Text>
          {EXAMPLES.map((q) => <button key={q} type="button" className="choice" onClick={() => void search(undefined, q)}>{q}</button>)}
        </div>
      )}
      {error && <ErrorBlock error={error} />}
      {loading && <Loading compact label="searching" />}
      {!loading && results?.length === 0 && (
        <EmptyBlock art="search" title="No readable matches"
          description="Try other words or spaces, or sign in with a token that has more groups." />
      )}
      {!loading && !!results?.length && (
        <section aria-label="Results">
          <Text size="xs" c="dimmed" mb="sm">{results.length} {results.length === 1 ? 'result' : 'results'} for “{asked}”</Text>
          <Stack gap="sm">
            {results.map((r, n) => (
              <Card key={r.chunk_id} padding="md" className="beam result" onClick={() => setOpen(open === r.chunk_id ? null : r.chunk_id)}>
                <Group gap={8} mb={6}>
                  <Text size="xs" c="dimmed" className="mono">{n + 1}</Text>
                  <Text size="sm" fw={600} lineClamp={2} style={{ flex: '1 1 160px', minWidth: 0 }}>{r.metadata.title ?? r.document_id}</Text>
                  {r.flags.map((f) => <StatusBadge key={f} tone="warning">{f.replaceAll('_', ' ')}</StatusBadge>)}
                  <Badge color="gray">{spaceNames.get(r.space_id) ?? r.space_id}</Badge>
                  <Tooltip label="Score, relative to the best result">
                    <Group gap={6} wrap="nowrap">
                      <Progress w={60} size="sm" value={(r.score / (results[0].score || 1)) * 100} />
                      <Text size="xs" c="dimmed" className="tabular">{r.score.toFixed(2)}</Text>
                    </Group>
                  </Tooltip>
                </Group>
                <Highlight size="sm" c="dimmed" style={{ whiteSpace: 'pre-wrap' }} lineClamp={open === r.chunk_id ? undefined : 3}
                  highlight={asked.split(/\W+/).filter((w) => w.length > 3)}>{r.content}</Highlight>
                <Button size="compact-xs" variant="subtle" mt={6} ml={-8} style={{ alignSelf: 'flex-start' }} aria-expanded={open === r.chunk_id}>{open === r.chunk_id ? 'Show less' : 'Show more'}</Button>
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
