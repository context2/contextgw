// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, NumberInput, Progress, SegmentedControl, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { api } from '../../api';
import { notify, relativeTime } from '../../ui';
import { Agent } from './types';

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
export function Limits({ agent, tokensDefault, rateDefault, used, onSaved }: {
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
