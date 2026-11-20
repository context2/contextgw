// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Button, Card, Divider, Form, Grid, Input, Select, Space, Tabs, Tag, Tooltip, Typography,
} from '@arco-design/web-react';
import {
  Braces, Check, Copy, Database, ExternalLink, FileText, Globe, KeyRound, MessageSquare, Network, Plug, Search, Sheet,
} from '../icons';
import { type ReactNode, useState } from 'react';
import { api, useApi } from '../api';
import { IconTile, Page, useNotice } from '../ui';

type Issued = { token: string; subject: string; groups: string[]; act: string | null; expires_in: number };
const NAME = /^[A-Za-z0-9._@-]{1,128}$/;
const LIFETIMES = [{ hours: 1, label: '1 hour' }, { hours: 24, label: '1 day' }, { hours: 168, label: '7 days' },
  { hours: 720, label: '30 days' }];

const MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
const OPERATIONS: { title: string; text: string; tools: string[]; icon: ReactNode }[] = [
  { title: 'Search', text: 'Find passages across the spaces the caller may read, ranked and cited.', tools: ['search'],
    icon: <Search size={20} /> },
  { title: 'Fetch Documents', text: 'Read a whole document by id, after the guardrails.', tools: ['fetch_document'],
    icon: <FileText size={20} /> },
  { title: 'List Spaces', text: 'List the spaces the caller may read.', tools: ['list_spaces'], icon: <Database size={20} /> },
  { title: 'Related Documents', text: 'Follow links from a passage to related documents.', tools: ['get_related'],
    icon: <Network size={20} /> },
  { title: 'Memory', text: 'Keep, find and delete memories for an agent and its user.', tools: ['remember', 'recall', 'forget'],
    icon: <MessageSquare size={20} /> },
  { title: 'Tables', text: 'Read-only SQL, or a plain question, over CSV tables.', tools: ['query_table', 'ask_table'],
    icon: <Sheet size={20} /> },
];

const secondary = { color: 'var(--color-text-2)', fontSize: 14, margin: 0 } as const;

export default function Connect() {
  const info = useApi<{ mint: boolean; issuer: string; audience: string }>('/admin/console/connect');
  const [issued, setIssued] = useState<Issued | null>(null);
  const origin = window.location.origin;
  const token = issued?.token;

  return (
    <Page title="Connect" icon={<Plug size={22} />}
      description="Give your agents permission-aware, cited knowledge. Get a token, then connect over MCP, REST, your AI gateway or A2A.">
      <Step n={1} title="Get a Token"
        text="Every call carries a bearer token. Its name and groups decide which spaces the agent may read, by each space's access grants.">
        {info.error ? <Alert type="error" content={info.error} /> : !info.data ? null : info.data.mint ? (
          <TokenForm onIssued={setIssued} issued={issued} />
        ) : (
          <Alert type="info" content={<>
            This gateway accepts tokens from your identity provider, so issue them there. Each token must have the
            issuer <code>{info.data.issuer}</code> and the audience <code>{info.data.audience}</code>.
          </>} />
        )}
      </Step>

      <Step n={2} title="Connect Your Agent"
        text="Pick how your agent or app reaches the gateway. Each way returns the same permission-filtered, cited results.">
        <Ways origin={origin} token={token} />
      </Step>

      <Step n={3} title="What Agents Can Do"
        text="Every operation shows only what the token may read, and each call is audited.">
        <Grid.Row gutter={[16, 16]}>
          {OPERATIONS.map((op) => (
            <Grid.Col key={op.title} xs={24} md={12} xl={8}>
              <Card bordered hoverable style={{ height: '100%' }} bodyStyle={{ padding: 20, height: '100%', boxSizing: 'border-box' }}>
                <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
                  <IconTile size={40}>{op.icon}</IconTile>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <Typography.Text bold style={{ fontSize: 15 }}>{op.title}</Typography.Text>
                    <p style={{ ...secondary, margin: '4px 0 12px' }}>{op.text}</p>
                    <Space size={6} wrap>
                      {op.tools.map((tool) => (
                        <Tag key={tool} size="small" bordered style={{ fontFamily: MONO, fontSize: 12 }}>{tool}</Tag>
                      ))}
                    </Space>
                  </div>
                </div>
              </Card>
            </Grid.Col>
          ))}
        </Grid.Row>
        <Divider style={{ margin: '20px 0 16px' }} />
        <Space size={12} wrap>
          <Button type="secondary" icon={<ExternalLink size={14} />} href={`${origin}/cx/v1/docs`} target="_blank">
            API reference
          </Button>
          <Button type="secondary" icon={<Braces size={14} />} href={`${origin}/cx/v1/openapi.json`} target="_blank">
            OpenAPI 3.1
          </Button>
          <Button type="secondary" icon={<Globe size={14} />} href={`${origin}/.well-known/context-provider`} target="_blank">
            Discovery document
          </Button>
        </Space>
      </Step>
    </Page>
  );
}

