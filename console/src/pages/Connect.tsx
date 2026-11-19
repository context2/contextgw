// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// How agents and apps use Context Gateway: get a token, then connect over MCP, REST, an AI gateway or A2A. Every
// example is filled in with this gateway's own address, and with the token once one is issued here.
import {
  Alert, Autocomplete, Box, Button, Card, Chip, CircularProgress, CodeBlock, IconButton, Link, MenuItem, Stack, Tab,
  Tabs, TextField, Tooltip, Typography,
} from '@wso2/oxygen-ui';
import { Check, Copy, KeyRound, Plug } from '@wso2/oxygen-ui-icons-react';
import { type ReactNode, useState } from 'react';
import { api, useApi } from '../api';
import { IconTile, Page, useNotice } from '../ui';

type Issued = { token: string; subject: string; groups: string[]; act: string | null; expires_in: number };
const NAME = /^[A-Za-z0-9._@-]{1,128}$/;
const LIFETIMES = [{ hours: 1, label: '1 hour' }, { hours: 24, label: '1 day' }, { hours: 168, label: '7 days' },
  { hours: 720, label: '30 days' }];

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
        {info.error ? <Alert severity="error">{info.error}</Alert> : !info.data ? null : info.data.mint ? (
          <TokenForm onIssued={setIssued} issued={issued} />
        ) : (
          <Alert severity="info">
            This gateway accepts tokens from your identity provider, so issue them there. Each token must have the
            issuer <code>{info.data.issuer}</code> and the audience <code>{info.data.audience}</code>.
          </Alert>
        )}
      </Step>

      <Step n={2} title="Connect Your Agent"
        text="Pick how your agent or app reaches the gateway. Each way returns the same permission-filtered, cited results.">
        <Ways origin={origin} token={token} />
      </Step>

      <Step n={3} title="What Agents Can Do"
        text="Every operation shows only what the token may read, and each call is audited.">
        <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: '1fr', md: 'repeat(2, 1fr)', xl: 'repeat(3, 1fr)' } }}>
          {[
            ['search', 'Find passages across the spaces the caller may read, ranked and cited.'],
            ['fetch_document', 'Read a whole document by id, after the guardrails.'],
            ['list_spaces', 'List the spaces the caller may read.'],
            ['get_related', 'Follow links from a passage to related documents.'],
            ['remember / recall / forget', 'Keep, find and delete memories for an agent and its user.'],
            ['query_table / ask_table', 'Read-only SQL, or a plain question, over CSV tables.'],
          ].map(([name, text]) => (
            <Card key={name} variant="outlined" sx={{ p: 2 }}>
              <Typography variant="body2" sx={{ fontFamily: 'monospace', fontWeight: 600 }}>{name}</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>{text}</Typography>
            </Card>
          ))}
        </Box>
        <Stack direction="row" spacing={2} useFlexGap sx={{ flexWrap: 'wrap', mt: 2 }}>
          <Link href={`${origin}/cx/v1/docs`} target="_blank" rel="noreferrer">API reference</Link>
          <Link href={`${origin}/cx/v1/openapi.json`} target="_blank" rel="noreferrer">OpenAPI 3.1</Link>
          <Link href={`${origin}/.well-known/context-provider`} target="_blank" rel="noreferrer">Discovery document</Link>
        </Stack>
      </Step>
    </Page>
  );
}

function Step({ n, title, text, children }: { n: number; title: string; text: string; children: ReactNode }) {
  return (
    <Card variant="outlined">
      <Stack spacing={2.5} sx={{ p: 3 }}>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start' }}>
          <IconTile size={36}><Typography variant="subtitle2" component="span" sx={{ fontWeight: 700 }}>{n}</Typography></IconTile>
          <Box>
            <Typography variant="h6" component="h2">{title}</Typography>
            <Typography variant="body2" color="text.secondary">{text}</Typography>
          </Box>
        </Stack>
        <Box>{children}</Box>
      </Stack>
    </Card>
  );
}

