// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Select, Stack, TextInput } from '../ui/kit';
import { Search } from '../icons';
import { type FormEvent, useState } from 'react';
import { session, type Status, useApi } from '../api';
import { EmptyBlock, ErrorBlock, Page, Section } from '../ui';
import { Filter } from '../ui/Filter';
import { Loading } from '../ui/Loading';
import { Insights } from './playground/Insights';
import { Results } from './playground/Results';
import { RunAs } from './playground/RunAs';
import { type Persona, type PlaygroundInfo, type SearchRun, playgroundSearch, ranAs } from './playground/types';

const TOP_K = ['5', '10', '20', '50'];
const EXAMPLES = ['How do I roll back a deployment?', 'What happens in my first week?', 'Which vendors do we integrate with?'];

export default function SearchPage() {
  const self = !session.can('agents:impersonate');  // a person who is not an admin searches as themselves
  const status = useApi<Status>(self ? null : '/admin/status');
  const mine = useApi<{ spaces: { space_id: string; name: string }[] }>(self ? '/me' : null);
  const info = useApi<PlaygroundInfo>(self ? null : '/admin/console/playground');
  const [persona, setPersona] = useState<Persona>({ agent: '', user: '' });
  const [query, setQuery] = useState('');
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
      const body = { query: text, top_k: Number(topK), spaces: spaces.length ? spaces : undefined };
      setRun(await playgroundSearch(body, self, persona));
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

  return (
    <Page title="Playground" jump={false} description={session.saas() ? 'Try a search as you or an agent.' : self ? 'Search with what you may read.' : 'Search as any agent.'}>
      <Stack gap="md">
        {!self && <RunAs info={info.data} value={persona} onChange={setPersona} />}
        <Section title="Search" description="Results the chosen identity may read.">
          <form onSubmit={search} aria-label="Search">
            <Stack gap="md">
              <div className="flex items-end gap-2">
                <TextInput autoFocus className="min-w-0 flex-1" leftSection={<Search size={16} />} value={query}
                  placeholder="How do I roll back a deployment?" aria-label="Query" onChange={(e) => setQuery(e.currentTarget.value)} />
                <Button type="submit" disabled={!query.trim()} loading={loading || undefined} leftSection={<Search size={16} />}>Search</Button>
              </div>
              {results === null && !loading && !error && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[0.8125rem] text-kumo-subtle">Try</span>
                  {EXAMPLES.map((q) => (
                    <button key={q} type="button" onClick={() => void search(undefined, q)}
                      className="cursor-pointer rounded-full border border-kumo-hairline bg-transparent px-3 py-1 text-[0.8125rem] text-kumo-default hover:bg-kumo-tint focus-visible:outline-2 focus-visible:outline-kumo-brand">{q}</button>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Filter label="Spaces" all="All readable spaces" value={spaces} onChange={setSpaces} options={spaceList} />
                <Select value={topK} onChange={(v) => v && setTopK(v)} aria-label="Results" className="w-36"
                  data={TOP_K.map((n) => ({ value: n, label: `${n} results` }))} />
              </div>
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
    </Page>
  );
}
