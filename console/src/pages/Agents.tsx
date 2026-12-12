// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { ActionIcon, Anchor, Badge, Button, Group, Progress, RingProgress, SimpleGrid, Skeleton, Stack, Tabs, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { Pin, PinOff, Trash } from '../icons';
import { useState } from 'react';
import { api, useApi, useLive } from '../api';
import { type Column, DataTable, ErrorBlock, ListShell, Meta, Page, Section, Summary, ViewSwitch, notify, relativeTime, useGo, useListing } from '../ui';
import { Orb } from '../ui/Orb';
import { RowMenu } from '../ui/RowMenu';
import { IdpBadge, Permissions } from '../ui/status';
import { Agent, Agents, memories, usedOf } from './agents/types';
import { useForget } from './agents/forget';
import { AgentTokens } from './agents/AgentTokens';
import { Limits } from './agents/Limits';
import { History } from './agents/History';
import { AgentAccess } from './agents/AgentAccess';

export default function AgentsPage({ id }: { id?: string }) {
  return id ? <AgentView id={id} /> : <AgentList />;
}

function AgentList() {
  const view = useApi<Agents>('/admin/console/agents');
  useLive(view.refresh);
  const go = useGo();
  const { ask: askForget, dialog } = useForget(view.refresh);
  const open = (agent: string) => go('agents', agent);

  const [layout, setLayout] = useState('cards');
  const data = view.data;
  const agents = data?.agents ?? [];
  const list = useListing(agents, {
    search: (a) => [a.agent, ...a.owners.map((o) => o.user)],
    sorts: { agent: (a) => a.agent.toLowerCase(), requests: (a) => a.usage.requests_today ?? 0, memories, users: (a) => a.owners.length, used: usedOf },
    sort: ['agent', 'asc'],
  });
  const users = new Set(agents.flatMap((a) => a.owners.map((o) => o.user ?? `${a.agent}:self`)));
  const quota = agents.find((a) => a.usage.tokens_per_day)?.usage.tokens_per_day ?? null;
  const figure = (n: number | string) => (data ? n : view.error ? '—' : <Skeleton height={26} width={56} />);

  const columns: Column<Agent>[] = [
    { key: 'agent', title: 'Agent', sortable: true, render: (a) => (
      <Group gap={6} wrap="nowrap"><Text size="sm" fw={500}>{a.agent}</Text>{a.source === 'idp' && <IdpBadge name={data?.identity_provider} />}{a.idle && <Badge color="gray" variant="outline">No calls yet</Badge>}</Group>
    ) },
    { key: 'requests', title: 'Requests today', sortable: true, align: 'right', render: (a) => <span className="tabular">{a.usage.requests_today?.toLocaleString() ?? '—'}</span> },
    { key: 'permissions', title: 'Permissions', render: (a) => <Permissions value={a.permissions} unknown="Issued elsewhere" /> },
    { key: 'memories', title: 'Memories', sortable: true, align: 'right', render: (a) => <span className="tabular">{memories(a)}</span> },
    { key: 'users', title: 'Users', sortable: true, align: 'right', render: (a) => <span className="tabular">{a.owners.length}</span> },
    {
      key: 'used', title: 'Tokens today', sortable: true, width: 240,
      render: (a) => {
        const q = a.usage.tokens_per_day;
        if (!q) return <Text size="sm" c="dimmed">No quota</Text>;
        const used = usedOf(a);
        const pct = Math.min(100, (used / q) * 100);
        return (
          <Tooltip label={a.usage.resets_at ? `Resets ${new Date(a.usage.resets_at * 1000).toLocaleTimeString()}` : ''} disabled={!a.usage.resets_at}>
            <div>
              <Group justify="space-between" mb={4}>
                <Text size="xs" className="tabular">{used.toLocaleString()} / {q.toLocaleString()}</Text>
                <Text size="xs" c="dimmed">{Math.round(pct)}%</Text>
              </Group>
              <Progress value={pct} size="sm" color={pct >= 100 ? 'red' : pct >= 80 ? 'yellow' : 'blue'} />
            </div>
          </Tooltip>
        );
      },
    },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: 64,
      render: (a) => (
        <RowMenu label={a.agent} actions={[
          { key: 'forget', label: 'Forget all memories', icon: <Trash size={14} />, danger: true, disabled: memories(a) === 0,
            onClick: () => askForget({ agent: a.agent }, `every memory ${a.agent} holds`) },
        ]} />
      ),
    },
  ];

  return (
    <Page title="Agents" description="Agents that called this gateway, their daily token use, and what they remember per user.">
      {view.error && <ErrorBlock error={view.error} />}
      <Summary items={[
        { label: 'Agents', info: 'Agents that have called this gateway.', value: figure(agents.length) },
        { label: 'Memories', info: 'Memories held across all agents.', value: figure(agents.reduce((n, a) => n + memories(a), 0)) },
        { label: 'Users remembered', info: 'Users that agents hold memories for.', value: figure(users.size) },
        { label: 'Daily quota', info: 'Tokens each agent may receive per day.', value: figure(quota ? quota.toLocaleString() : 'None') },
      ]} />
      <div>
        {data && (
          <Text size="xs" c="dimmed" mb="sm">
            Memories belong to {data.memory_scope === 'user' ? 'the user, shared across agents' : 'one agent acting for one user'}
            {data.memory_ttl_days ? ` and expire after ${data.memory_ttl_days} idle days` : ' and are kept until forgotten'}.{' '}
            <Anchor size="xs" onClick={() => go('runtime')}>Change</Anchor>
          </Text>
        )}
        <ListShell state={{ loading: !data && !view.error, count: agents.length, filtered: list.filtered.length }}
          search={list.search} onSearch={list.setSearch} placeholder="Search agents or users"
          toolbar={<ViewSwitch value={layout} onChange={setLayout} />}
          empty={{ art: 'agents', title: 'No agents yet', description: 'Agents appear once they call the gateway.' }}>
          {layout === 'table' ? (
            <DataTable label="Agents" columns={columns} rows={agents} listing={list} rowKey={(a) => a.agent} onRowClick={(a) => open(a.agent)} />
          ) : (
            <div className="cards">
              {list.filtered.map((a) => {
                const q = a.usage.tokens_per_day;
                const pct = q ? Math.min(100, (usedOf(a) / q) * 100) : 0;
                return (
                  <article key={a.agent} className="card beam">
                    <UnstyledButton className="card-body" onClick={() => open(a.agent)}>
                      <Group justify="space-between" wrap="nowrap">
                        <Group gap={12} wrap="nowrap" style={{ minWidth: 0 }}>
                          <Orb name={a.agent} size={44} />
                          <Text fw={600} truncate>{a.agent}</Text>
                          {a.source === 'idp' && <IdpBadge name={data?.identity_provider} />}
                          {a.idle && <Badge color="gray" variant="outline">No calls yet</Badge>}
                        </Group>
                        {!!q && (
                          <RingProgress size={52} thickness={5} sections={[{ value: pct, color: pct >= 100 ? 'red' : pct >= 80 ? 'yellow' : 'blue' }]}
                            label={<Text size="10px" ta="center">{Math.round(pct)}%</Text>} />
                        )}
                      </Group>
                      <Permissions value={a.permissions} unknown="Permissions issued elsewhere" />
                      <Group gap={24}>
                        {([['Requests today', a.usage.requests_today ?? 0], ['Memories', memories(a)], ['Users', a.owners.length]] as const).map(([label, n]) => (
                          <div key={label}><b className="card-figure">{n.toLocaleString()}</b><Text size="xs" c="dimmed">{label}</Text></div>
                        ))}
                      </Group>
                    </UnstyledButton>
                  </article>
                );
              })}
            </div>
          )}
        </ListShell>
      </div>

      {dialog}
    </Page>
  );
}

