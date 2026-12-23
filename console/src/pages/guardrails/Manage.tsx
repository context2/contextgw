// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Group, Stack, Switch, Text, TextInput, Tooltip } from '@mantine/core';
import { Search } from '../../icons';
import { useEffect, useState } from 'react';
import { type GuardrailTemplate, type Guardrails as View, useApi, session } from '../../api';
import { ErrorBlock, Page, matches } from '../../ui';
import { Loading } from '../../ui/Loading';
import { displayName } from '../../ui/names';
import { PluginIcon } from '../../ui/PluginIcon';
import { ContentChain } from './ContentChain';
import { LOCKED, settingLabel } from './shared';
import { Preview, TemplateMenu } from './Templates';

// Where the Content Chain is managed: which guardrails run, and in what order, from a template or one by one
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
    <Page title="Manage Guardrails" crumbs={[{ label: 'Guardrails', to: ['guardrails'] }, { label: 'Manage' }]}
      description="Choose checks for every answer, in order.">
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      {!view.data ? (!view.error && <Loading />) : (
        <Stack gap="md">
          {trying && <Preview template={trying} saved={saved} onApplied={() => { setTrying(null); view.reload(); }} onClose={() => setTrying(null)} />}
          <Stack gap="xl">
                <ContentChain chain={chain} setChain={setChain} saved={saved} dirty={dirty} about={about} onSaved={view.reload}
                  templates={<TemplateMenu templates={view.data.templates ?? []} saved={saved} onTry={setTrying} onChanged={view.reload} />} />
                <section className="gr-card" aria-label="Available Guardrails">
                  <header className="gr-head">
                    <div>
                      <h2>Available Guardrails<span>{available.length}</span></h2>
                      <p>Switch one on to add it.</p>
                    </div>
                  </header>
                  <div className="cat">
                    <TextInput leftSection={<Search size={14} />} placeholder="Search guardrails" value={search} aria-label="Search guardrails"
                      rightSection={<span className="cat-count">{shown.length}/{available.length}</span>} rightSectionWidth={56}
                      onChange={(e) => setSearch(e.currentTarget.value)} />
                    {shown.length === 0 ? <Text size="sm" c="dimmed" ta="center" py="xl">No matches.</Text> : (
                      <ul className="cat-list">
                        {shown.map((g) => {
                          const on = chain.includes(g.name);
                          const blocked = !g.installed || !!g.requires?.length;
                          const locked = LOCKED.has(g.name);
                          const why = locked ? 'Always on: the gateway refuses a chain without it'
                            : blocked && session.saas() ? 'Not available yet'
                              : !g.installed ? `Needs the ${g.extra} module, from Plugins`
                                : g.requires?.length ? `Set ${g.requires.map(settingLabel).join(' and ')} in values.yaml first` : null;
                          return (
                            <li key={g.name} className="cat-item">
                              <PluginIcon name={g.name} size={32} />
                              <div className="cat-text">
                                <b>{displayName(g.name)}</b>
                                <span>{g.description}</span>
                                {!g.installed && <code className="cat-note">{session.saas() ? 'Not available yet' : `needs the ${g.extra} module, from Plugins`}</code>}
                              </div>
                              <Group gap={8} wrap="nowrap">
                                <Tooltip label={why} disabled={!why || !(locked || (blocked && !on))} withArrow>
                                  <span>
                                    <Switch checked={on} disabled={locked || (blocked && !on)} aria-label={`${displayName(g.name)} on`}
                                      onChange={(e) => toggle(g.name, e.currentTarget.checked)} />
                                  </span>
                                </Tooltip>
                              </Group>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </section>
          </Stack>
        </Stack>
      )}
    </Page>
  );
}
