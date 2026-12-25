// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Box, Button as MuiButton, Chip, Typography } from '@wso2/oxygen-ui';
import { Button, Group, Select, Stack, Tabs, TextInput } from '../ui/kit';
import { Search } from '../icons';
import { type FormEvent, useState } from 'react';
import { api, session, type Status, useApi } from '../api';
import { EmptyBlock, ErrorBlock, Page, Section } from '../ui';
import { Filter } from '../ui/Filter';
import { Loading } from '../ui/Loading';
import { Ask } from './playground/Ask';
import { Insights } from './playground/Insights';
import { Results } from './playground/Results';
import { RunAs } from './playground/RunAs';
import { type Persona, type PlaygroundInfo, type SearchRun, ranAs } from './playground/types';

const TOP_K = ['5', '10', '20', '50'];
const EXAMPLES = ['How do I roll back a deployment?', 'What happens in my first week?', 'Which vendors do we integrate with?'];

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

  const ask = !session.saas();  // Ask is a second tab only where it is offered
  const searchPanel = (
    <Stack gap="md">
      <Section title="Search" description="Results the chosen identity may read.">
        <form onSubmit={search} aria-label="Search">
          <Stack gap="md">
            <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-start' }}>
              <TextInput autoFocus style={{ flex: '1 1 0', minWidth: 0 }} leftSection={<Search size={16} />} value={query}
                placeholder="How do I roll back a deployment?" aria-label="Query" description={query.trim() ? undefined : 'Type a question'}
                onChange={(e) => setQuery(e.currentTarget.value)} />
              <MuiButton type="submit" variant="contained" disabled={!query.trim()} loading={loading || undefined} startIcon={<Search size={16} />}
                sx={{ height: 40, px: { xs: 2, sm: 2.5 }, flex: 'none', '&.Mui-disabled': { bgcolor: 'primary.main', color: 'primary.contrastText', opacity: 0.6 } }}>
                Search
              </MuiButton>
            </Box>
            {results === null && !loading && !error && (
              <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                <Typography component="span" sx={{ fontSize: '0.8125rem', color: 'text.secondary', mr: 0.5 }}>Try</Typography>
                {EXAMPLES.slice(0, 3).map((q) => (
                  <Chip key={q} label={q} variant="outlined" clickable onClick={() => void search(undefined, q)} sx={{ maxWidth: '100%', borderColor: 'divider' }} />
                ))}
              </Box>
            )}
            <Group gap={8}>
              <Filter label="Spaces" all="All readable spaces" value={spaces} onChange={setSpaces} options={spaceList} />
              <Select value={mode} onChange={(v) => v && setMode(v)} aria-label="Mode" size="dense" w={{ base: 'auto', sm: 150 }} flex={{ base: '1 1 130px', sm: '0 0 auto' }}
                data={[{ value: 'auto', label: 'Best mode' }, ...(caps.data?.search.modes ?? []).map((m) => ({ value: m, label: m }))]} />
              <Select value={topK} onChange={(v) => v && setTopK(v)} aria-label="Results" size="dense" w={{ base: 'auto', sm: 130 }} flex={{ base: '1 1 120px', sm: '0 0 auto' }}
                data={TOP_K.map((n) => ({ value: n, label: `${n} results` }))} />
            </Group>
          </Stack>
        </form>
      </Section>
      {error && <ErrorBlock error={error} />}
      {loading && <Loading compact />}
      {!loading && results?.length === 0 && (
        <EmptyBlock art="search" title="No readable matches" description="Try other words or spaces."
          action={<Button variant="default" onClick={() => { setQuery(''); setRun(null); setSpaces([]); }}>Clear search</Button>} />
      )}
      {!loading && !!results?.length && run && (
        <Section title="Results" description={`${results.length} ${results.length === 1 ? 'result' : 'results'} for “${asked}”${run.as && run.ms !== undefined ? `, as ${ranAs(run.as)}, in ${run.ms} ms` : ''}`}>
          <Results results={results} asked={asked} spaceNames={spaceNames} />
        </Section>
      )}
      {!loading && run?.insights && <Insights insights={run.insights} />}
    </Stack>
  );

  return (
    <Page title="Playground" jump={false} description={session.saas() ? 'Try a search as you or an agent.' : self ? 'Search and ask, with what you may read.' : 'Search or ask as any agent.'}>
      <Stack gap="md">
        {!self && <RunAs info={info.data} value={persona} onChange={setPersona} />}
        {ask ? (
          <Tabs value={tab} onChange={setTab} keepMounted>
            <Tabs.List>
              <Tabs.Tab value="search">Search</Tabs.Tab>
              <Tabs.Tab value="ask">Ask</Tabs.Tab>
            </Tabs.List>
            <Tabs.Panel value="search" pt="md">{searchPanel}</Tabs.Panel>
            <Tabs.Panel value="ask"><Ask info={info.data} persona={persona} spaceNames={spaceNames} self={self} /></Tabs.Panel>
          </Tabs>
        ) : searchPanel}
      </Stack>
    </Page>
  );
}
