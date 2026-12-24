// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, Select, Stack, Tabs, Text, TextInput } from '@mantine/core';
import { Search } from '../icons';
import { type FormEvent, useState } from 'react';
import { api, session, type Status, useApi } from '../api';
import { EmptyBlock, ErrorBlock, Page } from '../ui';
import { Filter } from '../ui/Filter';
import { Loading } from '../ui/Loading';
import { Ask } from './playground/Ask';
import { Insights } from './playground/Insights';
import { Results } from './playground/Results';
import { RunAs } from './playground/RunAs';
import { type Persona, type PlaygroundInfo, type SearchRun, ranAs } from './playground/types';

const TOP_K = ['5', '10', '20', '50'];
const EXAMPLES = ['How do I roll back a deployment?', 'What happens in my first week?', 'Which vendors do we integrate with?'];
const HISTORY = 'contextgw.playground.history';

const remembered = (): string[] => {
  try { return JSON.parse(sessionStorage.getItem(HISTORY) ?? '[]'); } catch { return []; }
};

export default function SearchPage() {
  const caps = useApi<{ search: { modes: string[] } }>('/capabilities');
  const self = !session.can('agents:impersonate');  // a person who is not an admin searches and asks as themselves
  const status = useApi<Status>(self ? null : '/admin/status');
  const mine = useApi<{ spaces: { space_id: string; name: string }[] }>(self ? '/me' : null);
  const info = useApi<PlaygroundInfo>(self ? '/me/playground' : '/admin/console/playground');
  const [tab, setTab] = useState<string | null>('search');
  const [persona, setPersona] = useState<Persona>({ agent: '', user: '' });
  const [query, setQuery] = useState('');
  const [mode, setMode] = useState('auto');
  const [spaces, setSpaces] = useState<string[]>([]);
  const [topK, setTopK] = useState('10');
  const [run, setRun] = useState<(Omit<SearchRun, 'as' | 'ms'> & Partial<Pick<SearchRun, 'as' | 'ms'>>) | null>(null);
  const [asked, setAsked] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState<string[]>(remembered);

  const search = async (e?: FormEvent, text = query) => {
    e?.preventDefault();
    if (!text.trim() || loading) return;
    setQuery(text);
    setError('');
    setLoading(true);
    try {
      const body = { query: text, mode: mode === 'auto' ? undefined : mode, top_k: Number(topK), spaces: spaces.length ? spaces : undefined };
      setRun(self ? await api<SearchRun>('/search', 'POST', body)
        : await api<SearchRun>('/admin/console/playground/search', 'POST', { ...body, agent: persona.agent || null, user: persona.user || null }));
      setAsked(text.trim());
      const next = [text.trim(), ...history.filter((h) => h !== text.trim())].slice(0, 6);
      setHistory(next);
      try { sessionStorage.setItem(HISTORY, JSON.stringify(next)); } catch { /* history is a convenience */ }
    } catch (err) {
      setError((err as Error).message);
      setRun(null);
    } finally {
      setLoading(false);
    }
  };
  const spaceList = (self ? mine.data?.spaces ?? [] : status.data?.spaces ?? []).map((s) => ({ value: s.space_id, label: s.name || s.space_id }));
  const spaceNames = new Map(spaceList.map((s) => [s.value, s.label]));
  const results = run?.results ?? null;

  return (
    <Page title="Playground" description={session.saas() ? 'Try a search as you or an agent.' : self ? 'Search and ask, with what you may read.' : 'Search or ask as any agent.'}>
      <Stack gap="md">
        {!self && <RunAs info={info.data} value={persona} onChange={setPersona} />}
        <Tabs value={tab} onChange={setTab} keepMounted>
          <Tabs.List>
            <Tabs.Tab value="search">Search</Tabs.Tab>
            {!session.saas() && <Tabs.Tab value="ask">Ask the model</Tabs.Tab>}
          </Tabs.List>

          <Tabs.Panel value="search" pt="md">
            <form onSubmit={search} aria-label="Search">
              <Stack gap="sm">
                <Group gap={8} wrap="nowrap">
                  <TextInput autoFocus size="md" style={{ flex: 1 }} leftSection={<Search size={16} />} value={query}
                    placeholder="How do I roll back a deployment?" aria-label="Query" onChange={(e) => setQuery(e.currentTarget.value)} />
                  <Button type="submit" size="md" disabled={!query.trim()} loading={loading}>Search</Button>
                </Group>
                <Group gap={8}>
                  <Filter label="Spaces" all="All readable spaces" value={spaces} onChange={setSpaces} options={spaceList} />
                  <Select value={mode} onChange={(v) => v && setMode(v)} aria-label="Mode" w={{ base: 'auto', sm: 150 }} flex={{ base: '1 1 130px', sm: '0 0 auto' }}
                    data={[{ value: 'auto', label: 'Best mode' }, ...(caps.data?.search.modes ?? []).map((m) => ({ value: m, label: m }))]} />
                  <Select value={topK} onChange={(v) => v && setTopK(v)} aria-label="Results" w={{ base: 'auto', sm: 130 }} flex={{ base: '1 1 120px', sm: '0 0 auto' }}
                    data={TOP_K.map((n) => ({ value: n, label: `${n} results` }))} />
                </Group>
                {history.length > 0 && (
                  <Group gap={6}>
                    <Text size="xs" c="dimmed">Recent</Text>
                    {history.map((h) => <button key={h} type="button" className="chip-button" onClick={() => void search(undefined, h)}>{h}</button>)}
                  </Group>
                )}
              </Stack>
            </form>

            {results === null && !loading && !error && (
              <div className="examples" style={{ marginTop: 16 }}>
                <Text size="sm" c="dimmed">Try one of these</Text>
                {EXAMPLES.map((q) => <button key={q} type="button" className="choice" onClick={() => void search(undefined, q)}>{q}</button>)}
              </div>
            )}
            {error && <div style={{ marginTop: 16 }}><ErrorBlock error={error} /></div>}
            {loading && <Loading compact />}
            {!loading && results?.length === 0 && (
              <EmptyBlock art="search" title="No readable matches" description="Try other words or spaces."
                action={<Button variant="default" onClick={() => { setQuery(''); setRun(null); setSpaces([]); }}>Clear search</Button>} />
            )}
            {!loading && !!results?.length && run && (
              <section aria-label="Results" style={{ marginTop: 16 }}>
                <Text size="xs" c="dimmed" mb="sm">
                  {results.length} {results.length === 1 ? 'result' : 'results'} for “{asked}”{run.as && run.ms !== undefined ? `, as ${ranAs(run.as)}, in ${run.ms} ms` : ''}
                </Text>
                <Results results={results} asked={asked} spaceNames={spaceNames} />
              </section>
            )}
            {!loading && run?.insights && <div style={{ marginTop: 16 }}><Insights insights={run.insights} /></div>}
          </Tabs.Panel>

          {!session.saas() && (
            <Tabs.Panel value="ask">
              <Ask info={info.data} persona={persona} spaceNames={spaceNames} self={self} />
            </Tabs.Panel>
          )}
        </Tabs>
      </Stack>
    </Page>
  );
}
