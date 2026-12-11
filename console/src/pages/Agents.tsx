// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  ActionIcon, Alert, Anchor, Badge, Button, Checkbox, Group, NumberInput, Progress, RingProgress, SegmentedControl, Select, SimpleGrid, Skeleton, Stack, Tabs,
  TagsInput, Text, Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { RefreshCw, Trash } from '../icons';
import { useEffect, useState } from 'react';
import { api, session, useApi, useLive } from '../api';
import {
  CodeBlock, type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, ListShell, Meta, Page, Section, Summary, ViewSwitch, notify, relativeTime, useGo,
  useListing,
} from '../ui';
import { Orb } from '../ui/Orb';
import { RowMenu } from '../ui/RowMenu';
import { IdpBadge, PERMISSIONS, Permissions, StatusBadge } from '../ui/status';
import { LifetimeField } from '../ui/LifetimeField';
import { DEFAULT_LIFETIME, MAX_HOURS, neverExpires } from '../ui/lifetimes';
import { useRenewToken } from '../ui/RenewToken';
import { SkeletonAgentCards } from '../ui/Skeletons';

interface Memory { memory_id: string; content: string; importance: number; last_updated: string | null }
interface Agent {
  agent: string;
  usage: { requests_today: number | null; tokens_per_day: number | null; tokens_remaining?: number; resets_at?: number };
  owners: { user: string | null; memories: Memory[] }[];
  source: 'idp' | null;
  token_limit: number | null;
  rate_limit?: number | null;
  idle?: boolean;
  permissions?: string[] | null;
}
interface Agents { agents: Agent[]; memory_scope: 'agent' | 'user'; memory_ttl_days: number; identity_provider?: string | null; tokens_per_day: number; rate_per_minute: number }
interface Access {
  agent: string; groups: string[]; scopes: string[]; admin: boolean; permissions: string[] | null; tokens: number; editable: boolean;
  spaces: { space_id: string; name: string; write: boolean; via: 'admin' | 'agent' | 'everyone' | 'group'; granted: boolean }[];
  other_spaces: { space_id: string; name: string }[];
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

// The agent's working tokens, each renewable or revocable here as on the Tokens page
function AgentTokens({ agent, onRevoked }: { agent: string; onRevoked: () => void }) {
  const view = useApi<{ managed: boolean; tokens: AgentToken[] }>('/admin/console/tokens');
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const self = session.claims().jti ?? null;
  const renewal = useRenewToken(() => { view.reload(); onRevoked(); });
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
          <li key={t.id} style={{ flexWrap: 'wrap' }}>
            <div style={{ flex: '1 1 200px', minWidth: 0 }}>
              <Group gap={6} mb={4}>
                <Permissions value={t.scopes ?? []} />{t.source === 'idp' && <IdpBadge />}
                {t.expires_at && !neverExpires(t) && t.expires_at * 1000 - Date.now() < 86_400_000 && <StatusBadge tone="warning">Expires soon</StatusBadge>}
              </Group>
              <Text size="xs" c="dimmed">
                {[`Issued ${relativeTime(new Date(t.issued_at * 1000).toISOString())}`,
                  neverExpires(t) ? 'Never expires' : t.expires_at ? `Expires ${relativeTime(new Date(t.expires_at * 1000).toISOString())}` : 'Expiry set by your provider',
                  t.groups.length ? `Groups ${t.groups.join(', ')}` : 'No groups'].join(' · ')}
              </Text>
            </div>
            <Group gap={6} wrap="nowrap">
              <Button size="sm" variant="default" leftSection={<RefreshCw size={12} />} onClick={() => renewal.open(t)}>Renew</Button>
              <Button size="sm" variant="default" className="btn-danger" onClick={() => revoke(t)}>Revoke</Button>
            </Group>
          </li>
        ))}
      </ul>
      {renewal.dialogs}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </>
  );
}

// One limit: no limit, its own, or the gateway's default when one is set; `value` is its own (null: the default)
function LimitField({ label, unit, own, fallback, value, onChange }: {
  label: string; unit: string; own: number | null; fallback: number; value: number | null; onChange: (v: number | null) => void;
}) {
  const mode = value === null ? 'default' : value === 0 ? 'none' : 'limit';
  return (
    <Stack gap={6}>
      <Text size="sm" fw={500}>{label}</Text>
      <SegmentedControl size="xs" value={mode} aria-label={label}
        onChange={(v) => onChange(v === 'default' ? null : v === 'none' ? 0 : own || fallback || 1000)}
        data={[{ value: 'default', label: fallback ? `Default (${fallback.toLocaleString()})` : 'Default (no limit)' }, { value: 'none', label: 'No limit' }, { value: 'limit', label: 'Its own' }]} />
      {mode === 'limit' && (
        <NumberInput size="xs" min={1} thousandSeparator suffix={` ${unit}`} value={value ?? 1} aria-label={`${label} value`}
          onChange={(v) => onChange(Math.max(1, Number(v) || 1))} />
      )}
    </Stack>
  );
}

