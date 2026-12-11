// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Checkbox, Code, Group, NumberInput, Select, SimpleGrid, Stack, Stepper, Tabs, TagsInput, Text, TextInput } from '@mantine/core';
import { Braces, ExternalLink, Globe, KeyRound, Network } from '../icons';
import { type ReactNode, useEffect, useState } from 'react';
import { SiModelcontextprotocol } from 'react-icons/si';
import { TbApi } from 'react-icons/tb';
import { api, useApi } from '../api';
import { CodeBlock, ErrorBlock, Page, Section, notify } from '../ui';
import { A2AMark } from '../ui/A2AMark';
import { DEFAULT_LIFETIME, LIFETIMES } from '../ui/lifetimes';

type Issued = { token: string; subject: string; groups: string[]; act: string | null; expires_in: number | null; source?: 'idp' };
const BELOW = ['label', 'input', 'description', 'error'] as const;
const NAME = /^[A-Za-z0-9._@-]{1,128}$/;

const OPERATIONS: { title: string; text: string; tools: string[] }[] = [
  { title: 'Search', text: 'Ranked, cited passages across readable spaces.', tools: ['search'] },
  { title: 'Fetch', text: 'A whole document by ID, after guardrails.', tools: ['fetch_document'] },
  { title: 'Spaces', text: 'The spaces the caller may read.', tools: ['list_spaces'] },
  { title: 'Related', text: 'Documents linked from a passage.', tools: ['get_related'] },
  { title: 'Memory', text: 'Per agent and user memories.', tools: ['remember', 'recall', 'forget'] },
  { title: 'Tables', text: 'Read-only SQL or questions over CSV tables.', tools: ['query_table', 'ask_table'] },
  { title: 'Create spaces', text: 'Create spaces and connect sources, with its permission.', tools: ['create_space', 'connect_source', 'disconnect_source', 'test_source', 'list_sources', 'sync_space'] },
];

const WAYS = [
  { id: 'mcp', icon: SiModelcontextprotocol, title: 'MCP', text: 'Claude, Cursor, VS Code' }, { id: 'rest', icon: TbApi, title: 'REST', text: 'Services and scripts' },
  { id: 'gateway', icon: Network, title: 'AI Gateway', text: 'Kong, WSO2, agentgateway' }, { id: 'a2a', icon: A2AMark, title: 'A2A', text: 'Agent to agent' },
];

export default function Connect() {
  const info = useApi<{ mint: boolean; through: 'gateway' | 'idp' | null; issuer: string; audience: string }>('/admin/console/connect');
  const [issued, setIssued] = useState<Issued | null>(null);
  const origin = window.location.origin;

  return (
    <Page title="Connect" description="Issue a token, then connect an agent over MCP, REST, an AI Gateway or A2A."
      actions={
        <>
          <Button variant="default" component="a" href={`${origin}/cx/v1/docs`} target="_blank" leftSection={<ExternalLink size={14} />}>API docs</Button>
          <Button variant="default" component="a" href={`${origin}/cx/v1/openapi.json`} target="_blank" leftSection={<Braces size={14} />}>OpenAPI</Button>
          <Button variant="default" component="a" href={`${origin}/.well-known/context-provider`} target="_blank" leftSection={<Globe size={14} />}>Discovery</Button>
        </>
      }>
      <Section title="1. Token" description="An agent's name and groups decide which spaces it may read.">
        {info.error ? <ErrorBlock error={info.error} /> : !info.data ? null : info.data.mint ? (
          <TokenForm onIssued={setIssued} issued={issued} viaIdp={info.data.through === 'idp'} />
        ) : (
          <Text size="sm">
            Tokens come from your identity provider. Each needs issuer <Code>{info.data.issuer}</Code> and audience <Code>{info.data.audience}</Code>.
            To issue them here, give the gateway its application's client under <Code>identity.provider</Code> (see IDENTITY.md).
          </Text>
        )}
      </Section>

      <Section title="2. Connect" description="Every way returns the same permission-filtered, cited results.">
        <Ways origin={origin} token={issued?.token} />
      </Section>

      <Section title="What agents can do" description="Each call returns only what the token may read, and is audited.">
        <div className="table-wrap">
          <SimpleGrid cols={{ base: 1, sm: 2, lg: 3 }} spacing={0} className="ops">
            {OPERATIONS.map((op) => (
              <div key={op.title} className="op">
                <Text size="sm" fw={500}>{op.title}</Text>
                <Text size="xs" c="dimmed" mb={8}>{op.text}</Text>
                <Group gap={4}>{op.tools.map((t) => <Code key={t}>{t}</Code>)}</Group>
              </div>
            ))}
          </SimpleGrid>
        </div>
      </Section>
    </Page>
  );
}