function Step({ n, title, text, children }: { n: number; title: string; text: string; children: ReactNode }) {
  return (
    <Card bordered bodyStyle={{ padding: 24 }}>
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start', marginBottom: 20 }}>
        <IconTile size={36}><span style={{ fontWeight: 700, fontSize: 14 }}>{n}</span></IconTile>
        <div>
          <Typography.Title heading={6} style={{ margin: 0 }}>{title}</Typography.Title>
          <p style={secondary}>{text}</p>
        </div>
      </div>
      <div>{children}</div>
    </Card>
  );
}

function TokenForm({ onIssued, issued }: { onIssued: (t: Issued) => void; issued: Issued | null }) {
  const [subject, setSubject] = useState('');
  const [groups, setGroups] = useState<string[]>([]);
  const [act, setAct] = useState('');
  const [hours, setHours] = useState(24);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const { notify, element } = useNotice();

  const problems = {
    subject: !NAME.test(subject) ? 'Letters, numbers, dots, dashes, underscores or @, up to 128.' : '',
    groups: groups.some((g) => !NAME.test(g)) ? 'Each group is a plain name, such as engineering.' : '',
    act: act && !NAME.test(act) ? 'A plain user name, such as alice.' : '',
  };
  const ready = !problems.subject && !problems.groups && !problems.act;
  const issue = async () => {
    setTried(true);
    if (!ready) return;
    setBusy(true);
    const made = await notify(api<Issued>('/admin/console/tokens', 'POST',
      { subject, groups, act: act || null, ttl_hours: hours }), `Issued a token for ${subject}`);
    setBusy(false);
    if (made) onIssued(made);
  };
  const status = (problem: string) => (tried && problem ? 'error' as const : undefined);

  return (
    <Space direction="vertical" size={20} style={{ width: '100%' }}>
      <Form layout="vertical" onSubmit={() => { void issue(); }}>
        <Grid.Row gutter={16}>
          <Grid.Col xs={24} md={12}>
            <Form.Item label="Agent name" required validateStatus={status(problems.subject)}
              help={(tried && problems.subject) || 'Shown in the Audit Log. Spaces can grant it access as agent:<name>.'}>
              <Input placeholder="e.g. support-bot" value={subject} onChange={(v) => setSubject(v.trim())} />
            </Form.Item>
          </Grid.Col>
          <Grid.Col xs={24} md={12}>
            <Form.Item label="Groups" validateStatus={status(problems.groups)}
              help={(tried && problems.groups) || 'Spaces that grant group:<name> become readable.'}>
              {/* Enter adds a group here; it must not also submit the form. */}
              <div onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}>
                <Select mode="multiple" allowCreate allowClear placeholder="Type a group and press Enter" value={groups}
                  options={['engineering', 'support', 'finance']}
                  onChange={(v: string[]) => setGroups(v.map((g) => g.trim()).filter(Boolean))} />
              </div>
            </Form.Item>
          </Grid.Col>
          <Grid.Col xs={24} md={12}>
            <Form.Item label="Acts for user" validateStatus={status(problems.act)}
              help={(tried && problems.act) || 'The agent then sees only what both it and this user may read.'}>
              <Input placeholder="Optional, e.g. alice" value={act} onChange={(v) => setAct(v.trim())} />
            </Form.Item>
          </Grid.Col>
          <Grid.Col xs={24} md={12}>
            <Form.Item label="Expires after" help="Issue a new token when it expires.">
              <Select value={hours} onChange={(v) => setHours(Number(v))}>
                {LIFETIMES.map((l) => <Select.Option key={l.hours} value={l.hours}>{l.label}</Select.Option>)}
              </Select>
            </Form.Item>
          </Grid.Col>
        </Grid.Row>
        <Button htmlType="submit" type="primary" loading={busy} icon={<KeyRound size={16} />}>
          {busy ? 'Issuing' : 'Issue token'}
        </Button>
      </Form>
      {issued && (
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Alert type="success" content={<>
            Token for <b>{issued.subject}</b>
            {issued.groups.length > 0 && <> in {issued.groups.map((g) => <Tag key={g} size="small" style={{ margin: '0 2px' }}>{g}</Tag>)}</>}
            {issued.act && <> acting for <b>{issued.act}</b></>}. Copy it now: it is not stored and will not be shown again.
            The examples below already use it.
          </>} />
          {issued.groups.length === 0 && (
            <Alert type="info" content={<>
              This token has no groups, so it can read only spaces that grant <code>agent:{issued.subject}</code>. Add a
              group, or grant the agent on a space's Access tab.
            </>} />
          )}
          <Snippet language="bash" code={`export CX_TOKEN="${issued.token}"`} />
        </Space>
      )}
      {element}
    </Space>
  );
}

