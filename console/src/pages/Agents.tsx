// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { ActionIcon, Anchor, Button, Drawer, Group, Progress, RingProgress, Skeleton, Stack, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { Trash } from '../icons';
import { useState } from 'react';
import { api, useApi, useLive } from '../api';
import {
  type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, ListShell, Meta, Page, Summary, ViewSwitch, notify, relativeTime, useGo,
  useListing,
} from '../ui';
import { Orb } from '../ui/Orb';
import { RowMenu } from '../ui/RowMenu';
import { IdpBadge } from '../ui/status';
import { SkeletonAgentCards } from '../ui/Skeletons';

interface Memory { memory_id: string; content: string; importance: number; last_updated: string | null }
interface Agent {
  agent: string;
  usage: { requests_today: number | null; tokens_per_day: number | null; tokens_remaining?: number; resets_at?: number };
  owners: { user: string | null; memories: Memory[] }[];
  source: 'idp' | null;
}
interface Agents { agents: Agent[]; memory_scope: 'agent' | 'user'; memory_ttl_days: number }
type Forget = { memory_id?: string; agent?: string; user?: string | null };

export default function AgentsPage() {
  const view = useApi<Agents>('/admin/console/agents');
  useLive(view.refresh);
  const go = useGo();
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  const [layout, setLayout] = useState('cards');
  const forget = async (body: Forget) => {
    await notify(api('/admin/console/memories/forget', 'POST', body), 'Forgotten');
    view.refresh();
  };
  const askForget = (body: Forget, label: string) => setConfirm({
    title: 'Forget memories?', label: 'Forget', danger: true, run: () => forget(body),
    body: `This permanently forgets ${label}.`,
  });
  const data = view.data;
  const agents = data?.agents ?? [];
  const memories = (a: Agent) => a.owners.reduce((n, o) => n + o.memories.length, 0);
  const usedOf = (a: Agent) => {
    const quota = a.usage.tokens_per_day;
    return quota ? quota - (a.usage.tokens_remaining ?? quota) : 0;
  };
  const list = useListing(agents, {
    search: (a) => [a.agent, ...a.owners.map((o) => o.user)],
    sorts: { agent: (a) => a.agent.toLowerCase(), requests: (a) => a.usage.requests_today ?? 0, memories, users: (a) => a.owners.length, used: usedOf },
    sort: ['agent', 'asc'],
  });
  const users = new Set(agents.flatMap((a) => a.owners.map((o) => o.user ?? `${a.agent}:self`)));
  const quota = agents.find((a) => a.usage.tokens_per_day)?.usage.tokens_per_day ?? null;
  const figure = (n: number | string) => (data ? n : view.error ? '—' : <Skeleton height={26} width={56} />);
  const selected = agents.find((a) => a.agent === open);

  const columns: Column<Agent>[] = [
    { key: 'agent', title: 'Agent', sortable: true, render: (a) => (
      <Group gap={6} wrap="nowrap"><Text size="sm" fw={500}>{a.agent}</Text>{a.source === 'idp' && <IdpBadge />}</Group>
    ) },
    { key: 'requests', title: 'Requests today', sortable: true, align: 'right', render: (a) => <span className="tabular">{a.usage.requests_today?.toLocaleString() ?? '—'}</span> },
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
          skeleton={layout === 'table' ? undefined : <SkeletonAgentCards />}
          empty={{ art: 'agents', title: 'No agents yet', description: 'Agents appear once they call the gateway.' }}>
          {layout === 'table' ? (
            <DataTable label="Agents" columns={columns} rows={agents} listing={list} rowKey={(a) => a.agent} onRowClick={(a) => setOpen(a.agent)} />
          ) : (
            <div className="cards">
              {list.filtered.map((a) => {
                const q = a.usage.tokens_per_day;
                const pct = q ? Math.min(100, (usedOf(a) / q) * 100) : 0;
                return (
                  <article key={a.agent} className="card beam">
                    <UnstyledButton className="card-body" onClick={() => setOpen(a.agent)}>
                      <Group justify="space-between" wrap="nowrap">
                        <Group gap={12} wrap="nowrap" style={{ minWidth: 0 }}>
                          <Orb name={a.agent} size={44} />
                          <Text fw={600} truncate>{a.agent}</Text>
                          {a.source === 'idp' && <IdpBadge />}
                        </Group>
                        {!!q && (
                          <RingProgress size={52} thickness={5} sections={[{ value: pct, color: pct >= 100 ? 'red' : pct >= 80 ? 'yellow' : 'blue' }]}
                            label={<Text size="10px" ta="center">{Math.round(pct)}%</Text>} />
                        )}
                      </Group>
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

      <Drawer opened={!!selected} onClose={() => setOpen(null)} size="md" classNames={{ body: 'side-body', header: 'side-header' }}
        title={selected && (
          <span className="dialog-head">
            <Orb name={selected.agent} size={38} />
            <span style={{ minWidth: 0 }}>
              <Group gap={6} wrap="nowrap"><b>{selected.agent}</b>{selected.source === 'idp' && <IdpBadge />}</Group>
              <small>{data?.memory_scope === 'user' ? 'Memories are shared per user' : 'Memories are kept per user it acts for'}</small>
            </span>
          </span>
        )}>
        {selected && (() => {
          const q = selected.usage.tokens_per_day, used = usedOf(selected), total = memories(selected);
          return (
            <Stack gap="lg">
              <dl className="side-stats">
                {([['Requests today', selected.usage.requests_today ?? 0], ['Tokens today', used], ['Memories', total], ['Users', selected.owners.length]] as const)
                  .map(([label, n]) => <div key={label}><dt>{label}</dt><dd className="tabular">{n.toLocaleString()}</dd></div>)}
              </dl>
              {!!q && (
                <section className="side-facet">
                  <h3>Daily token quota</h3>
                  <Progress value={Math.min(100, (used / q) * 100)} size="sm" color={used >= q ? 'red' : used >= q * 0.8 ? 'yellow' : 'blue'} />
                  <p className="side-quiet" style={{ marginTop: 8 }}>
                    {used.toLocaleString()} of {q.toLocaleString()} tokens used{selected.usage.resets_at ? `, resets ${relativeTime(new Date(selected.usage.resets_at * 1000).toISOString())}` : ''}
                  </p>
                </section>
              )}
              {selected.owners.length === 0 ? (
                <section className="side-facet">
                  <h3>Memories<span className="tabular">0</span></h3>
                  <p className="side-quiet">Nothing remembered yet. Memories appear when this agent saves one with remember.</p>
                </section>
              ) : selected.owners.map((o) => (
                <section key={o.user ?? '-'} className="side-facet">
                  <h3>
                    {o.user ? `For ${o.user}` : 'Acting alone'}<span className="tabular">{o.memories.length}</span>
                    <Button size="compact-xs" variant="default" className="btn-danger" ml="auto"
                      onClick={() => askForget({ agent: selected.agent, user: o.user }, `what ${selected.agent} remembers for ${o.user ?? 'itself'}`)}>
                      Forget all
                    </Button>
                  </h3>
                  <ul className="side-list">
                    {o.memories.map((m) => (
                      <li key={m.memory_id} className="side-memory">
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.content}</Text>
                          <Meta items={[relativeTime(m.last_updated), `Importance ${m.importance.toFixed(2)}`]} />
                        </div>
                        <Tooltip label="Forget">
                          <ActionIcon className="row-action-danger" aria-label="Forget this memory" onClick={() => forget({ memory_id: m.memory_id })}><Trash size={14} /></ActionIcon>
                        </Tooltip>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </Stack>
          );
        })()}
      </Drawer>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