/** Issue an agent token here; it is shown once, with how to use it. */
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

  return (
    <Stack spacing={2.5}>
      <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); issue(); }}
        sx={{ display: 'grid', gap: 2, alignItems: 'start', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
        <TextField label="Agent name" labelPlacement="top" fullWidth placeholder="e.g. support-bot" value={subject}
          onChange={(e) => setSubject(e.target.value.trim())} required error={tried && !!problems.subject}
          helperText={(tried && problems.subject) || 'Shown in the Audit Log. Spaces can grant it access as agent:<name>.'} />
        <Autocomplete multiple freeSolo options={['engineering', 'support', 'finance']} value={groups}
          onChange={(_e, v) => setGroups((v as string[]).map((g) => g.trim()).filter(Boolean))}
          renderInput={(params) => (
            <TextField {...params} label="Groups" labelPlacement="top" placeholder="Type a group and press Enter"
              error={tried && !!problems.groups}
              helperText={(tried && problems.groups) || 'Spaces that grant group:<name> become readable.'} />
          )} />
        <TextField label="Acts for user" labelPlacement="top" fullWidth placeholder="Optional, e.g. alice" value={act}
          onChange={(e) => setAct(e.target.value.trim())} error={tried && !!problems.act}
          helperText={(tried && problems.act) || 'The agent then sees only what both it and this user may read.'} />
        <TextField select label="Expires after" labelPlacement="top" fullWidth value={hours}
          onChange={(e) => setHours(Number(e.target.value))} helperText="Issue a new token when it expires.">
          {LIFETIMES.map((l) => <MenuItem key={l.hours} value={l.hours}>{l.label}</MenuItem>)}
        </TextField>
        <Box>
          <Button type="submit" variant="contained" disabled={busy}
            startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <KeyRound size={16} />}>
            {busy ? 'Issuing' : 'Issue token'}
          </Button>
        </Box>
      </Box>
      {issued && (
        <Stack spacing={1.5}>
          <Alert severity="success">
            Token for <b>{issued.subject}</b>
            {issued.groups.length > 0 && <> in {issued.groups.map((g) => <Chip key={g} size="small" label={g} sx={{ mx: 0.25 }} />)}</>}
            {issued.act && <> acting for <b>{issued.act}</b></>}. Copy it now: it is not stored and will not be shown again.
            The examples below already use it.
          </Alert>
          {issued.groups.length === 0 && (
            <Alert severity="info">
              This token has no groups, so it can read only spaces that grant <code>agent:{issued.subject}</code>. Add a
              group, or grant the agent on a space's Access tab.
            </Alert>
          )}
          <Snippet language="bash" code={`export CX_TOKEN="${issued.token}"`} />
        </Stack>
      )}
      {element}
    </Stack>
  );
}

