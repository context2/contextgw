// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Box, Chip, Typography } from '@wso2/oxygen-ui';
import { Accordion, Alert, Anchor, Badge, Button, Card, Group, Stack, Text, Textarea } from '../../ui/kit';
import { type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { api } from '../../api';
import { Copy, Trash } from '../../icons';
import { CodeBlock, ErrorBlock, notify, useGo } from '../../ui';
import { NameAvatar } from '../../ui/NameAvatar';
import { StatusBadge } from '../../ui/status';
import { Results } from './Results';
import { type AskReply, type Persona, type PlaygroundDefaults, type PlaygroundInfo, type Turn, ranAs } from './types';

const EXAMPLES = ['How do I roll back a deployment?', 'Summarise what happens in my first week', 'Which vendors do we integrate with?'];

// The request an agent would send to /v1/chat/completions to get the same answer
function curl(turns: Turn[], d: PlaygroundDefaults, model: string): string {
  const messages = [...(d.playground_system ? [{ role: 'system', content: d.playground_system }] : []), ...turns.map(({ role, content }) => ({ role, content }))];
  const body = {
    model, messages, ...(d.playground_temperature !== null ? { temperature: d.playground_temperature } : {}),
    ...(d.playground_max_tokens !== null ? { max_tokens: d.playground_max_tokens } : {}),
    retrieval: { ...(d.playground_knowledge ? {} : { spaces: [] }), top_k: d.playground_top_k, memory: d.playground_memory },
  };
  return `curl -s ${window.location.origin}/v1/chat/completions \\\n  -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' \\\n  -d '${JSON.stringify(body).replaceAll("'", "'\\''")}'`;
}

function Reply({ reply, asked, spaceNames }: { reply: AskReply; asked: string; spaceNames: Map<string, string> }) {
  return (
    <Stack gap={6}>
      <Group gap={6}>
        <Badge color="gray">{reply.model}</Badge>
        <Text size="xs" c="dimmed">{reply.ms} ms{reply.usage.total_tokens ? `, ${reply.usage.total_tokens.toLocaleString()} tokens` : ''}, as {ranAs(reply.as)}</Text>
        {reply.flags.map((f) => <StatusBadge key={f} tone="warning">{f.replaceAll('_', ' ')}</StatusBadge>)}
      </Group>
      <Accordion>
        <Accordion.Item value="sources">
          <Accordion.Control>Sources {reply.sources.length}</Accordion.Control>
          <Accordion.Panel>
            {reply.sources.length ? <Results compact results={reply.sources} asked={asked} spaceNames={spaceNames} />
              : <Text size="sm" c="dimmed">Nothing matched, so nothing was added.</Text>}
          </Accordion.Panel>
        </Accordion.Item>
        <Accordion.Item value="prompt">
          <Accordion.Control>Prompt sent to the model</Accordion.Control>
          <Accordion.Panel><CodeBlock code={JSON.stringify(reply.prompt, null, 2)} /></Accordion.Panel>
        </Accordion.Item>
      </Accordion>
    </Stack>
  );
}

// What the Models page sets, in one line, so it is clear what the model is given
function Setup({ info }: { info: PlaygroundInfo }) {
  const go = useGo();
  const d = info.defaults;
  return (
    <Group gap={8} justify="space-between" style={{ minHeight: 40 }}>
      <Group gap={8}>
        <Badge color="gray" variant="light">{info.llm.model}</Badge>
        <Badge color="gray" variant="light">{d.playground_knowledge ? `Knowledge, ${d.playground_top_k} sources` : 'Knowledge off'}</Badge>
        <Badge color="gray" variant="light">{d.playground_memory ? 'Memories on' : 'Memories off'}</Badge>
        {d.playground_system && <Badge color="gray" variant="light">Instructions set</Badge>}
        {d.playground_temperature !== null && <Badge color="gray" variant="light">Temperature {d.playground_temperature}</Badge>}
      </Group>
      <Anchor component="button" size="sm" onClick={() => go('models')}>Change in Models</Anchor>
    </Group>
  );
}

// Chat with the language model, given what the chosen agent may read and remember
export function Ask({ info, persona, spaceNames, self }: { info?: PlaygroundInfo; persona: Persona; spaceNames: Map<string, string>; self?: boolean }) {
  const go = useGo();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const llm = info?.llm;
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }); }, [turns, busy]);

  const send = async (text = draft, history = turns) => {
    if (!text.trim() || busy) return;
    const next: Turn[] = [...history, { role: 'user', content: text.trim() }];
    setTurns(next);
    setDraft('');
    setError('');
    setBusy(true);
    try {
      const messages = next.map(({ role, content }) => ({ role, content }));
      const reply = self ? await api<AskReply>('/me/ask', 'POST', { messages })
        : await api<AskReply>('/admin/console/playground/ask', 'POST', { messages, agent: persona.agent || null, user: persona.user || null });
      setTurns([...next, { role: 'assistant', content: reply.answer, reply }]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } };
  const retry = () => { const last = turns.at(-1); if (last?.role === 'user') void send(last.content, turns.slice(0, -1)); };

  return (
    <Stack gap="sm" mt="md">
      {info && !self && <Setup info={info} />}
      {llm && !llm.configured && (
        <Alert color="gray" variant="light">
          No language model provider is set. {self ? 'Ask an administrator to set one up.' : <Anchor component="button" size="sm" onClick={() => go('models')}>Add one under Models to ask questions here.</Anchor>}
        </Alert>
      )}
      {turns.length === 0 && (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
          <Typography component="span" sx={{ fontSize: '0.8125rem', color: 'text.secondary', mr: 0.5 }}>Try</Typography>
          {EXAMPLES.slice(0, 3).map((q) => <Chip key={q} label={q} variant="outlined" clickable onClick={() => void send(q)} sx={{ maxWidth: '100%', borderColor: 'divider' }} />)}
        </Box>
      )}
      <Stack gap="md" aria-live="polite">
        {turns.map((t, n) => (
          <Card key={n} padding="md" className="chat-turn" data-role={t.role}>
            <Group gap={8} mb={6}>
              {t.role === 'assistant' ? <NameAvatar kind="agent" name={t.reply?.model ?? 'assistant'} size={20} /> : null}
              <Text size="xs" c="dimmed" fw={600}>{t.role === 'user' ? 'You' : 'Model'}</Text>
            </Group>
            <Text size="sm" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{t.content}</Text>
            {t.reply && <div style={{ marginTop: 10 }}><Reply reply={t.reply} asked={turns[n - 1]?.content ?? ''} spaceNames={spaceNames} /></div>}
          </Card>
        ))}
        {busy && <Text size="sm" c="dimmed" role="status">Asking {llm?.model ?? 'the model'}…</Text>}
      </Stack>
      {error && (
        <Stack gap={6} align="flex-start"><ErrorBlock error={error} /><Button size="xs" variant="default" onClick={retry}>Try again</Button></Stack>
      )}
      <div ref={end} />
      <Textarea aria-label="Message" minRows={2} maxRows={8} value={draft} disabled={!llm?.configured}
        placeholder={llm?.configured ? 'Ask something. Enter sends, Shift+Enter adds a line' : 'Set a language model provider first'}
        onChange={(e) => setDraft(e.currentTarget.value)} onKeyDown={submit} />
      <Group justify="space-between">
        <Group gap={8}>
          <Button variant="default" size="xs" leftSection={<Trash size={13} />} disabled={turns.length === 0 || busy}
            onClick={() => { setTurns([]); setError(''); }}>Clear</Button>
          <Button variant="default" size="xs" leftSection={<Copy size={13} />} disabled={turns.length === 0 || !info}
            onClick={() => info && void notify(navigator.clipboard.writeText(curl(turns.filter((t) => t.role === 'user'), info.defaults, info.llm.model)), 'Copied the request as cURL')}>
            Copy as cURL
          </Button>
        </Group>
        <Button onClick={() => void send()} loading={busy} disabled={!draft.trim() || !llm?.configured}>Send</Button>
      </Group>
    </Stack>
  );
}
