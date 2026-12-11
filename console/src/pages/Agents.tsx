// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  ActionIcon, Alert, Anchor, Button, Checkbox, Group, NumberInput, Progress, RingProgress, SegmentedControl, Select, SimpleGrid, Skeleton, Stack, Tabs,
  TagsInput, Text, Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { Trash } from '../icons';
import { useEffect, useState } from 'react';
import { api, session, useApi, useLive } from '../api';
import {
  CodeBlock, type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, ListShell, Meta, Page, Section, Summary, ViewSwitch, notify, relativeTime, useGo,
  useListing,
} from '../ui';
import { Orb } from '../ui/Orb';
import { RowMenu } from '../ui/RowMenu';
import { IdpBadge, PERMISSIONS, Permissions, StatusBadge } from '../ui/status';
import { LIFETIMES } from './Tokens';
import { SkeletonAgentCards } from '../ui/Skeletons';

interface Memory { memory_id: string; content: string; importance: number; last_updated: string | null }
interface Agent {
  agent: string;
  usage: { requests_today: number | null; tokens_per_day: number | null; tokens_remaining?: number; resets_at?: number };
  owners: { user: string | null; memories: Memory[] }[];
  source: 'idp' | null;
  token_limit: number | null;
  permissions?: string[] | null;
}
interface Agents { agents: Agent[]; memory_scope: 'agent' | 'user'; memory_ttl_days: number; identity_provider?: string | null; tokens_per_day: number }
interface Access {
  agent: string; groups: string[]; scopes: string[]; admin: boolean; permissions: string[] | null; tokens: number; editable: boolean;
  spaces: { space_id: string; name: string; write: boolean }[];
}
interface Granted { token: string | null; id?: string; expires_in?: number; revoked: string[]; updated: number }
type Forget = { memory_id?: string; agent?: string; user?: string | null };

const memories = (a: Agent) => a.owners.reduce((n, o) => n + o.memories.length, 0);
const usedOf = (a: Agent) => {
  const quota = a.usage.tokens_per_day;
  return quota ? quota - (a.usage.tokens_remaining ?? quota) : 0;
};

function useForget(refresh: () => void) {
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const forget = async (body: Forget) => {
    await notify(api('/admin/console/memories/forget', 'POST', body), 'Forgotten');
    refresh();
  };
  const ask = (body: Forget, label: string) => setConfirm({
    title: 'Forget memories?', label: 'Forget', danger: true, run: () => forget(body),
    body: `This permanently forgets ${label}.`,
  });
  return { ask, dialog: <Confirm state={confirm} onClose={() => setConfirm(null)} /> };
}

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
      <Group gap={6} wrap="nowrap"><Text size="sm" fw={500}>{a.agent}</Text>{a.source === 'idp' && <IdpBadge name={data?.identity_provider} />}</Group>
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
          skeleton={layout === 'table' ? undefined : <SkeletonAgentCards />}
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
      description={<Group gap={8} component="span">
        {data?.memory_scope === 'user' ? 'Memories are shared per user.' : 'Memories are kept per user it acts for.'}
        {agent?.source === 'idp' && <IdpBadge name={data?.identity_provider} />}
      </Group>}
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
                <Section title="Daily token limit" description="Tokens it may receive per day. No limit by default.">
                  {agent ? <TokenLimit key={`${agent.agent}-${agent.token_limit}`} agent={agent} fallback={data?.tokens_per_day ?? 0} used={used} onSaved={view.refresh} /> : <Skeleton height={120} />}
                </Section>
              </SimpleGrid>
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
                              <Meta items={[`Updated ${relativeTime(m.last_updated)}`, `importance ${m.importance.toFixed(2)}`]} />
                            </div>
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

interface AgentToken { id: string; subject: string; groups: string[]; scopes?: string[]; issued_at: number; expires_at: number | null; status: string; source?: 'idp' }

