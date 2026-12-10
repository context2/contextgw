// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Code, Group, MultiSelect, Select, SimpleGrid, Stack, Tabs, TagsInput, Text, TextInput } from '@mantine/core';
import { Braces, ExternalLink, Globe, KeyRound, Network } from '../icons';
import { type ReactNode, useState } from 'react';
import { SiModelcontextprotocol } from 'react-icons/si';
import { TbApi } from 'react-icons/tb';
import { api, useApi } from '../api';
import { CodeBlock, ErrorBlock, Page, Section, notify } from '../ui';
import { A2AMark } from '../ui/A2AMark';
import { LIFETIMES } from './Tokens';

type Issued = {
  token: string; subject: string; groups: string[]; act: string | null; expires_in: number | null;
  source?: 'idp'; client_id?: string; client_secret?: string; token_url?: string;
};
const NAME = /^[A-Za-z0-9._@-]{1,128}$/;

const OPERATIONS: { title: string; text: string; tools: string[] }[] = [
  { title: 'Search', text: 'Ranked, cited passages across readable spaces.', tools: ['search'] },
  { title: 'Fetch', text: 'A whole document by ID, after guardrails.', tools: ['fetch_document'] },
  { title: 'Spaces', text: 'The spaces the caller may read.', tools: ['list_spaces'] },
  { title: 'Related', text: 'Documents linked from a passage.', tools: ['get_related'] },
  { title: 'Memory', text: 'Per agent and user memories.', tools: ['remember', 'recall', 'forget'] },
  { title: 'Tables', text: 'Read-only SQL or questions over CSV tables.', tools: ['query_table', 'ask_table'] },
];

const WAYS = [
  { id: 'mcp', icon: SiModelcontextprotocol, title: 'MCP', text: 'Claude, Cursor, VS Code' }, { id: 'rest', icon: TbApi, title: 'REST', text: 'Services and scripts' },
  { id: 'gateway', icon: Network, title: 'AI gateway', text: 'Kong, WSO2, agentgateway' }, { id: 'a2a', icon: A2AMark, title: 'A2A', text: 'Agent to agent' },
];

export default function Connect() {
  const info = useApi<{ mint: boolean; through: 'gateway' | 'idp' | null; issuer: string; audience: string }>('/admin/console/connect');
  const [issued, setIssued] = useState<Issued | null>(null);
  const origin = window.location.origin;

  return (
    <Page title="Connect" description="Issue a token, then connect an agent over MCP, REST, an AI gateway or A2A."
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
            To issue them here, give the gateway an admin client under <Code>identity.provider</Code> (see IDENTITY.md).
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

function TokenForm({ onIssued, issued, viaIdp }: { onIssued: (t: Issued) => void; issued: Issued | null; viaIdp: boolean }) {
  const [subject, setSubject] = useState('');
  const [groups, setGroups] = useState<string[]>([]);
  const [scopes, setScopes] = useState<string[]>([]);
  const [act, setAct] = useState('');
  const [hours, setHours] = useState('24');
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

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
      { subject, groups, act: viaIdp ? null : act || null, ttl_hours: Number(hours), scopes }), `Issued a token for ${subject}`);
    setBusy(false);
    if (made) onIssued(made);
  };

  return (
    <Stack gap="lg">
      <form onSubmit={(e) => { e.preventDefault(); void issue(); }}>
        <Stack gap="md">
          <SimpleGrid cols={{ base: 1, sm: 2 }}>
            <TextInput label="Agent name" required placeholder="support-bot" value={subject}
              description="Grant it on a space as agent:<name>" error={tried && problems.subject}
              onChange={(e) => setSubject(e.currentTarget.value.trim())} />
            <MultiSelect label="Limit to" description="Leave empty for no limit" value={scopes} onChange={setScopes}
              data={[{ value: 'cx:search', label: 'Search only' }, { value: 'cx:read', label: 'Read' }, { value: 'cx:write', label: 'Write' }]} />
            <TagsInput label="Groups" placeholder="Type and press Enter" value={groups} data={['engineering', 'support', 'finance']}
              description="Spaces that grant group:<name> become readable" error={tried && problems.groups}
              onChange={(v) => setGroups(v.map((g) => g.trim()).filter(Boolean))} />
            {!viaIdp && (
              <TextInput label="Acts for user" placeholder="alice" value={act}
                description="It then sees only what both may read" error={tried && problems.act}
                onChange={(e) => setAct(e.currentTarget.value.trim())} />
            )}
            {!viaIdp && (
              <Select label="Expires after" value={hours} onChange={(v) => v && setHours(v)} data={LIFETIMES}
                description="Issue a new one when it expires" />
            )}
          </SimpleGrid>
          {viaIdp && (
            <Text size="xs" c="dimmed">
              Issued by your identity provider: the agent gets its own client there, and the provider sets how long tokens last.
            </Text>
          )}
          <Group><Button type="submit" loading={busy} leftSection={<KeyRound size={14} />}>Issue token</Button></Group>
        </Stack>
      </form>
      {issued && (
        <Stack gap="sm">
          <Alert color="blue" variant="light" title={`Token for ${issued.subject}`}>
            Copy it now. It is not stored and won't be shown again. The examples below already use it.
          </Alert>
          {issued.groups.length === 0 && (
            <Text size="xs" c="dimmed">No groups, so it reads only spaces that grant <Code>agent:{issued.subject}</Code>.</Text>
          )}
          <CodeBlock code={`export GATEWAY_TOKEN="${issued.token}"`} />
          {issued.source === 'idp' && (
            <>
              <Text size="sm" mt="xs">
                Its client at your identity provider. Give these to the agent so it gets new tokens itself; the secret is not stored either.
              </Text>
              <CodeBlock code={`curl -s ${issued.token_url} \\\n  -u "${issued.client_id}:${issued.client_secret}" \\\n  -d grant_type=client_credentials`} />
            </>
          )}
        </Stack>
      )}
    </Stack>
  );
}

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
      </>)}
      {pane('gateway', <>
        {say(<>Behind WSO2 AI Gateway, Kong or agentgateway, point a request callout at <Code>augment</Code>. It returns the chat request with cited context added.</>)}
        <CodeBlock code={`curl -s ${origin}/cx/v1/augment \\
  -H "Authorization: Bearer $GATEWAY_TOKEN" -H "Content-Type: application/json" \\
  -d '{"model": "gpt-4o-mini", "messages": [{"role": "user", "content": "How do we roll back?"}]}'`} />
        {say('Or, with an upstream LLM set, use Context Gateway as an OpenAI base URL:')}
        <CodeBlock code={`OPENAI_BASE_URL=${origin}/v1\nOPENAI_API_KEY=$GATEWAY_TOKEN`} />
      </>)}
      {pane('a2a', <>
        {say(<>For agents that delegate over Agent2Agent. Context Gateway publishes an agent card and answers <Code>message/send</Code>.</>)}
        <CodeBlock code={`curl -s ${origin}/.well-known/agent-card.json

curl -s ${origin}/a2a -H "Authorization: Bearer $GATEWAY_TOKEN" -H "Content-Type: application/json" -d '{
  "jsonrpc": "2.0", "id": 1, "method": "message/send",
  "params": {"message": {"role": "user", "messageId": "1", "parts": [{"kind": "text", "text": "How do we roll back?"}]}}
}'`} />
      </>)}
    </Tabs>
  );
}
