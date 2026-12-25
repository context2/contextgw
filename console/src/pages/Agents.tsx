// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Anchor, Button, Group, Skeleton, Stack, Text, Tooltip } from '../ui/kit';
import { Pin, PinOff, Trash } from '../icons';
import { api, session, useApi, useLive } from '../api';
import { type Column, DataTable, ErrorBlock, ListShell, Meta, Page, Section, Summary, notify, relativeTime, useGo, useListing } from '../ui';
import { StatRow } from '../ui/Stat';
import { PageTabs, type TabItem, useTab } from '../ui/PageTabs';
import { RowMenu } from '../ui/RowMenu';
import { NameAvatar } from '../ui/NameAvatar';
import { DetailsCard } from '../ui/DetailParts';
import { Permissions } from '../ui/status';
import { Agent, Agents, memories, usedOf } from './agents/types';
import { useForget } from './agents/forget';
import { AgentTokens } from './agents/AgentTokens';
import { Limits } from './agents/Limits';
import { History } from './agents/History';
import { AgentAccess } from './agents/AgentAccess';
import { Discovery } from './agents/Discovery';

export default function AgentsPage({ id }: { id?: string }) {
  return id ? <AgentView id={id} /> : <AgentList />;
}

function AgentList() {
  const view = useApi<Agents>('/admin/console/agents');
  useLive(view.refresh);
  const go = useGo();
  const { ask: askForget, dialog } = useForget(view.refresh);
  const open = (agent: string) => go('agents', agent);

  const data = view.data;
  const agents = data?.agents ?? [];
  const list = useListing(agents, {
    search: (a) => [a.agent, ...a.owners.map((o) => o.user)],
    sorts: { agent: (a) => a.agent.toLowerCase(), requests: (a) => a.usage.requests_today ?? 0, memories, users: (a) => a.owners.length, used: usedOf },
    sort: ['agent', 'asc'],
  });
  const users = new Set(agents.flatMap((a) => a.owners.map((o) => o.user ?? `${a.agent}:self`)));
  const figure = (n: number | string) => (data ? n : view.error ? '—' : <Skeleton height={26} width={56} />);

  const columns: Column<Agent>[] = [
    { key: 'agent', title: 'Agent', sortable: true, width: '20%', render: (a) => (
      <Group gap={10} wrap="nowrap"><NameAvatar name={a.agent} kind="agent" size={28} /><Text size="sm" fw={500} truncate>{a.agent}</Text></Group>
    ) },
    { key: 'permissions', title: 'Permissions', width: '24%', render: (a) => <Permissions value={a.permissions} unknown="Issued elsewhere" /> },
    { key: 'requests', title: 'Requests today', sortable: true, align: 'right', width: '12%', render: (a) => <span className="tabular">{(a.usage.requests_today ?? 0).toLocaleString()}</span> },
    { key: 'memories', title: 'Memories', sortable: true, align: 'right', width: '10%', render: (a) => <span className="tabular">{memories(a)}</span> },
    { key: 'users', title: 'Users', sortable: true, align: 'right', width: '8%', render: (a) => <span className="tabular">{a.owners.length}</span> },
    {
      key: 'used', title: 'Tokens today', sortable: true, width: '18%',
      render: (a) => {
        const q = a.usage.tokens_per_day;
        if (!q) return <Text size="sm" c="dimmed">No quota</Text>;
        return (
          <Tooltip label={a.usage.resets_at ? `Resets ${new Date(a.usage.resets_at * 1000).toLocaleTimeString()}` : ''} disabled={!a.usage.resets_at}>
            <div><StatRow label="Used" used={usedOf(a)} cap={q} /></div>
          </Tooltip>
        );
      },
    },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right', width: '8%',
      render: (a) => (
        <RowMenu label={a.agent} actions={[
          { key: 'forget', label: 'Forget all memories', icon: <Trash size={14} />, danger: true, disabled: memories(a) === 0,
            onClick: () => askForget({ agent: a.agent }, `every memory ${a.agent} holds`) },
        ]} />
      ),
    },
  ];

  return (
    <Page title="Agents" description="Your agents and what they remember.">
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      <Summary items={[
        { label: 'Agents', info: session.saas() ? 'Agents registered in this organization.' : 'Agents that have called this gateway.', value: figure(agents.length) },
        { label: 'Memories', info: 'Memories held across all agents.', value: figure(agents.reduce((n, a) => n + memories(a), 0)) },
        { label: 'Users remembered', info: 'Users that agents hold memories for.', value: figure(users.size) },
      ]} />
      <div>
        {data && (
          <Text size="xs" c="dimmed" mb="sm">
            {data.memory_scope === 'user' ? 'Agents share what they remember about each person.' : 'Each agent remembers people on its own.'}{' '}
            {session.can('runtime:edit') && <Anchor size="xs" onClick={() => go('runtime')}>Change</Anchor>}
          </Text>
        )}
        <ListShell state={{ loading: !data && !view.error, count: agents.length, filtered: list.filtered.length }}
          search={list.search} onSearch={list.setSearch} placeholder="Search agents or users" card
          actions={session.can('tokens:issue') ? <Button onClick={() => go('connect')}>Connect an agent</Button> : undefined}
          empty={{ art: 'agents', title: 'No agents yet', description: 'Issue a token to connect one.',
            action: <Button onClick={() => go('connect')}>Connect an agent</Button> }}>
          <DataTable label="Agents" columns={columns} rows={agents} listing={list} rowKey={(a) => a.agent} onRowClick={(a) => open(a.agent)} />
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
  const data = view.data;
  const agent = data?.agents.find((a) => a.agent === id);
  const figure = (n: number) => (agent ? n.toLocaleString() : view.error ? '—' : <Skeleton height={26} width={56} />);
  const used = agent ? usedOf(agent) : 0;
  const total = agent ? memories(agent) : 0;
  const tabs: TabItem[] = [
    { value: 'overview', label: 'Overview' }, { value: 'access', label: 'Permissions and access' },
    { value: 'discovery', label: 'Auto discovery' },
    { value: 'memories', label: <>Memories<Text span c="dimmed" size="xs">{agent ? ` ${total}` : ''}</Text></> },
  ];
  const [tab, setTab] = useTab(tabs);
  return (
    <Page title={id} jump={false} crumbs={[{ label: 'Agents', to: ['agents'] }, { label: id }]}
      heading={<span className="detail-title"><NameAvatar name={id} kind="agent" size={36} />{id}</span>}
      description={`${data?.memory_scope === 'user' ? 'Memories are shared per user.' : 'Memories are kept per user it acts for.'}`}
      tabs={<PageTabs id="agent" tabs={tabs} value={tab} onChange={setTab} />}
      actions={agent && total > 0 && (
        <Button variant="default" className="btn-danger" leftSection={<Trash size={14} />}
          onClick={() => askForget({ agent: id }, `every memory ${id} holds`)}>Forget all memories</Button>
      )}>
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      {data && !agent ? <ErrorBlock error={session.saas() ? `No agent named ${id} here.` : `No agent named ${id} has called this gateway.`} /> : (
        <>
          {tab === 'overview' && (
            <>
              <div className="detail-cols">
                <div className="detail-main">
                  <Section title="Last 7 days" description="Its requests each day, and refusals.">
                    <History agent={id} />
                  </Section>
                  <Section title="Tokens" description="Keys this agent uses to connect.">
                    <AgentTokens agent={id} onRevoked={view.refresh} />
                  </Section>
                  <Section title="Limits" description="What it may use. No limit by default.">
                    {agent ? <Limits key={`${agent.agent}-${agent.token_limit}-${agent.rate_limit}`} agent={agent} tokensDefault={data?.tokens_per_day ?? 0}
                      rateDefault={data?.rate_per_minute ?? 0} used={used} onSaved={view.refresh} /> : <Skeleton height={120} />}
                  </Section>
                </div>
                <div className="detail-side">
                  <DetailsCard rows={[
                    ['Requests today', <span key="r" className="tabular">{figure(agent?.usage.requests_today ?? 0)}</span>],
                    ['Tokens today', <span key="t" className="tabular">{figure(used)}</span>],
                    ['Daily token limit', agent?.usage.tokens_per_day ? <span key="q" className="tabular">{agent.usage.tokens_per_day.toLocaleString()}</span> : 'No limit'],
                    ['Memories', <span key="m" className="tabular">{figure(total)}</span>],
                    ['Users remembered', <span key="u" className="tabular">{figure(agent?.owners.length ?? 0)}</span>],
                    ['Memory', data?.memory_scope === 'user' ? 'Shared per user' : 'Kept per user'],
                    ['Permissions', <Permissions key="p" value={agent?.permissions} unknown="Issued elsewhere" />],
                  ]} />
                </div>
              </div>
            </>
          )}
          {tab === 'access' && (
            <AgentAccess agent={id} onChanged={view.refresh} />
          )}
          {tab === 'discovery' && <Discovery agent={id} />}
          {tab === 'memories' && (
            <Section title="Memories" description="What it remembers about each person.">
              {!agent ? <Skeleton height={80} /> : agent.owners.length === 0 ? (
                <p className="side-quiet">Nothing remembered yet.</p>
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