// The agent's working tokens, each revocable here as on the Tokens page
function AgentTokens({ agent, onRevoked }: { agent: string; onRevoked: () => void }) {
  const view = useApi<{ managed: boolean; tokens: AgentToken[] }>('/admin/console/tokens');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const self = session.claims().jti ?? null;
  const mine = (view.data?.tokens ?? []).filter((t) => t.subject === agent && t.status === 'active');
  const revoke = (t: AgentToken) => setConfirm({
    title: 'Revoke token?', label: 'Revoke', danger: true,
    body: `${agent} can no longer call the gateway with it. This cannot be undone.${t.id === self ? ' This console uses it, so you will be signed out.' : ''}`,
    run: async () => {
      const done = await notify(api(`/admin/console/tokens/${t.id}/revoke`, 'POST'), `Revoked a token for ${agent}`);
      if (done && t.id === self) session.signOut();
      else { view.reload(); onRevoked(); }
    },
  });
  if (view.error) return <ErrorBlock error={view.error} />;
  if (!view.data) return <Skeleton height={80} />;
  if (!view.data.managed) return <p className="side-quiet">Its tokens come from your identity provider; revoke them there.</p>;
  if (!mine.length) return <p className="side-quiet">No working token was issued here for {agent}. Issue one on the Connect page.</p>;
  return (
    <>
      <ul className="side-list">
        {mine.map((t) => (
          <li key={t.id}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <Group gap={6}><Permissions value={t.scopes ?? []} />{t.source === 'idp' && <IdpBadge />}</Group>
              <Meta items={[`Issued ${relativeTime(new Date(t.issued_at * 1000).toISOString())}`,
                t.expires_at ? `expires ${relativeTime(new Date(t.expires_at * 1000).toISOString())}` : 'no expiry',
                t.groups.length ? `groups ${t.groups.join(', ')}` : 'no groups']} />
            </div>
            <Button size="compact-xs" variant="default" className="btn-danger" onClick={() => revoke(t)}>Revoke</Button>
          </li>
        ))}
      </ul>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

// The tokens one agent may receive per day: no limit by default, its own limit, or the gateway's default when one is set
function TokenLimit({ agent, fallback, used, onSaved }: { agent: Agent; fallback: number; used: number; onSaved: () => void }) {
  const own = agent.token_limit;
  const quota = agent.usage.tokens_per_day;
  const [mode, setMode] = useState<'none' | 'limit'>(own === null ? (fallback ? 'limit' : 'none') : own ? 'limit' : 'none');
  const [amount, setAmount] = useState<number>(own || fallback || 100000);
  const [busy, setBusy] = useState(false);
  const save = async (tokens: number | null) => {
    setBusy(true);
    await notify(api('/admin/console/agents/limit', 'PUT', { agent: agent.agent, tokens_per_day: tokens }), 'Limit saved');
    setBusy(false);
    onSaved();
  };
  const changed = (mode === 'none' ? 0 : amount) !== (own ?? fallback);
  return (
    <Stack gap="sm">
        <SegmentedControl size="xs" value={mode} onChange={(v) => setMode(v as 'none' | 'limit')} aria-label="Daily token limit"
          data={[{ value: 'none', label: 'No limit' }, { value: 'limit', label: 'Limit' }]} />
        {mode === 'limit' && (
          <NumberInput size="xs" min={1} step={1000} thousandSeparator label="Tokens per day" value={amount}
            onChange={(v) => setAmount(Math.max(1, Number(v) || 1))} />
        )}
        {!!quota && (
          <>
            <Progress value={Math.min(100, (used / quota) * 100)} size="sm" color={used >= quota ? 'red' : used >= quota * 0.8 ? 'yellow' : 'blue'} />
            <p className="side-quiet">
              {used.toLocaleString()} of {quota.toLocaleString()} tokens used{agent.usage.resets_at ? `, resets ${relativeTime(new Date(agent.usage.resets_at * 1000).toISOString())}` : ''}
            </p>
          </>
        )}
        <p className="side-quiet">{own === null ? (fallback ? `Follows the gateway's default of ${fallback.toLocaleString()} tokens.` : 'No limit, the default.') : 'Set for this agent.'}</p>
        <Group gap="xs">
          <Button size="xs" loading={busy} disabled={!changed} onClick={() => save(mode === 'none' ? 0 : amount)}>Save</Button>
          {own !== null && <Button size="xs" variant="subtle" color="gray" disabled={busy} onClick={() => save(null)}>Use the default</Button>}
        </Group>
    </Stack>
  );
}

// What the agent may do and the spaces it can use; saving reissues its token, or changes an identity provider agent at once
function AgentAccess({ agent, onChanged }: { agent: string; onChanged: () => void }) {
  const [access, setAccess] = useState<Access | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [groups, setGroups] = useState<string[]>([]);
  const [scopes, setScopes] = useState<string[]>([]);
  const [hours, setHours] = useState('24');
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<Granted | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const load = (draft?: string[]) => api<Access>('/admin/console/agents/access', 'POST', { agent, groups: draft }).then((a) => {
    setAccess(a);
    if (!draft) { setGroups(a.groups); setScopes(a.scopes); }
  }, (e: Error) => setError(e.message));
  useEffect(() => { void load(); }, [agent]);
  const editGroups = (next: string[]) => { setGroups(next); void load(next); };
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const changed = !!access && (!same(groups, access.groups) || !same(scopes, access.scopes));
  const self = session.claims().jti ?? null;
  const save = () => setConfirm({
    title: 'Change permissions?', label: 'Save', danger: false,
    body: access?.tokens ? `${agent}'s working tokens are revoked and one new token is issued with these permissions and groups. Agents created at your identity provider change at once, with no new token.`
      : `A new token is issued for ${agent} with these permissions and groups.`,
    run: async () => {
      setBusy(true);
      const done = await notify(api<Granted>('/admin/console/agents/grant', 'PUT', { agent, groups, scopes, ttl_hours: Number(hours) }), `Permissions changed for ${agent}`);
      setBusy(false);
      if (!done) return;
      if (self && done.revoked.includes(self)) { session.signOut(); return; }
      setIssued(done);
      onChanged();
      void load();
    },
  });
  if (error) return <ErrorBlock error={error} />;
  if (!access) return <Skeleton height={240} />;
  return (
    <SimpleGrid cols={{ base: 1, lg: 2 }} spacing={32} verticalSpacing={32}>
      <Section title="Permissions" description="What it may do, and the groups that decide its spaces. Saving issues it a new token.">
        <Stack gap="md">
          <Checkbox.Group label="Permissions" value={scopes} onChange={(v) => setScopes(v.includes('cx:*') ? ['cx:*'] : v)}
            description="None chosen: search, read and write. All (*): every permission.">
            <Group gap="lg" mt={8}>
              {PERMISSIONS.map((perm) => (
                <Checkbox key={perm.value} value={perm.value} label={perm.label} disabled={perm.value !== 'cx:*' && scopes.includes('cx:*')} />
              ))}
            </Group>
          </Checkbox.Group>
          <TagsInput label="Groups" placeholder="Type and press Enter" value={groups} onChange={(v) => editGroups(v.map((g) => g.trim()).filter(Boolean))}
            description="Spaces that grant group:<name> become readable" />
          <Select label="New token valid for" value={hours} onChange={(v) => v && setHours(v)} data={LIFETIMES} maw={240}
            description="For a token issued by this gateway" />
          <Group><Button loading={busy} disabled={!changed || !access.editable} onClick={save}>Save and reissue token</Button></Group>
          {issued?.token && (
            <Stack gap="sm">
              <Alert color="blue" variant="light" title={`New token for ${agent}`}>
                Copy it now. It is not stored and won't be shown again. Its earlier tokens no longer work.
              </Alert>
              <CodeBlock code={`export GATEWAY_TOKEN="${issued.token}"`} />
            </Stack>
          )}
          {issued && !issued.token && <Text size="sm" c="dimmed">Changed at your identity provider's agent; its token works as before, with the new permissions.</Text>}
        </Stack>
      </Section>
      <Section title="Spaces it can use" description={access.admin ? 'An admin: it may read and write every space and every document.' : changed ? 'With the groups above, once saved.' : 'With its permissions and groups now.'}>
        {access.spaces.length === 0 ? <p className="side-quiet">No space grants it access. Add a group a space grants, or grant agent:{agent} on a space.</p> : (
          <ul className="side-list">
            {access.spaces.map((sp) => (
              <li key={sp.space_id}>
                <span className="side-path">{sp.name}</span>
                <StatusBadge tone={sp.write ? 'success' : 'neutral'}>{sp.write ? 'Read and write' : 'Read'}</StatusBadge>
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </SimpleGrid>
  );
}
