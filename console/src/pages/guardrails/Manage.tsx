// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Switch, TextInput, Tooltip } from '../../ui/kit';
import { Search } from '../../icons';
import { useEffect, useState } from 'react';
import { type GuardrailTemplate, type Guardrails as View, useApi, session } from '../../api';
import { EmptyBlock, ErrorBlock, Page, Section, matches } from '../../ui';
import { CheckList, CheckRow } from '../../ui/CheckRows';
import { Loading } from '../../ui/Loading';
import { displayName } from '../../ui/names';
import { PluginIcon } from '../../ui/PluginIcon';
import { ChainSaveActions, ContentChain } from './ContentChain';
import { LOCKED, settingLabel } from './shared';
import { Preview, TemplateMenu } from './Templates';

// Where the Content chain is managed: which guardrails run, and in what order, from a template or one by one
export default function ManageGuardrails() {
  const view = useApi<View>('/admin/console/guardrails');
  const [chain, setChain] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [trying, setTrying] = useState<GuardrailTemplate | null>(null);
  useEffect(() => setChain(view.data?.active ?? []), [view.data]);

  const saved = view.data?.active ?? [];
  const dirty = JSON.stringify(chain) !== JSON.stringify(saved);
  const available = view.data?.available ?? [];
  const shown = available.filter((g) => matches(search, g.name, displayName(g.name), g.description));
  const about = (name: string) => available.find((g) => g.name === name)?.description || 'A custom content guardrail.';
  const toggle = (name: string, on: boolean) => setChain(on ? [...chain, name] : chain.filter((n) => n !== name));

  return (
    <Page title="Manage guardrails" crumbs={[{ label: 'Guardrails', to: ['guardrails'] }, { label: 'Manage' }]}
      description="Choose checks for every answer, in order."
      actions={view.data ? <ChainSaveActions chain={chain} setChain={setChain} saved={saved} dirty={dirty} onSaved={view.reload} /> : undefined}>
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      {!view.data ? (!view.error && <Loading />) : (
        <>
          {trying && <Preview template={trying} saved={saved} onApplied={() => { setTrying(null); view.reload(); }} onClose={() => setTrying(null)} />}
          <ContentChain chain={chain} setChain={setChain} saved={saved} about={about}
            templates={<TemplateMenu templates={view.data.templates ?? []} saved={saved} onTry={setTrying} onChanged={view.reload} />} />
          <Section title="Available guardrails" description="Switch one on to add it.">
            <TextInput leftSection={<Search size={16} />} placeholder="Search guardrails" value={search} aria-label="Search guardrails" maw={480}
              description={`${shown.length} of ${available.length} shown`} onChange={(e) => setSearch(e.currentTarget.value)} />
            {shown.length === 0 ? <EmptyBlock art="noMatches" title="No matches" description="Try another search."
              action={<Button variant="default" onClick={() => setSearch('')}>Clear search</Button>} /> : (
              <CheckList label="Available guardrails" ordered={false}>
                {shown.map((g) => {
                  const on = chain.includes(g.name);
                  const blocked = !g.installed || !!g.requires?.length;
                  const locked = LOCKED.has(g.name);
                  const why = locked ? 'Always on. The gateway refuses a chain without it.'
                    : session.saas() && (blocked || !g.installed || g.requires?.length) ? 'Not available yet'
                      : !g.installed ? `Needs the ${g.extra} module, from Plugins`
                        : g.requires?.length ? `Set ${g.requires.map(settingLabel).join(' and ')} in values.yaml first` : null;
                  return (
                    <CheckRow key={g.name} icon={<PluginIcon name={g.name} size={36} />} title={displayName(g.name)} description={g.description} dim={!on}
                      chip={locked ? <Badge color="gray">Always on</Badge> : !g.installed ? <Badge color="gray">{session.saas() ? 'Not available yet' : 'Needs a plugin'}</Badge> : undefined}
                      end={(
                        <Tooltip label={why} disabled={!why || !(locked || (blocked && !on))}>
                          <span>
                            <Switch checked={on} disabled={locked || (blocked && !on)} aria-label={`${displayName(g.name)} on`}
                              onChange={(e) => toggle(g.name, e.currentTarget.checked)} />
                          </span>
                        </Tooltip>
                      )} />
                  );
                })}
              </CheckList>
            )}
          </Section>
        </>
      )}
    </Page>
  );
}
