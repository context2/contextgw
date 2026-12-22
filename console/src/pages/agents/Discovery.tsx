// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, MultiSelect, SegmentedControl, Stack, Switch, Text } from '@mantine/core';
import { useState } from 'react';
import { api, useApi } from '../../api';
import { ErrorBlock, Section, notify } from '../../ui';
import { Loading } from '../../ui/Loading';

interface Discovery {
  agent: string; enabled: boolean; mode: 'off' | 'auto'; spaces: string[]; fallback: 'all' | 'candidates' | 'none';
  features: Record<string, boolean>; all_features: string[]; spaces_available: { space_id: string; name: string }[];
}

const FEATURES: Record<string, [string, string]> = {
  query_intent: ['Query intent', 'Picks how many results to return and whether to check the evidence'],
  retrieval_scoring: ['Relevance scoring', 'Drops weak passages before they reach the model'],
  evidence_validation: ['Evidence check', 'Says whether the results are enough to answer, or conflict'],
  query_expansion: ['Related terms', 'Retries once with related terms when nothing is found'],
  security_assessment: ['Risk signal', 'Flags broad requests for everything, advisory only'],
  personalization: ['Personalization', 'Ranks with what the agent remembers about the user'],
  next_steps: ['Next-step hints', 'Suggests the next tool to try when the result is thin'],
};

// How the agent finds content: it names no space, and the gateway picks where to look
export function Discovery({ agent }: { agent: string }) {
  const view = useApi<Discovery>(`/admin/console/agents/${encodeURIComponent(agent)}/discovery`);
  const [draft, setDraft] = useState<Partial<Discovery>>({});
  const [busy, setBusy] = useState(false);
  const d = view.data;
  if (view.error) return <ErrorBlock error={view.error} />;
  if (!d) return <Loading />;
  const now = { ...d, ...draft, features: { ...d.features, ...draft.features } };
  const changed = Object.keys(draft).length > 0;
  const save = async () => {
    setBusy(true);
    const done = await notify(api('/admin/console/agents/discovery', 'PUT', { agent, mode: now.mode, spaces: now.spaces, fallback: now.fallback, features: now.features }), 'Auto discovery saved');
    setBusy(false);
    if (done !== undefined) { setDraft({}); view.refresh(); }
  };
  return (
    <Section title="Auto discovery" description="The agent names no space, and the gateway picks where to look among the spaces it may read.">
      <Stack gap="md">
        {!d.enabled && <Alert color="gray" variant="light">Intelligence is off, so this has no effect yet.</Alert>}
        <Switch label="Auto discovery" description="Searches without spaces are routed first. Naming spaces always works as before."
          checked={now.mode === 'auto'} onChange={(e) => setDraft({ ...draft, mode: e.currentTarget.checked ? 'auto' : 'off' })} />
        {now.mode === 'auto' && (
          <>
            <MultiSelect label="Spaces it may choose among" description="None chosen means every space it may read" placeholder="Every readable space" searchable clearable
              data={d.spaces_available.map((s) => ({ value: s.space_id, label: s.name }))} value={now.spaces} onChange={(v) => setDraft({ ...draft, spaces: v })} />
            <Stack gap={6}>
              <Text size="sm" fw={500}>When it is not sure</Text>
              <SegmentedControl size="xs" aria-label="When it is not sure" value={now.fallback} onChange={(v) => setDraft({ ...draft, fallback: v as Discovery['fallback'] })}
                data={[{ value: 'all', label: 'Search them all' }, { value: 'candidates', label: 'List the candidates' }, { value: 'none', label: 'Return nothing' }]} />
            </Stack>
            <Stack gap="sm">
              <Text size="sm" fw={500}>Also for this agent</Text>
              {d.all_features.map((name) => (
                <Switch key={name} label={FEATURES[name]?.[0] ?? name} description={FEATURES[name]?.[1]} checked={!!now.features[name]}
                  onChange={(e) => setDraft({ ...draft, features: { ...draft.features, [name]: e.currentTarget.checked } })} />
              ))}
            </Stack>
          </>
        )}
        <div><Button onClick={save} loading={busy} disabled={!changed}>Save</Button></div>
      </Stack>
    </Section>
  );
}