// What each permission lets an agent do, shown on the token's permissions step
const GRANTS: { value: string; label: string; text: string; ops: string[] }[] = [
  { value: 'cx:search', label: 'Search', text: 'Find ranked, cited passages in the spaces it may read.', ops: ['search', 'augment', 'list_spaces'] },
  { value: 'cx:read', label: 'Read', text: 'Everything Search does, plus whole documents, the graph, tables and its memories.', ops: ['fetch_document', 'get_related', 'graph', 'query_table', 'recall'] },
  { value: 'cx:write', label: 'Write', text: 'Push and delete documents in spaces it may write to, and keep memories.', ops: ['ingest', 'delete_document', 'remember', 'forget'] },
  { value: 'cx:spaces', label: 'Create spaces', text: 'Create spaces, and connect, change, sync and remove their sources.', ops: ['create_space', 'connect_source', 'update_source', 'sync_space'] },
  { value: 'cx:*', label: 'All (*)', text: 'Every permission above, and admin operations when its groups make it an admin.', ops: ['*'] },
];
const PRESETS: { label: string; scopes: string[] }[] = [
  { label: 'Read only', scopes: ['cx:search', 'cx:read'] }, { label: 'Read and write', scopes: ['cx:search', 'cx:read', 'cx:write'] },
  { label: 'Builder', scopes: ['cx:search', 'cx:read', 'cx:write', 'cx:spaces'] }, { label: 'Everything', scopes: ['cx:*'] },
];
type Preview = { spaces: { space_id: string; name: string; write: boolean }[]; admin: boolean };