const WHY = { remember: 'asked to remember', auto: 'captured automatically', digest: 'a digest of faded memories' } as const;

// One agent on its own page: its figures, tokens and daily limit, its permissions and access, and its memories by user
function AgentView({ id }: { id: string }) {
  const view = useApi<Agents>('/admin/console/agents');
  useLive(view.refresh);
  const { ask: askForget, dialog } = useForget(view.refresh);
  const [tab, setTab] = useState('overview');
  const data = view.data;
  const agent = data?.agents.find((a) => a.agent === id);
  const figure = (n: number) => (agent ? n.toLocaleString() : view.error ? '—' : <Skeleton height={26} width={56} />);
  const used = agent ? usedOf(agent) : 0;
  const total = agent ? memories(agent) : 0;
  return (
    <Page title={id} crumbs={[{ label: 'Agents', to: ['agents'] }, { label: id }]}
      description={`${data?.memory_scope === 'user' ? 'Memories are shared per user.' : 'Memories are kept per user it acts for.'}${agent?.source === 'idp' ? ` Created at ${data?.identity_provider ?? 'your identity provider'}.` : ''}`}
      tabs={(
        <Tabs value={tab} onChange={(v) => v && setTab(v)}>
          <Tabs.List>
            <Tabs.Tab value="overview">Overview</Tabs.Tab>
            <Tabs.Tab value="access">Permissions and access</Tabs.Tab>
            <Tabs.Tab value="memories">Memories<Text span c="dimmed" size="xs">{agent ? ` ${total}` : ''}</Text></Tabs.Tab>
          </Tabs.List>
        </Tabs>
      )}
      actions={agent && total > 0 && (
        <Button variant="default" className="btn-danger" leftSection={<Trash size={14} />}
          onClick={() => askForget({ agent: id }, `every memory ${id} holds`)}>Forget all memories</Button>
      )}>
      {view.error && <ErrorBlock error={view.error} />}
      {data && !agent ? <ErrorBlock error={`No agent named ${id} has called this gateway.`} /> : (
        <>
          {tab === 'overview' && (
            <>
              <Summary items={[
                { label: 'Requests today', info: 'Calls this agent made today.', value: figure(agent?.usage.requests_today ?? 0) },
                { label: 'Tokens today', info: 'Tokens returned to it today, counted when it has a limit.', value: figure(used) },
                { label: 'Memories', info: 'Memories it holds across users.', value: figure(total) },
                { label: 'Users', info: 'Users it holds memories for.', value: figure(agent?.owners.length ?? 0) },
              ]} />
              <SimpleGrid cols={{ base: 1, lg: 2 }} spacing={32} verticalSpacing={32}>
                <Section title="Tokens" description="Its tokens that still work. Revoking one refuses it from the next request on.">
                  <AgentTokens agent={id} onRevoked={view.refresh} />
                </Section>
                <Section title="Limits" description="What it may use. No limit by default.">
                  {agent ? <Limits key={`${agent.agent}-${agent.token_limit}-${agent.rate_limit}`} agent={agent} tokensDefault={data?.tokens_per_day ?? 0}
                    rateDefault={data?.rate_per_minute ?? 0} used={used} onSaved={view.refresh} /> : <Skeleton height={120} />}
                </Section>
              </SimpleGrid>
              <Section title="Last 7 days" description="Requests it made each day, and how many were refused.">
                <History agent={id} />
              </Section>
            </>
          )}
          {tab === 'access' && (
            <AgentAccess agent={id} onChanged={view.refresh} />
          )}
          {tab === 'memories' && (
            <Section title="Memories" description="What it remembers, by the user it acted for.">
              {!agent ? <Skeleton height={80} /> : agent.owners.length === 0 ? (
                <p className="side-quiet">Nothing remembered yet. Memories appear when this agent saves one with remember.</p>
              ) : (
                <Stack gap="lg">
                  {agent.owners.map((o) => (
                    <section key={o.user ?? '-'} className="side-facet">
                      <h3>{o.user ? `For ${o.user}` : 'On its own'}<span className="tabular">{o.memories.length}</span></h3>
                      <ul className="side-list">
                        {o.memories.map((m) => (
                          <li key={m.memory_id} className="side-memory">
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.content}</Text>
                              <Meta items={[
                                `Updated ${relativeTime(m.last_updated)}`, `importance ${m.importance.toFixed(2)}`,
                                m.last_accessed ? `recalled ${relativeTime(m.last_accessed)}, ${m.hits ?? 0} times` : 'never recalled',
                                WHY[m.origin ?? 'remember'], ...(m.pinned ? ['pinned'] : []),
                              ]} />
                              {m.source_turn && <Text size="xs" c="dimmed" mt={2}>From: {m.source_turn}</Text>}
                            </div>
                            <Tooltip label={m.pinned ? 'Let it fade again' : 'Pin: never fades or expires'}>
                              <ActionIcon aria-label={m.pinned ? 'Unpin this memory' : 'Pin this memory'}
                                onClick={async () => { await notify(api('/admin/console/memories/pin', 'POST', { memory_id: m.memory_id, pinned: !m.pinned }), m.pinned ? 'Unpinned' : 'Pinned'); view.refresh(); }}>
                                {m.pinned ? <PinOff size={14} /> : <Pin size={14} />}
                              </ActionIcon>
                            </Tooltip>
                            <Tooltip label="Forget">
                              <ActionIcon className="row-action-danger" aria-label="Forget this memory" onClick={() => askForget({ memory_id: m.memory_id }, 'this memory')}><Trash size={14} /></ActionIcon>
                            </Tooltip>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </Stack>
              )}
            </Section>
          )}
        </>
      )}
      {dialog}
    </Page>
  );
}