// Its daily tokens and requests per minute, each its own, none, or the gateway's default
function Limits({ agent, tokensDefault, rateDefault, used, onSaved }: {
  agent: Agent; tokensDefault: number; rateDefault: number; used: number; onSaved: () => void;
}) {
  const [tokens, setTokens] = useState<number | null>(agent.token_limit);
  const [rate, setRate] = useState<number | null>(agent.rate_limit ?? null);
  const [busy, setBusy] = useState(false);
  const quota = agent.usage.tokens_per_day;
  const changed = tokens !== agent.token_limit || rate !== (agent.rate_limit ?? null);
  const save = async () => {
    setBusy(true);
    await notify(api('/admin/console/agents/limit', 'PUT', { agent: agent.agent, tokens_per_day: tokens, rate_per_minute: rate }), 'Limits saved');
    setBusy(false);
    onSaved();
  };
  return (
    <Stack gap="md">
      <LimitField label="Tokens per day" unit="tokens" own={agent.token_limit} fallback={tokensDefault} value={tokens} onChange={setTokens} />
      {!!quota && (
        <div>
          <Progress value={Math.min(100, (used / quota) * 100)} size="sm" color={used >= quota ? 'red' : used >= quota * 0.8 ? 'yellow' : 'blue'} />
          <p className="side-quiet" style={{ marginTop: 6 }}>
            {used.toLocaleString()} of {quota.toLocaleString()} tokens used today{agent.usage.resets_at ? `, resets ${relativeTime(new Date(agent.usage.resets_at * 1000).toISOString())}` : ''}
          </p>
        </div>
      )}
      <LimitField label="Requests per minute" unit="requests" own={agent.rate_limit ?? null} fallback={rateDefault} value={rate} onChange={setRate} />
      <Group><Button size="xs" loading={busy} disabled={!changed} onClick={save}>Save limits</Button></Group>
    </Stack>
  );
}