// Issuing a token in steps: who the agent is, then what it may do, then the token itself, shown once
function TokenForm({ onIssued, issued, viaIdp }: { onIssued: (t: Issued) => void; issued: Issued | null; viaIdp: boolean }) {
  const [step, setStep] = useState(0);
  const [subject, setSubject] = useState('');
  const [groups, setGroups] = useState<string[]>([]);
  const [scopes, setScopes] = useState<string[]>(['cx:search', 'cx:read']);
  const [act, setAct] = useState('');
  const [hours, setHours] = useState(DEFAULT_LIFETIME);
  const [tokens, setTokens] = useState<number | ''>('');
  const [rate, setRate] = useState<number | ''>('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  const problems = {
    subject: !NAME.test(subject) ? 'Letters, numbers, . _ - or @, up to 128' : '',
    groups: groups.some((g) => !NAME.test(g)) ? 'Plain names, such as engineering' : '',
    act: act && !NAME.test(act) ? 'A plain user name, such as alice' : '',
  };
  const ready = !problems.subject && !problems.groups && !problems.act;
  useEffect(() => {  // the spaces the agent will use, with the groups chosen on the first step
    if (step !== 1) return;
    api<Preview>('/admin/console/agents/access', 'POST', { agent: subject, groups }).then(setPreview, () => setPreview(null));
  }, [step, subject, groups]);
  const next = () => { setTried(true); if (ready) setStep(1); };
  const issue = async () => {
    setBusy(true);
    const made = await notify(api<Issued>('/admin/console/tokens', 'POST',
      { subject, groups, act: viaIdp ? null : act || null, ttl_hours: Number(hours), scopes }), `Issued a token for ${subject}`);
    if (made && (tokens !== '' || rate !== '')) {
      await api('/admin/console/agents/limit', 'PUT', { agent: subject, tokens_per_day: tokens === '' ? null : tokens, rate_per_minute: rate === '' ? null : rate }).catch(() => undefined);
    }
    setBusy(false);
    if (made) { onIssued(made); setStep(2); }
  };
  const restart = () => { setStep(0); setSubject(''); setGroups([]); setAct(''); setTokens(''); setRate(''); setTried(false); };

  return (
    <Stack gap="lg">
      <Stepper active={step} size="sm" allowNextStepsSelect={false} onStepClick={(n) => n < step && setStep(n)}>
        <Stepper.Step label="Agent" description="Who it is">
          <form onSubmit={(e) => { e.preventDefault(); next(); }}>
            <Stack gap="md" mt="md">
              <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="lg" verticalSpacing="lg" style={{ alignItems: 'start' }}>
                <TextInput label="Agent name" required inputWrapperOrder={[...BELOW]} placeholder="support-bot" value={subject}
                  description="Grant it on a space as agent:<name>" error={tried && problems.subject}
                  onChange={(e) => setSubject(e.currentTarget.value.trim())} />
                <TagsInput label="Groups" inputWrapperOrder={[...BELOW]} placeholder="Type and press Enter" value={groups} data={['engineering', 'support', 'finance']}
                  description="Spaces that grant group:<name> become readable" error={tried && problems.groups}
                  onChange={(v) => setGroups(v.map((g) => g.trim()).filter(Boolean))} />
                {!viaIdp && (
                  <TextInput label="Acts for user" inputWrapperOrder={[...BELOW]} placeholder="alice" value={act}
                    description="It then sees only what both may read" error={tried && problems.act}
                    onChange={(e) => setAct(e.currentTarget.value.trim())} />
                )}
                {!viaIdp && (
                  <Select label="Expires after" inputWrapperOrder={[...BELOW]} value={hours} onChange={(v) => v && setHours(v)} data={LIFETIMES} allowDeselect={false}
                    description="Issue a new one when it expires" />
                )}
              </SimpleGrid>
              {viaIdp && (
                <Text size="xs" c="dimmed">
                  Issued by your identity provider: the agent is created as an agent identity there, and the provider sets how long its token lasts.
                </Text>
              )}
              <Group><Button type="submit">Next: permissions</Button></Group>
            </Stack>
          </form>
        </Stepper.Step>
        <Stepper.Step label="Permissions" description="What it may do">
          <Stack gap="lg" mt="md">
            <Group gap="xs">
              <Text size="sm" c="dimmed" mr={4}>Start from</Text>
              {PRESETS.map((pr) => (
                <Button key={pr.label} size="xs" variant={JSON.stringify(pr.scopes) === JSON.stringify(scopes) ? 'filled' : 'default'}
                  onClick={() => setScopes(pr.scopes)}>{pr.label}</Button>
              ))}
            </Group>
            <Checkbox.Group value={scopes} onChange={(v) => setScopes(v.includes('cx:*') ? ['cx:*'] : v)} aria-label="Permissions">
              <div className="grant-grid">
                {GRANTS.map((g) => {
                  const off = g.value !== 'cx:*' && scopes.includes('cx:*');
                  return (
                    <Checkbox.Card key={g.value} value={g.value} className="grant-card" disabled={off}>
                      <div className="grant-head">
                        <Checkbox.Indicator disabled={off} />
                        <Text fw={600} size="sm">{g.label}</Text>
                      </div>
                      <Text size="xs" c="dimmed">{g.text}</Text>
                      <div className="grant-chips">{g.ops.map((o) => <Code key={o}>{o}</Code>)}</div>
                    </Checkbox.Card>
                  );
                })}
              </div>
            </Checkbox.Group>
            {scopes.length === 0 && <Text size="xs" c="dimmed">None chosen: it may search, read and write, as tokens without permissions always have.</Text>}
            <SimpleGrid cols={{ base: 1, md: 2 }} spacing="xl" style={{ alignItems: 'start' }}>
              <div>
                <Text size="sm" fw={500} mb={6}>Spaces it will use</Text>
                {!preview ? <Text size="xs" c="dimmed">Working out its spaces...</Text>
                  : preview.admin ? <Text size="sm">Every space: its groups make it an admin.</Text>
                  : preview.spaces.length === 0 ? <Text size="sm" c="dimmed">None yet. Add a group a space grants, or grant agent:{subject} on a space.</Text>
                  : (
                    <ul className="side-list">
                      {preview.spaces.map((sp) => (
                        <li key={sp.space_id}><span className="side-path">{sp.name}</span>
                          <Text size="xs" c="dimmed">{sp.write && (scopes.includes('cx:write') || scopes.includes('cx:*') || !scopes.length) ? 'Read and write' : 'Read'}</Text></li>
                      ))}
                    </ul>
                  )}
              </div>
              <div>
                <Text size="sm" fw={500} mb={6}>Limits</Text>
                <Stack gap="sm">
                  <NumberInput label="Tokens per day" placeholder="The gateway's default" min={1} thousandSeparator value={tokens} onChange={(v) => setTokens(v === '' ? '' : Number(v))} />
                  <NumberInput label="Requests per minute" placeholder="The gateway's default" min={1} value={rate} onChange={(v) => setRate(v === '' ? '' : Number(v))} />
                </Stack>
              </div>
            </SimpleGrid>
            <Group>
              <Button variant="default" onClick={() => setStep(0)}>Back</Button>
              <Button loading={busy} leftSection={<KeyRound size={14} />} onClick={issue}>Issue token</Button>
            </Group>
          </Stack>
        </Stepper.Step>
        <Stepper.Completed>
          {issued && (
            <Stack gap="sm" mt="md">
              <Alert color="blue" variant="light" title={`Token for ${issued.subject}`}>
                Copy it now. It is not stored and won't be shown again. The examples below already use it.
              </Alert>
              {issued.groups.length === 0 && (
                <Text size="xs" c="dimmed">No groups, so it reads only spaces that grant <Code>agent:{issued.subject}</Code>.</Text>
              )}
              <CodeBlock code={`export GATEWAY_TOKEN="${issued.token}"`} />
              <Group><Button variant="default" onClick={restart}>Issue another</Button></Group>
            </Stack>
          )}
        </Stepper.Completed>
      </Stepper>
    </Stack>
  );
}

