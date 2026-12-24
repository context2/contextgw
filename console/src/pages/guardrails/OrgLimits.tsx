// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Button, Group, NumberInput, Select, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { Plus, RotateCcw, Trash } from '../../icons';
import { api } from '../../api';
import { Confirm, type ConfirmState, Page, notify, useGo } from '../../ui';
import { Stat } from '../../ui/Stat';
import { ADMIN_ONLY, type AgentLimit, LIMITS, type LimitKey, ORG_PATH, type OrgGuardrails, ceilingText, overCeiling } from './org';

type Draft = { limits: Record<LimitKey, number | null>; agents: [string, AgentLimit][] };
const draftOf = (data: OrgGuardrails): Draft => ({ limits: { ...data.limits }, agents: Object.entries(data.agents) });
const num = (v: string | number) => (v === '' || v === null ? null : Number(v));

// The organization's own request limits, each at or under its plan, and limits for single agents
export function OrgLimits({ data, onSaved }: { data: OrgGuardrails; onSaved: () => void }) {
  const go = useGo();
  const [draft, setDraft] = useState<Draft>(() => draftOf(data));
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const saved = JSON.stringify(draftOf(data));
  const dirty = JSON.stringify(draft) !== saved;
  // A live refresh fills the form again only while nothing is being edited
  // oxlint-disable-next-line react/exhaustive-deps
  useEffect(() => { if (!dirty) setDraft(draftOf(data)); }, [saved]);
  const edit = data.can_edit;
  const caps = data.ceilings;

  const problems: string[] = [];
  const fieldError = (key: LimitKey, value: number | null | undefined) => {
    const found = overCeiling(value, caps[key]);
    if (found) problems.push(found);
    return found;
  };
  const setLimit = (key: LimitKey, value: number | null) => setDraft({ ...draft, limits: { ...draft.limits, [key]: value } });
  const setAgent = (index: number, row: [string, AgentLimit]) => setDraft({ ...draft, agents: draft.agents.map((a, i) => (i === index ? row : a)) });
  const unused = data.agent_choices.filter((a) => !draft.agents.some(([name]) => name === a));

  const save = async () => {
    if (problems.length) return;
    setSaving(true);
    const agents = Object.fromEntries(draft.agents.filter(([name]) => name));
    const done = await notify(api(`${ORG_PATH}/limits`, 'PUT', { ...draft.limits, agents }), 'Request limits saved');
    setSaving(false);
    if (done !== undefined) onSaved();
  };
  const reset = async () => {
    const done = await notify(api(`${ORG_PATH}/reset`, 'POST', { part: 'limits' }), 'Request limits reset');
    if (done !== undefined) { setDraft(draftOf(done as OrgGuardrails)); onSaved(); }
  };

  return (
    <Page title="Request Limits" description="Set limits at or under your plan."
      crumbs={[{ label: 'Guardrails', to: ['guardrails'] }, { label: 'Request limits' }]}
      actions={edit && data.custom.limits ? (
        <Button variant="default" leftSection={<RotateCcw size={13} />} onClick={() => setConfirm({
          title: 'Reset request limits?', label: 'Reset', run: reset,
          body: 'Your own limits go away. Your plan limits stay.',
        })}>Reset to defaults</Button>
      ) : undefined}>
      {!edit && <Text size="sm" c="dimmed">{ADMIN_ONLY}</Text>}
      <form className="gr-card" onSubmit={(e) => { e.preventDefault(); void save(); }} aria-label="Request limits">
        <div className="gr-section">
          <div>
            <b>Your organization</b>
            <p>Leave a field empty to use your plan.</p>
          </div>
          <Stack gap="md">
            {LIMITS.map((l) => (
              <Group key={l.key} align="flex-start" wrap="wrap" gap="lg">
                <NumberInput style={{ flex: '1 1 220px' }} label={l.label} description={l.hint} min={1} max={caps[l.key] ?? undefined}
                  thousandSeparator allowDecimal={false} allowNegative={false} placeholder="Plan limit" disabled={!edit}
                  value={draft.limits[l.key] ?? ''} error={fieldError(l.key, draft.limits[l.key])}
                  onChange={(v) => setLimit(l.key, num(v))} />
                <Stat label="Plan" used={ceilingText(caps[l.key])} />
              </Group>
            ))}
          </Stack>
        </div>
        <div className="gr-section">
          <div>
            <b>Single agents</b>
            <p>Give one agent its own limits.</p>
          </div>
          <Stack gap="md">
            {draft.agents.length === 0 && <Text size="sm" c="dimmed">No agent has its own limits.</Text>}
            {draft.agents.map(([name, own], index) => (
              <Group key={index} align="flex-end" wrap="wrap" gap="sm">
                <Select label="Agent" style={{ flex: '1 1 160px' }} data={[...(name ? [name] : []), ...unused]} value={name || null}
                  placeholder="Pick an agent" disabled={!edit} allowDeselect={false}
                  onChange={(v) => setAgent(index, [v ?? '', own])} />
                <NumberInput label="Requests per minute" style={{ flex: '1 1 140px' }} min={1} allowDecimal={false} allowNegative={false}
                  thousandSeparator placeholder="Organization" disabled={!edit} value={own.requests_per_minute ?? ''}
                  error={fieldError('agent_requests_per_minute', own.requests_per_minute)}
                  onChange={(v) => setAgent(index, [name, { ...own, requests_per_minute: num(v) }])} />
                <NumberInput label="Tokens per day" style={{ flex: '1 1 140px' }} min={1} allowDecimal={false} allowNegative={false}
                  thousandSeparator placeholder="Organization" disabled={!edit} value={own.tokens_per_day ?? ''}
                  error={fieldError('agent_tokens_per_day', own.tokens_per_day)}
                  onChange={(v) => setAgent(index, [name, { ...own, tokens_per_day: num(v) }])} />
                {edit && (
                  <ActionIcon variant="subtle" color="gray" size="lg" aria-label={`Remove limits for ${name || 'this agent'}`}
                    onClick={() => setDraft({ ...draft, agents: draft.agents.filter((_, i) => i !== index) })}>
                    <Trash size={14} />
                  </ActionIcon>
                )}
              </Group>
            ))}
            {edit && (
              <Group>
                <Button variant="default" leftSection={<Plus size={13} />} disabled={unused.length === 0}
                  onClick={() => setDraft({ ...draft, agents: [...draft.agents, [unused[0] ?? '', {}]] })}>Add agent</Button>
                {data.agent_choices.length === 0 && <Text size="xs" c="dimmed">Connect an agent first.</Text>}
              </Group>
            )}
          </Stack>
        </div>
        {edit && (
          <div className="gr-savebar" role="status">
            <Text size="sm" c={problems.length ? 'red' : 'dimmed'}>
              {problems.length ? 'Fix the fields marked in red.' : dirty ? 'Unsaved changes' : 'All changes saved'}
            </Text>
            <Group gap={8}>
              <Button variant="default" disabled={saving} onClick={() => (dirty ? setDraft(draftOf(data)) : go('guardrails'))}>
                {dirty ? 'Discard' : 'Back'}
              </Button>
              <Button type="submit" loading={saving} disabled={!dirty || problems.length > 0}>Save</Button>
            </Group>
          </div>
        )}
      </form>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