// Requests per day for the last week, from the audit log, refused ones shaded
function History({ agent }: { agent: string }) {
  const view = useApi<{ days: { day: string; requests: number; refused: number }[] }>(`/admin/console/agents/${encodeURIComponent(agent)}/history`);
  if (view.error) return <ErrorBlock error={view.error} />;
  if (!view.data) return <Skeleton height={120} />;
  const peak = Math.max(1, ...view.data.days.map((d) => d.requests));
  return (
    <div className="history" role="img" aria-label={view.data.days.map((d) => `${d.day}: ${d.requests} requests, ${d.refused} refused`).join('; ')}>
      {view.data.days.map((d) => (
        <div key={d.day} className="history-day">
          <span className="tabular history-count">{d.requests.toLocaleString()}</span>
          <i style={{ height: `${(d.requests / peak) * 100}%` }}><u style={{ height: d.requests ? `${(d.refused / d.requests) * 100}%` : 0 }} /></i>
          <span className="history-label">{new Date(`${d.day}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}</span>
        </div>
      ))}
    </div>
  );
}

// What the agent may do and the spaces it can use. Permissions and groups ride on its token, so saving them reissues it
// (an identity provider agent changes at once); a space can also be granted to it by name, which needs no new token.
function AgentAccess({ agent, onChanged }: { agent: string; onChanged: () => void }) {
  const [base, setBase] = useState<Access | null>(null);  // as it is now
  const [preview, setPreview] = useState<Access | null>(null);  // with the groups being edited
  const [error, setError] = useState<string | null>(null);
  const [groups, setGroups] = useState<string[]>([]);
  const [scopes, setScopes] = useState<string[]>([]);
  const [hours, setHours] = useState(DEFAULT_LIFETIME);
  const [busy, setBusy] = useState(false);
  const [issued, setIssued] = useState<Granted | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [adding, setAdding] = useState<{ space: string | null; access: string }>({ space: null, access: 'read' });
  const ask = (draft?: string[]) => api<Access>('/admin/console/agents/access', 'POST', { agent, groups: draft });
  const load = () => ask().then((a) => { setBase(a); setPreview(a); setGroups(a.groups); setScopes(a.scopes); }, (e: Error) => setError(e.message));
  useEffect(() => { void load(); }, [agent]);  // eslint-disable-line react-hooks/exhaustive-deps
  const editGroups = (next: string[]) => { setGroups(next); ask(next).then(setPreview, () => undefined); };
  const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
  const changed = !!base && (!same(groups, base.groups) || !same(scopes, base.scopes));
  const self = session.claims().jti ?? null;
  const label = (scope: string) => PERMISSIONS.find((x) => x.value === scope)?.label ?? scope;
  const save = () => {
    if (!base || !preview) return;
    const names = (xs: { name: string }[]) => xs.map((x) => x.name);
    const lines = [
      ...scopes.filter((x) => !base.scopes.includes(x)).map((x) => `Gains the ${label(x)} permission`),
      ...base.scopes.filter((x) => !scopes.includes(x)).map((x) => `Loses the ${label(x)} permission`),
      ...groups.filter((g) => !base.groups.includes(g)).map((g) => `Joins group ${g}`),
      ...base.groups.filter((g) => !groups.includes(g)).map((g) => `Leaves group ${g}`),
      ...names(preview.spaces.filter((x) => !base.spaces.some((b) => b.space_id === x.space_id))).map((n) => `Can now use ${n}`),
      ...names(base.spaces.filter((x) => !preview.spaces.some((b) => b.space_id === x.space_id))).map((n) => `Can no longer use ${n}`),
    ];
    setConfirm({
      title: 'Change permissions?', label: 'Save and reissue',
      body: (
        <Stack gap="xs">
          <ul className="change-list">{lines.map((l) => <li key={l}>{l}</li>)}</ul>
          <Text size="sm" c="dimmed">{base.tokens ? `Its ${base.tokens === 1 ? 'token is' : `${base.tokens} tokens are`} revoked and one new token is issued. An agent at your identity provider changes at once and keeps its token.`
            : `A new token is issued for ${agent}.`}</Text>
        </Stack>
      ),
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
  };
  const grant = async (space: string, access: string) => {
    const done = await notify(api('/admin/console/agents/space', 'PUT', { agent, space_id: space, access }),
      access === 'none' ? 'Access removed' : 'Access given');
    if (done) { setAdding({ space: null, access: 'read' }); void load(); }
  };
  if (error) return <ErrorBlock error={error} />;
  if (!base || !preview) return <Skeleton height={240} />;
  const VIA: Record<string, string> = { admin: 'as an admin', agent: 'granted by name', everyone: 'open to everyone', group: 'through its groups' };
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
          <LifetimeField label="New token expires after" value={hours} onChange={setHours} maw={300} description="For a token issued by this gateway" />
          <Group><Button loading={busy} disabled={!changed || !base.editable || Number(hours) > MAX_HOURS} onClick={save}>Save and reissue token</Button></Group>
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
      <Section title="Spaces it can use" description={preview.admin ? 'An admin: it may read and write every space and every document.' : changed ? 'With the groups above, once saved.' : 'With its permissions and groups now.'}>
        <Stack gap="md">
          {preview.spaces.length === 0 ? <p className="side-quiet">No space grants it access yet.</p> : (
            <ul className="side-list">
              {preview.spaces.map((sp) => (
                <li key={sp.space_id}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Text size="sm">{sp.name}</Text>
                    <Text size="xs" c="dimmed">{VIA[sp.via]}</Text>
                  </div>
                  <StatusBadge tone={sp.write ? 'success' : 'neutral'}>{sp.write ? 'Read and write' : 'Read'}</StatusBadge>
                  {sp.granted && !changed && (
                    <Button size="compact-xs" variant="subtle" color="gray" className="row-action-danger" onClick={() => grant(sp.space_id, 'none')}>Remove</Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {!preview.admin && preview.other_spaces.length > 0 && !changed && (
            <Group align="flex-end" gap="xs">
              <Select label="Give it a space" placeholder="Choose a space" value={adding.space} style={{ flex: 1, minWidth: 180 }}
                data={preview.other_spaces.map((sp) => ({ value: sp.space_id, label: sp.name }))} onChange={(v) => setAdding({ ...adding, space: v })} />
              <Select aria-label="Access" value={adding.access} w={150} onChange={(v) => v && setAdding({ ...adding, access: v })}
                data={[{ value: 'read', label: 'Read' }, { value: 'write', label: 'Read and write' }]} />
              <Button variant="default" disabled={!adding.space} onClick={() => adding.space && grant(adding.space, adding.access)}>Give access</Button>
            </Group>
          )}
        </Stack>
      </Section>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </SimpleGrid>
  );
}