/** Each way in, as a ready-to-copy example for this gateway. */
function Ways({ origin, token }: { origin: string; token?: string }) {
  const [way, setWay] = useState('mcp');
  const literal = token ?? '<your token>';
  const mcpConfig = JSON.stringify({
    mcpServers: {
      'context-gateway': { type: 'http', url: `${origin}/mcp`, headers: { Authorization: `Bearer ${literal}` } },
    },
  }, null, 2);

  return (
    <Stack spacing={2}>
      <Tabs value={way} onChange={(_e, v: string) => setWay(v)} variant="scrollable" scrollButtons={false}
        aria-label="Ways to connect" sx={{ borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="mcp" label="MCP" />
        <Tab value="rest" label="REST API" />
        <Tab value="gateway" label="AI gateway" />
        <Tab value="a2a" label="A2A" />
      </Tabs>

      {way === 'mcp' && (
        <Stack spacing={1.5}>
          <Typography variant="body2" color="text.secondary">
            For agents and assistants that use tools, such as Claude, Cursor or VS Code. Add this server to the client's
            MCP configuration. The agent then gets the <code>search</code>, <code>fetch_document</code> and memory tools,
            and documents as <code>cx://</code> resources.
          </Typography>
          <Snippet language="json" code={mcpConfig} />
          <Typography variant="body2" color="text.secondary">Or add it from the command line, for example in Claude Code:</Typography>
          <Snippet language="bash"
            code={`claude mcp add --transport http context-gateway ${origin}/mcp \\\n  --header "Authorization: Bearer ${token ? '$CX_TOKEN' : '<your token>'}"`} />
        </Stack>
      )}

      {way === 'rest' && (
        <Stack spacing={1.5}>
          <Typography variant="body2" color="text.secondary">
            For services and scripts. Search returns passages with citations, filtered to what the token may read.
            Errors are standard problem details with a request id you can find in the Audit Log.
          </Typography>
          <Snippet language="bash" code={`curl -s ${origin}/cx/v1/search \\
  -H "Authorization: Bearer $CX_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"query": "how do I roll back a deployment?", "top_k": 5}'`} />
          <Typography variant="body2" color="text.secondary">Remember something a user said, and recall it later:</Typography>
          <Snippet language="bash" code={`curl -s ${origin}/cx/v1/memories -H "Authorization: Bearer $CX_TOKEN" \\
  -H "Content-Type: application/json" -d '{"messages": "I deploy with canary releases"}'

curl -s "${origin}/cx/v1/memories?query=deploy" -H "Authorization: Bearer $CX_TOKEN"`} />
        </Stack>
      )}

      {way === 'gateway' && (
        <Stack spacing={1.5}>
          <Typography variant="body2" color="text.secondary">
            Behind an AI gateway such as WSO2 AI Gateway, Kong or agentgateway, add context to every LLM request with
            no change to your agents. Point a request callout at <code>augment</code>: it returns the chat request with a
            cited, permission-filtered context message added.
          </Typography>
          <Snippet language="bash" code={`curl -s ${origin}/cx/v1/augment \\
  -H "Authorization: Bearer $CX_TOKEN" -H "Content-Type: application/json" \\
  -d '{"model": "gpt-4o-mini", "messages": [{"role": "user", "content": "How do we roll back?"}]}'`} />
          <Typography variant="body2" color="text.secondary">
            Or route the gateway's LLM traffic through Context Gateway. When this gateway has an upstream LLM provider
            set, it adds context and forwards to that provider, streaming included. Use it as an OpenAI base URL:
          </Typography>
          <Snippet language="bash" code={`OPENAI_BASE_URL=${origin}/v1
OPENAI_API_KEY=$CX_TOKEN`} />
        </Stack>
      )}

      {way === 'a2a' && (
        <Stack spacing={1.5}>
          <Typography variant="body2" color="text.secondary">
            For agents that delegate questions to other agents over the Agent2Agent protocol. Context Gateway publishes
            an agent card and answers JSON-RPC <code>message/send</code>.
          </Typography>
          <Snippet language="bash" code={`# Agent card
curl -s ${origin}/.well-known/agent-card.json

# Ask a question
curl -s ${origin}/a2a -H "Authorization: Bearer $CX_TOKEN" -H "Content-Type: application/json" -d '{
  "jsonrpc": "2.0", "id": 1, "method": "message/send",
  "params": {"message": {"role": "user", "messageId": "1", "parts": [{"kind": "text", "text": "How do we roll back?"}]}}
}'`} />
        </Stack>
      )}
    </Stack>
  );
}

/** A code example with a copy button. */
function Snippet({ code, language }: { code: string; language: 'bash' | 'json' }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked: the code is still selectable
    }
  };
  return (
    <Box sx={{ position: 'relative', '& pre': { pr: 6, m: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-all' } }}>
      <CodeBlock language={language} code={code} />
      <Tooltip title={copied ? 'Copied' : 'Copy'}>
        <IconButton size="small" aria-label="Copy" onClick={copy} sx={{ position: 'absolute', top: 8, right: 8 }}>
          {copied ? <Check size={16} /> : <Copy size={16} />}
        </IconButton>
      </Tooltip>
    </Box>
  );
}