const SPACE_REST = (base: string) => `curl -s ${base}/cx/v1/spaces -H "Authorization: Bearer $GATEWAY_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"space_id": "docs", "name": "Docs", "read": ["group:engineering"]}'

curl -s ${base}/cx/v1/spaces/docs/sources -H "Authorization: Bearer $GATEWAY_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"source": {"type": "github", "repo": "acme/docs", "token": "env:GITHUB_TOKEN"}}'`;

function Ways({ origin, token }: { origin: string; token?: string }) {
  const literal = token ?? '<your token>';
  const mcpConfig = JSON.stringify({
    mcpServers: { 'context-gateway': { type: 'http', url: `${origin}/mcp`, headers: { Authorization: `Bearer ${literal}` } } },
  }, null, 2);
  const pane = (value: string, children: ReactNode) => <Tabs.Panel value={value} pt="md"><Stack gap="sm">{children}</Stack></Tabs.Panel>;
  const say = (text: ReactNode) => <Text size="sm" c="dimmed">{text}</Text>;

  return (
    <Tabs defaultValue="mcp" variant="unstyled">
      <Tabs.List className="ways">
        {WAYS.map((w) => (
          <Tabs.Tab key={w.id} value={w.id} className="way" leftSection={<span className="way-icon"><w.icon size={22} /></span>}>
            <b>{w.title}</b><small>{w.text}</small>
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {pane('mcp', <>
        {say(<>For Claude, Cursor, VS Code and other MCP clients. Add this server to the client's configuration.</>)}
        <CodeBlock code={mcpConfig} />
        {say('Or from the command line, for example in Claude Code:')}
        <CodeBlock code={`claude mcp add --transport http context-gateway ${origin}/mcp \\\n  --header "Authorization: Bearer ${token ? '$GATEWAY_TOKEN' : '<your token>'}"`} />
      </>)}
      {pane('rest', <>
        {say('For services and scripts. Errors are RFC 9457 problem details with a request ID you can find in the audit log.')}
        <CodeBlock code={`curl -s ${origin}/cx/v1/search \\
  -H "Authorization: Bearer $GATEWAY_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"query": "how do I roll back a deployment?", "top_k": 5}'`} />
        {say('Remember something, and recall it later:')}
        <CodeBlock code={`curl -s ${origin}/cx/v1/memories -H "Authorization: Bearer $GATEWAY_TOKEN" \\
  -H "Content-Type: application/json" -d '{"messages": "I deploy with canary releases"}'

curl -s "${origin}/cx/v1/memories?query=deploy" -H "Authorization: Bearer $GATEWAY_TOKEN"`} />
        {say(<>With the Create spaces permission, create a space and connect a source to it. Secrets are only <Code>env:</Code> references.</>)}
        <CodeBlock code={SPACE_REST(origin)} />
      </>)}
      {pane('gateway', <>
        {say(<>Behind WSO2 AI Gateway, Kong or agentgateway, point a request callout at <Code>augment</Code>. It returns the chat request with cited context added.</>)}
        <CodeBlock code={`curl -s ${origin}/cx/v1/augment \\
  -H "Authorization: Bearer $GATEWAY_TOKEN" -H "Content-Type: application/json" \\
  -d '{"model": "gpt-4o-mini", "messages": [{"role": "user", "content": "How do we roll back?"}]}'`} />
        {say('Or, with an upstream LLM set, use Context Gateway as an OpenAI base URL:')}
        <CodeBlock code={`OPENAI_BASE_URL=${origin}/v1\nOPENAI_API_KEY=$GATEWAY_TOKEN`} />
        {say(<>Route <Code>/cx/v1/spaces</Code> through the AI Gateway too, forwarding the caller's token, and agents with the Create spaces permission create spaces and connect sources behind it:</>)}
        <CodeBlock code={SPACE_REST('https://<your AI Gateway>')} />
      </>)}
      {pane('a2a', <>
        {say(<>For agents that delegate over Agent2Agent. Context Gateway publishes an agent card and answers <Code>message/send</Code>.</>)}
        <CodeBlock code={`curl -s ${origin}/.well-known/agent-card.json

curl -s ${origin}/a2a -H "Authorization: Bearer $GATEWAY_TOKEN" -H "Content-Type: application/json" -d '{
  "jsonrpc": "2.0", "id": 1, "method": "message/send",
  "params": {"message": {"role": "user", "messageId": "1", "parts": [{"kind": "text", "text": "How do we roll back?"}]}}
}'`} />
        {say(<>With the Create spaces permission, send a data part with an <Code>action</Code>: <Code>create_space</Code>, <Code>connect_source</Code>, <Code>disconnect_source</Code>, <Code>test_source</Code>, <Code>list_sources</Code> or <Code>sync_space</Code>.</>)}
        <CodeBlock code={`curl -s ${origin}/a2a -H "Authorization: Bearer $GATEWAY_TOKEN" -H "Content-Type: application/json" -d '{
  "jsonrpc": "2.0", "id": 2, "method": "message/send",
  "params": {"message": {"role": "user", "messageId": "2", "parts": [{"kind": "data", "data": {
    "action": "connect_source", "space_id": "docs",
    "source": {"type": "github", "repo": "acme/docs", "token": "env:GITHUB_TOKEN"}}}]}}
}'`} />
      </>)}
    </Tabs>
  );
}
