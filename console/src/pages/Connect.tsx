// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, Checkbox, Code, Group, NumberInput, SimpleGrid, Stack, Switch, Tabs, Text, TextInput } from '@mantine/core';
import { Braces, ExternalLink, Globe, Network } from '../icons';
import { type ReactNode, useState } from 'react';
import { SiModelcontextprotocol } from 'react-icons/si';
import { TbApi } from 'react-icons/tb';
import { api, session, useApi } from '../api';
import { CodeBlock, CopyButton, ErrorBlock, Page, Section, notify, useGo } from '../ui';
import { Hero } from '../ui/Hero';
import { A2AMark } from '../ui/A2AMark';
import { GroupsInput, useGroupChoices } from './groupPicker';
import { LifetimeField } from '../ui/LifetimeField';
import { DEFAULT_LIFETIME, MAX_HOURS } from '../ui/lifetimes';
import { Loading } from '../ui/Loading';

type Issued = { token: string; subject: string; groups: string[]; act: string | null; expires_in: number | null };
const BELOW = ['label', 'input', 'description', 'error'] as const;
const NAME = /^[A-Za-z0-9._@-]{1,128}$/;

// How long a token lasts, in the words a person would use
function lifetime(seconds: number | null): string {
  if (!seconds || seconds > 5 * 365 * 86400) return 'does not expire';
  const hours = Math.round(seconds / 3600);
  if (hours < 48) return `expires in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.round(hours / 24);
  return days < 60 ? `expires in ${days} days` : `expires in ${Math.round(days / 30)} months`;
}

const WAYS = [
  { id: 'mcp', icon: SiModelcontextprotocol, title: 'MCP', text: 'Claude, Cursor, VS Code' }, { id: 'rest', icon: TbApi, title: 'REST', text: 'Services and scripts' },
  { id: 'gateway', icon: Network, title: 'AI Gateway', text: 'Kong, WSO2, agentgateway' }, { id: 'a2a', icon: A2AMark, title: 'A2A', text: 'Agent to agent' },
];

export default function Connect() {
  const info = useApi<{ mint: boolean; issuer: string; audience: string }>('/admin/console/connect');
  const [issued, setIssued] = useState<Issued | null>(null);
  const [way, setWay] = useState('mcp');
  const go = useGo();
  const agents = useApi<{ agents: unknown[] }>('/admin/console/agents');
  const count = agents.data?.agents.length ?? 0;
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });
  const origin = window.location.origin;

  return (
    <Page title="Connect" description="Give an agent a key to connect."
      actions={
        <>
          <Button variant="default" component="a" href={`${origin}/cx/v1/docs`} target="_blank" rel="noreferrer" leftSection={<ExternalLink size={14} />}>API docs</Button>
          <Button variant="default" component="a" href={`${origin}/cx/v1/openapi.json`} target="_blank" rel="noreferrer" leftSection={<Braces size={14} />}>OpenAPI</Button>
          <Button variant="default" component="a" href={`${origin}/.well-known/context-provider`} target="_blank" rel="noreferrer" leftSection={<Globe size={14} />}>Discovery</Button>
        </>
      }>
      <Hero title="Connect an agent" text="Give an agent a token and one address."
        action={{ label: 'Connect an agent', onClick: () => jump('issue-token') }}
        link={count > 0 ? { label: `${count} ${count === 1 ? 'agent' : 'agents'}`, onClick: () => go('agents') } : undefined}
        sideLabel="Start with a client"
        tiles={WAYS.slice(0, 3).map((w) => ({ id: w.id, label: w.title, icon: <w.icon size={24} />,
          onClick: () => { setWay(w.id); jump('connect-ways'); } }))} />
      <div id="issue-token">
      <Section title="Issue a token" description="Name the agent and choose its access.">
        {info.error ? <ErrorBlock error={info.error} onRetry={info.reload} /> : !info.data ? <Loading compact /> : info.data.mint ? (
          <TokenForm onIssued={setIssued} issued={issued} />
        ) : session.saas() ? (
          <Text size="sm">Tokens cannot be issued here yet. Contact support to turn this on.</Text>
        ) : (
          <Text size="sm">
            This gateway has no key set of its own to sign tokens with, so it cannot issue them here. Point <Code>identity.jwks</Code> at a
            key set made by this gateway, or run <Code>cx token</Code> on the host.
          </Text>
        )}
      </Section>

      </div>
      <div id="connect-ways">
      <Section title="Connect an agent" description={issued ? 'Each example already holds your key.' : 'Get a key above to fill these in.'}>
        <Ways origin={origin} token={issued?.token} way={way} onWay={setWay} />
      </Section>
      </div>
    </Page>
  );
}

// What each permission lets an agent do, shown on the token's permissions step
const GRANTS: { value: string; label: string; text: string }[] = [
  { value: 'cx:search', label: 'Search', text: 'Find ranked, cited passages in the spaces it may read.' },
  { value: 'cx:read', label: 'Read', text: 'Everything Search does, plus whole documents, the graph, tables and its memories.' },
  { value: 'cx:write', label: 'Write', text: 'Push and delete documents in spaces it may write to, and keep memories.' },
  { value: 'cx:spaces', label: 'Create spaces', text: 'Create spaces, and connect, change, sync and remove their sources.' },
  { value: 'cx:*', label: 'All (*)', text: 'Every permission above. It never makes the agent an admin: that is a role, set when the token is made.' },
];
const PRESETS: { label: string; scopes: string[] }[] = [
  { label: 'Read only', scopes: ['cx:search', 'cx:read'] }, { label: 'Read and write', scopes: ['cx:search', 'cx:read', 'cx:write'] },
  { label: 'Builder', scopes: ['cx:search', 'cx:read', 'cx:write', 'cx:spaces'] }, { label: 'Everything', scopes: ['cx:*'] },
];

// Issuing a token on one page: who the agent is, what it may do, then the token itself, shown once
function TokenForm({ onIssued, issued }: { onIssued: (t: Issued) => void; issued: Issued | null }) {
  const choices = useGroupChoices();
  const [done, setDone] = useState(false);
  const [subject, setSubject] = useState('');
  const [groups, setGroups] = useState<string[]>([]);
  const [scopes, setScopes] = useState<string[]>(['cx:search', 'cx:read']);
  const [act, setAct] = useState('');
  const [hours, setHours] = useState(DEFAULT_LIFETIME);
  const [tokens, setTokens] = useState<number | ''>('');
  const [rate, setRate] = useState<number | ''>('');
  const [tokenRate, setTokenRate] = useState<number | ''>('');
  const [discover, setDiscover] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const admin = session.can('tokens:manage');  // acting for a person is an admin's; the gateway refuses it to anyone else

  const problems = {
    subject: !NAME.test(subject) ? 'Letters, numbers, . _ - or @, up to 128' : '',
    groups: groups.some((g) => !NAME.test(g)) ? 'Plain names, such as engineering' : '',
    act: act && !NAME.test(act) ? 'A plain user name, such as alice' : '',
  };
  const ready = !problems.subject && !problems.groups && !problems.act;
  const issue = async () => {
    setTried(true);
    if (!ready) return;
    setBusy(true);
    const made = await notify(api<Issued>('/admin/console/tokens', 'POST',
      { subject, groups, act: act || null, ttl_hours: Number(hours), scopes, rate_per_minute: tokenRate === '' ? null : tokenRate }), `Issued a token for ${subject}`);
    if (made && (tokens !== '' || rate !== '')) {
      await api('/admin/console/agents/limit', 'PUT', { agent: subject, tokens_per_day: tokens === '' ? null : tokens, rate_per_minute: rate === '' ? null : rate }).catch(() => undefined);
    }
    if (made && discover) {
      await api('/admin/console/agents/discovery', 'PUT', { agent: subject, mode: 'auto' }).catch(() => undefined);
    }
    setBusy(false);
    if (made) { onIssued(made); setDone(true); }
  };
  const restart = () => { setDone(false); setSubject(''); setGroups([]); setAct(''); setTokens(''); setRate(''); setTokenRate(''); setDiscover(false); setTried(false); };

  if (done && issued) {
    return (
      <Stack gap="sm">
        <Alert color="blue" variant="light" title={`Token for ${issued.subject}`}>
          Copy it now. It shows only once.
        </Alert>
        <TextInput label="Token" readOnly value={issued.token} className="mono" aria-label="Token"
          description={[lifetime(issued.expires_in), issued.act ? `acts for ${issued.act}` : null, issued.groups.length ? `groups ${issued.groups.join(' ')}` : null]
            .filter(Boolean).join(', ')}
          rightSection={<CopyButton value={issued.token} />} />
        {issued.groups.length === 0 && (
          <Text size="xs" c="dimmed">No groups, so it reads only spaces that grant <Code>agent:{issued.subject}</Code>.</Text>
        )}
        <Group><Button variant="default" onClick={restart}>Issue another</Button></Group>
      </Stack>
    );
  }

  return (
    <form className="token-form" onSubmit={(e) => { e.preventDefault(); void issue(); }}>
      <section className="form-block">
        <h3 className="form-block-title">Token</h3>
        <Stack gap="md">
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="lg" verticalSpacing="md" style={{ alignItems: 'start' }}>
            <TextInput label="Agent name" required inputWrapperOrder={[...BELOW]} placeholder="support-bot" value={subject}
              description="Its name, as spaces list it." error={tried && problems.subject}
              onChange={(e) => setSubject(e.currentTarget.value.trim())} />
            <GroupsInput label="Groups" inputWrapperOrder={[...BELOW]} placeholder="Type a group and press Enter" value={groups} data={choices}
              description={admin ? 'Spaces shared with these groups.' : 'Only groups you belong to.'}
              error={tried && problems.groups} onChange={setGroups} />
            {admin && (
              <TextInput label="Acts for user" inputWrapperOrder={[...BELOW]} placeholder="alice" value={act}
                description="Optional. Limits it to this person's spaces." error={tried && problems.act}
                onChange={(e) => setAct(e.currentTarget.value.trim())} />
            )}
            <LifetimeField label="Expires after" value={hours} onChange={setHours} description="The key stops working after this." />
            <NumberInput label="This token's requests per minute" inputWrapperOrder={[...BELOW]} placeholder="The gateway's token limit"
              min={1} value={tokenRate} description="Throttles this token alone, not the agent"
              onChange={(v) => setTokenRate(v === '' ? '' : Number(v))} />
          </SimpleGrid>
        </Stack>
      </section>
      <section className="form-block">
        <h3 className="form-block-title">Permissions</h3>
          <Stack gap="lg">
        <Group gap="xs">
          <Text size="sm" c="dimmed" mr={4}>Start from</Text>
          {PRESETS.map((pr) => (
            <Button key={pr.label} size="xs" variant={JSON.stringify(pr.scopes) === JSON.stringify(scopes) ? 'filled' : 'default'}
              onClick={() => setScopes(pr.scopes)}>{pr.label}</Button>
          ))}
        </Group>
        <Checkbox.Group value={scopes} onChange={(v) => setScopes(v.includes('cx:*') ? ['cx:*'] : v)} aria-label="Permissions">
          <div className="perm-list">
            {GRANTS.map((g) => {
              const off = g.value !== 'cx:*' && scopes.includes('cx:*');
              return (
                <div key={g.value} className="perm-row" data-disabled={off || undefined}>
                  <Checkbox value={g.value} disabled={off} label={g.label} description={g.text} />
                </div>
              );
            })}
          </div>
        </Checkbox.Group>
        {scopes.length === 0 && <Text size="xs" c="dimmed">Leave empty to search, read and write.</Text>}
        {session.can('agents:manage') && <div className="limits">
          <Text size="sm" fw={500}>Limits</Text>
          <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="lg" verticalSpacing="md" style={{ alignItems: 'start' }}>
            <NumberInput label="Tokens per day" inputWrapperOrder={[...BELOW]} placeholder="The gateway's default" min={1} thousandSeparator value={tokens}
              description="Most it may use in a day" onChange={(v) => setTokens(v === '' ? '' : Number(v))} />
            <NumberInput label="Requests per minute" inputWrapperOrder={[...BELOW]} placeholder="The gateway's default" min={1} value={rate}
              description="Most it may call in a minute" onChange={(v) => setRate(v === '' ? '' : Number(v))} />
          </SimpleGrid>
        </div>}
        {session.can('agents:manage') && (
          <Switch label="Auto discovery" checked={discover} onChange={(e) => setDiscover(e.currentTarget.checked)}
            description="The gateway picks the best space." />
        )}
          </Stack>
      </section>
      <div className="step-foot">
        <span />
        <Button type="submit" loading={busy} disabled={Number(hours) > MAX_HOURS}>Issue token</Button>
      </div>
    </form>
  );
}

const SPACE_REST = (base: string, token: string) => `curl -s ${base}/cx/v1/spaces -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{"space_id": "docs", "name": "Docs", "read": ["group:engineering"]}'

curl -s ${base}/cx/v1/spaces/docs/sources -H "Authorization: Bearer ${token}" \\
  -H "Content-Type: application/json" \\
  -d '{"source": {"type": "github", "repo": "acme/docs"${secret()}}}'`;
// operator-only: a token reference is something only the gateway's operator can set up
const secret = () => (session.saas() ? '' : ', "token": "env:GITHUB_TOKEN"');

const SKILL_TOOLS = ['list_skills        names the agent may load', 'search_skills      find a skill for a task',
  'get_skill          read its instructions', 'read_skill_file    read one of its files'].join('\n');

function Ways({ origin, token, way, onWay }: { origin: string; token?: string; way: string; onWay: (way: string) => void }) {
  const literal = token ?? '<your token>';
  const mcpConfig = JSON.stringify({
    mcpServers: { 'context-gateway': { type: 'http', url: `${origin}/mcp`, headers: { Authorization: `Bearer ${literal}` } } },
  }, null, 2);
  const pane = (value: string, children: ReactNode) => <Tabs.Panel value={value} pt="md"><Stack gap="sm">{children}</Stack></Tabs.Panel>;
  const say = (text: ReactNode) => <Text size="sm" c="dimmed">{text}</Text>;

  return (
    <Tabs value={way} onChange={(v) => v && onWay(v)} variant="unstyled">
      <Tabs.List className="ways">
        {WAYS.map((w) => (
          <Tabs.Tab key={w.id} value={w.id} className="way" leftSection={<span className="way-icon"><w.icon size={22} aria-hidden="true" /></span>}>
            <b>{w.title}</b><small>{w.text}</small>
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {pane('mcp', <>
        {say(<>For Claude, Cursor, VS Code and other MCP clients. Add this server to the client's configuration.</>)}
        <CodeBlock code={mcpConfig} />
        {say('Or from the command line, for example in Claude Code:')}
        <CodeBlock code={`claude mcp add --transport http context-gateway ${origin}/mcp \\\n  --header "Authorization: Bearer ${literal}"`} />
        {say('Skills load over the same connection. Agents call these tools:')}
        <CodeBlock code={SKILL_TOOLS} />
        {say('To copy skills into a local folder, download one zip:')}
        <CodeBlock code={`curl -s "${origin}/cx/v1/skills/bundle?names=pdf-forms" \\\n  -H "Authorization: Bearer ${literal}" -o skills.zip`} />
      </>)}
      {pane('rest', <>
        {say('For services and scripts. Errors are RFC 9457 problem details with a request ID you can find in the audit log.')}
        <CodeBlock code={`curl -s ${origin}/cx/v1/search \\
  -H "Authorization: Bearer ${literal}" \\
  -H "Content-Type: application/json" \\
  -d '{"query": "how do I roll back a deployment?", "top_k": 5}'`} />
        {say('Remember something, and recall it later:')}
        <CodeBlock code={`curl -s ${origin}/cx/v1/memories -H "Authorization: Bearer ${literal}" \\
  -H "Content-Type: application/json" -d '{"messages": "I deploy with canary releases"}'

curl -s "${origin}/cx/v1/memories?query=deploy" -H "Authorization: Bearer ${literal}"`} />
        {say(session.saas() ? 'Create a space and connect a source:' : <>With the Create spaces permission, create a space and connect a source to it. Secrets are only <Code>env:</Code> references.</>)}
        <CodeBlock code={SPACE_REST(origin, literal)} />
      </>)}
      {pane('gateway', <>
        {say(<>Behind WSO2 AI Gateway, Kong or agentgateway, point a request callout at <Code>augment</Code>. It returns the chat request with cited context added.</>)}
        <CodeBlock code={`curl -s ${origin}/cx/v1/augment \\
  -H "Authorization: Bearer ${literal}" -H "Content-Type: application/json" \\
  -d '{"model": "gpt-4o-mini", "messages": [{"role": "user", "content": "How do we roll back?"}]}'`} />
        {say('Or, with an upstream LLM set, use Context Gateway as an OpenAI base URL:')}
        <CodeBlock code={`OPENAI_BASE_URL=${origin}/v1\nOPENAI_API_KEY=${literal}`} />
        {say(<>Route <Code>/cx/v1/spaces</Code> through the AI Gateway too, forwarding the caller's token, and agents with the Create spaces permission create spaces and connect sources behind it:</>)}
        <CodeBlock code={SPACE_REST('https://<your AI Gateway>', literal)} />
      </>)}
      {pane('a2a', <>
        {say(<>For agents that delegate over Agent2Agent. Context Gateway publishes an agent card and answers <Code>message/send</Code>.</>)}
        <CodeBlock code={`curl -s ${origin}/.well-known/agent-card.json

curl -s ${origin}/a2a -H "Authorization: Bearer ${literal}" -H "Content-Type: application/json" -d '{
  "jsonrpc": "2.0", "id": 1, "method": "message/send",
  "params": {"message": {"role": "user", "messageId": "1", "parts": [{"kind": "text", "text": "How do we roll back?"}]}}
}'`} />
        {say(<>With the Create spaces permission, send a data part with an <Code>action</Code>: <Code>create_space</Code>, <Code>connect_source</Code>, <Code>disconnect_source</Code>, <Code>test_source</Code>, <Code>list_sources</Code> or <Code>sync_space</Code>.</>)}
        <CodeBlock code={`curl -s ${origin}/a2a -H "Authorization: Bearer ${literal}" -H "Content-Type: application/json" -d '{
  "jsonrpc": "2.0", "id": 2, "method": "message/send",
  "params": {"message": {"role": "user", "messageId": "2", "parts": [{"kind": "data", "data": {
    "action": "connect_source", "space_id": "docs",
    "source": {"type": "github", "repo": "acme/docs"${secret()}}}}]}}
}'`} />
      </>)}
    </Tabs>
  );
}