function Ways({ origin, token }: { origin: string; token?: string }) {
  const [way, setWay] = useState('mcp');
  const literal = token ?? '<your token>';
  const mcpConfig = JSON.stringify({
    mcpServers: {
      'context-gateway': { type: 'http', url: `${origin}/mcp`, headers: { Authorization: `Bearer ${literal}` } },
    },
  }, null, 2);
  const pane = (children: ReactNode) => <Space direction="vertical" size={12} style={{ width: '100%', paddingTop: 8 }}>{children}</Space>;

  return (
    <Tabs activeTab={way} onChange={setWay} aria-label="Ways to connect">
      <Tabs.TabPane key="mcp" title="MCP">
        {pane(<>
          <p style={secondary}>
            For agents and assistants that use tools, such as Claude, Cursor or VS Code. Add this server to the client's
            MCP configuration. The agent then gets the <code>search</code>, <code>fetch_document</code> and memory tools,
            and documents as <code>cx://</code> resources.
          </p>
          <Snippet language="json" code={mcpConfig} />
          <p style={secondary}>Or add it from the command line, for example in Claude Code:</p>
          <Snippet language="bash"
            code={`claude mcp add --transport http context-gateway ${origin}/mcp \\\n  --header "Authorization: Bearer ${token ? '$CX_TOKEN' : '<your token>'}"`} />
        </>)}
      </Tabs.TabPane>

      <Tabs.TabPane key="rest" title="REST API">
        {pane(<>
          <p style={secondary}>
            For services and scripts. Search returns passages with citations, filtered to what the token may read.
            Errors are standard problem details with a request id you can find in the Audit Log.
          </p>
          <Snippet language="bash" code={`curl -s ${origin}/cx/v1/search \\
  -H "Authorization: Bearer $CX_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"query": "how do I roll back a deployment?", "top_k": 5}'`} />
          <p style={secondary}>Remember something a user said, and recall it later:</p>
          <Snippet language="bash" code={`curl -s ${origin}/cx/v1/memories -H "Authorization: Bearer $CX_TOKEN" \\
  -H "Content-Type: application/json" -d '{"messages": "I deploy with canary releases"}'

curl -s "${origin}/cx/v1/memories?query=deploy" -H "Authorization: Bearer $CX_TOKEN"`} />
        </>)}
      </Tabs.TabPane>

      <Tabs.TabPane key="gateway" title="AI gateway">
        {pane(<>
          <p style={secondary}>
            Behind an AI gateway such as WSO2 AI Gateway, Kong or agentgateway, add context to every LLM request with
            no change to your agents. Point a request callout at <code>augment</code>: it returns the chat request with a
            cited, permission-filtered context message added.
          </p>
          <Snippet language="bash" code={`curl -s ${origin}/cx/v1/augment \\
  -H "Authorization: Bearer $CX_TOKEN" -H "Content-Type: application/json" \\
  -d '{"model": "gpt-4o-mini", "messages": [{"role": "user", "content": "How do we roll back?"}]}'`} />
          <p style={secondary}>
            Or route the gateway's LLM traffic through Context Gateway. When this gateway has an upstream LLM provider
            set, it adds context and forwards to that provider, streaming included. Use it as an OpenAI base URL:
          </p>
          <Snippet language="bash" code={`OPENAI_BASE_URL=${origin}/v1
OPENAI_API_KEY=$CX_TOKEN`} />
        </>)}
      </Tabs.TabPane>

      <Tabs.TabPane key="a2a" title="A2A">
        {pane(<>
          <p style={secondary}>
            For agents that delegate questions to other agents over the Agent2Agent protocol. Context Gateway publishes
            an agent card and answers JSON-RPC <code>message/send</code>.
          </p>
          <Snippet language="bash" code={`# Agent card
curl -s ${origin}/.well-known/agent-card.json

# Ask a question
curl -s ${origin}/a2a -H "Authorization: Bearer $CX_TOKEN" -H "Content-Type: application/json" -d '{
  "jsonrpc": "2.0", "id": 1, "method": "message/send",
  "params": {"message": {"role": "user", "messageId": "1", "parts": [{"kind": "text", "text": "How do we roll back?"}]}}
}'`} />
        </>)}
      </Tabs.TabPane>
    </Tabs>
  );
}

function Snippet({ code, language }: { code: string; language: 'bash' | 'json' }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
    }
  };
  return (
    <div style={{ position: 'relative' }}>
      <pre className="cx-code" data-language={language}
        style={{ paddingRight: 48, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{code}</pre>
      <Tooltip content={copied ? 'Copied' : 'Copy'}>
        <Button size="small" type="text" aria-label="Copy" onClick={copy} style={{ position: 'absolute', top: 8, right: 8 }}
          icon={copied ? <Check size={16} /> : <Copy size={16} />} />
      </Tooltip>
    </div>
  );
}
