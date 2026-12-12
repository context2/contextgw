// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { ActionIcon, Alert, Anchor, Button, Group, Stack, Text, Textarea, Tooltip } from '@mantine/core';
import { Play, RotateCcw } from '../../icons';
import { useState } from 'react';
import { type GuardrailTemplate, api } from '../../api';
import { CodeBlock } from '../../ui';
import { IS_MAC } from '../../ui/context';
import { StatusBadge } from '../../ui/status';
import { SAMPLE } from './shared';

export function TryPanel({ chainSaved, dirty, trying, onStopTrying }: {
  chainSaved: number; dirty: boolean; trying: GuardrailTemplate | null; onStopTrying: () => void;
}) {
  const [text, setText] = useState(SAMPLE);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<{ text: string; flags: string[]; input: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setRunning(true);
    setError(null);
    try {
      const out = await api<{ text: string; flags: string[] }>('/admin/console/guardrails/try', 'POST', { text, guardrails: trying?.guardrails });
      setResult({ ...out, input: text });
    } catch (e) {
      setResult(null);
      setError((e as Error).message);
    }
    setRunning(false);
  };
  return (
    <section className="gr-card beam" aria-label="Test">
      <header className="gr-head">
        <div>
          <h2>Test</h2>
          {trying ? (
            <p>
              Runs the {trying.title} template ({trying.guardrails.length} guardrails), not saved.{' '}
              <Anchor size="xs" component="button" type="button" onClick={() => { onStopTrying(); setResult(null); }}>Use the saved chain</Anchor>
            </p>
          ) : <p>Runs the saved chain ({chainSaved === 1 ? '1 guardrail' : `${chainSaved} guardrails`})</p>}
        </div>
      </header>
      <Stack gap="md" className="gr-body">
        {dirty && !trying && <Text size="xs" c="dimmed">Save the chain to test your changes.</Text>}
        <Textarea autosize minRows={4} value={text} aria-label="Sample text" description={<span className="gr-hint"><kbd className="kbd">{IS_MAC ? '⌘' : 'Ctrl'}</kbd><kbd className="kbd">Enter</kbd>to run</span>}
          styles={{ input: { fontFamily: 'var(--mantine-font-family-monospace)', fontSize: 12 } }}
          onChange={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim()) run(); }} />
        <Group gap={8}>
          <Button disabled={!text.trim()} loading={running} onClick={run} leftSection={<Play size={13} />} style={{ flex: 1 }}>Run</Button>
          <Tooltip label="Reset sample">
            <ActionIcon variant="default" aria-label="Reset sample" onClick={() => { setText(SAMPLE); setResult(null); setError(null); }}>
              <RotateCcw size={14} />
            </ActionIcon>
          </Tooltip>
        </Group>
        {error && <Alert color="red" variant="light">{error}</Alert>}
        {result && (
          <Stack gap="xs" aria-live="polite">
            <Group gap={8}>
              {result.flags.length
                ? result.flags.map((f) => <StatusBadge key={f} tone="warning">{f.replaceAll('_', ' ')}</StatusBadge>)
                : <StatusBadge tone="success">Nothing flagged</StatusBadge>}
              {result.text !== result.input && <StatusBadge tone="neutral">Changed</StatusBadge>}
            </Group>
            {result.text !== result.input && (
              <>
                <Text size="xs" c="dimmed" className="gr-label">Before</Text>
                <CodeBlock code={result.input} />
              </>
            )}
            <Text size="xs" c="dimmed" className="gr-label">After</Text>
            <CodeBlock code={result.text} />
          </Stack>
        )}
      </Stack>
    </section>
  );
}
