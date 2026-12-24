// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Button, Group, NumberInput, Select, Text } from '@mantine/core';
import { type ReactNode, useEffect, useState } from 'react';
import { Pencil, Plus, RotateCcw, Trash } from '../icons';
import { api, useApi } from '../api';
import { Confirm, type ConfirmState, EmptyBlock, ErrorBlock, Page, notify, useGo } from '../ui';
import { Loading } from '../ui/Loading';
import { Stat, short } from '../ui/Stat';
import { ADMIN_ONLY, type AgentLimit, LIMITS, type LimitKey, ORG_PATH, type OrgGuardrails, overCeiling } from './guardrails/org';

// Request limits: their own page, a view for everyone in the organization and a form for its admins
export default function Limits({ id }: { id?: string }) {
  const view = useApi<OrgGuardrails>(ORG_PATH);
  if (view.error) return <Page title="Request Limits"><ErrorBlock error={view.error} onRetry={view.reload} /></Page>;
  if (!view.data) return <Page title="Request Limits"><Loading /></Page>;
  if (!view.data.enabled) {
    return (
      <Page title="Request Limits">
        {/* copy-ok: a gateway without organizations sets its limits elsewhere */}
        <EmptyBlock art="guardrails" title="Nothing to set" description="Limits apply to the whole gateway." />
      </Page>
    );
  }
  return id === 'edit' && view.data.can_edit ? <LimitsForm data={view.data} onSaved={view.reload} /> : <LimitsView data={view.data} />;
}

const inForce = (own: number | null | undefined, plan: number | null) => own ?? plan;
const figure = (n: number | null | undefined) => (n == null ? 'No limit' : short(n));

// One figure: the limit in force large, where it comes from beneath, and the plan only when it differs
function LimitStat({ label, own, plan }: { label: string; own: number | null | undefined; plan: number | null }) {
  const value = inForce(own, plan);
  return (
    <Stat label={label} used={figure(value)} extra={
      <span className="limit-caption">
        <span>{own != null ? 'Set by you' : 'From your plan'}</span>
        {own != null && own !== plan && <span>{plan == null ? 'Plan has no limit' : `Plan allows ${short(plan)}`}</span>}
      </span>
    } />
  );
}

function LimitsView({ data }: { data: OrgGuardrails }) {
  const go = useGo();
  const agents = Object.entries(data.agents);
  return (
    <Page title="Request Limits" description="How much your agents may ask for."
      actions={data.can_edit ? <Button leftSection={<Pencil size={13} />} onClick={() => go('limits', 'edit')}>Edit limits</Button> : undefined}>
      <div className="limits-page">
        {!data.can_edit && <Text size="sm" c="dimmed">{ADMIN_ONLY}</Text>}
        <div className="limit-grid">
          {LIMITS.map((l) => <LimitStat key={l.key} label={l.label} own={data.limits[l.key]} plan={data.ceilings[l.key]} />)}
          <Stat label="Agents with own limits" used={String(agents.length)}
            extra={<span className="limit-caption"><span>{agents.length ? 'Listed below' : 'None yet'}</span></span>} />
        </div>
        {agents.length > 0 && (
          <section className="gr-card" aria-label="Single agents">
            <header className="gr-head">
              <div>
                <h2>Single agents<span>{agents.length}</span></h2>
                <p>These agents have their own limits.</p>
              </div>
            </header>
            <ul className="gr-list">
              {agents.map(([name, own]) => (
                <li key={name} className="limit-agent">
                  <b>{name}</b>
                  <span>{figure(inForce(own.requests_per_minute, inForce(data.limits.agent_requests_per_minute, data.ceilings.agent_requests_per_minute)))} a minute</span>
                  <span>{figure(inForce(own.tokens_per_day, inForce(data.limits.agent_tokens_per_day, data.ceilings.agent_tokens_per_day)))} tokens a day</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Page>
  );
}

type Draft = { limits: Record<LimitKey, number | null>; agents: [string, AgentLimit][] };
const draftOf = (data: OrgGuardrails): Draft => ({ limits: { ...data.limits }, agents: Object.entries(data.agents) });
const num = (v: string | number) => (v === '' ? null : Number(v));
const placeholderOf = (n: number | null) => (n == null ? 'No limit' : n.toLocaleString());

// One row of the form: what it is | the number | what the plan allows, in fixed columns
function LimitRow({ id, label, help, value, plan, fallback, error, onChange }: {
  id: string; label: ReactNode; help?: string; value: number | null | undefined; plan: number | null; fallback: number | null;
  error?: string; onChange: (value: number | null) => void;
}) {
  const described = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="limit-row">
      <div className="limit-label">
        <label htmlFor={id}>{label}</label>
        {help && <p id={`${id}-help`}>{help}</p>}
      </div>
      <div className="limit-input">
        <NumberInput id={id} hideControls min={1} allowDecimal={false} allowNegative={false} thousandSeparator
          placeholder={placeholderOf(fallback)} value={value ?? ''} error={!!error} aria-describedby={described}
          aria-invalid={!!error} onChange={(v) => onChange(num(v))} />
        {error && <span id={`${id}-error`} className="limit-error">{error}</span>}
      </div>
      <span className="limit-plan">{plan == null ? 'No plan limit' : `Plan allows ${plan.toLocaleString()}`}</span>
    </div>
  );
}

function LimitsForm({ data, onSaved }: { data: OrgGuardrails; onSaved: () => void }) {
  const go = useGo();
  const [draft, setDraft] = useState<Draft>(() => draftOf(data));
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const saved = JSON.stringify(draftOf(data));
  const dirty = JSON.stringify(draft) !== saved;
  // A live refresh fills the form again only while nothing is being edited
  // oxlint-disable-next-line react/exhaustive-deps
  useEffect(() => { if (!dirty) setDraft(draftOf(data)); }, [saved]);
  const caps = data.ceilings;
  const errors: string[] = [];
  const check = (key: LimitKey, value: number | null | undefined) => {
    const found = overCeiling(value, caps[key]);
    if (found) errors.push(found);
    return found;
  };
  const setLimit = (key: LimitKey, value: number | null) => setDraft({ ...draft, limits: { ...draft.limits, [key]: value } });
  const setAgent = (index: number, row: [string, AgentLimit]) => setDraft({ ...draft, agents: draft.agents.map((a, i) => (i === index ? row : a)) });
  const unused = data.agent_choices.filter((a) => !draft.agents.some(([name]) => name === a));
  const agentDefault = (key: 'agent_requests_per_minute' | 'agent_tokens_per_day') => inForce(draft.limits[key], caps[key]);

  const save = async () => {
    if (errors.length) return;
    setSaving(true);
    const agents = Object.fromEntries(draft.agents.filter(([name]) => name));
    const done = await notify(api(`${ORG_PATH}/limits`, 'PUT', { ...draft.limits, agents }), 'Request limits saved');
    setSaving(false);
    if (done !== undefined) onSaved();
  };
  const reset = async () => {
    const done = await notify(api<OrgGuardrails>(`${ORG_PATH}/reset`, 'POST', { part: 'limits' }), 'Request limits reset');
    if (done !== undefined) { setDraft(draftOf(done)); onSaved(); }
  };

  return (
    <Page title="Edit Request Limits" description="Set limits at or under your plan."
      crumbs={[{ label: 'Request limits', to: ['limits'] }, { label: 'Edit' }]}>
      <form className="limits-page" onSubmit={(e) => { e.preventDefault(); void save(); }} aria-label="Request limits">
        <Text size="sm" c="dimmed">Leave a field empty to use the plan value.</Text>
        <section className="gr-card" aria-label="Your organization">
          <header className="gr-head">
            <div>
              <h2>Your organization</h2>
              <p>Limits for every agent and request.</p>
            </div>
          </header>
          {LIMITS.map((l) => (
            <LimitRow key={l.key} id={`limit-${l.key}`} label={l.label} help={l.hint} value={draft.limits[l.key]} plan={caps[l.key]}
              fallback={caps[l.key]} error={check(l.key, draft.limits[l.key])} onChange={(v) => setLimit(l.key, v)} />
          ))}
        </section>
        <section className="gr-card" aria-label="Single agents">
          <header className="gr-head">
            <div>
              <h2>Single agents<span>{draft.agents.length}</span></h2>
              <p>Give one agent its own limits.</p>
            </div>
            <Group gap={8}>
              <Button variant="default" leftSection={<Plus size={13} />} disabled={unused.length === 0}
                onClick={() => setDraft({ ...draft, agents: [...draft.agents, [unused[0] ?? '', {}]] })}>Add agent</Button>
            </Group>
          </header>
          {draft.agents.length === 0 && (
            <Text size="sm" c="dimmed" px={20} py={16}>{data.agent_choices.length ? 'No agent has its own limits.' : 'Connect an agent first.'}</Text>
          )}
          {draft.agents.map(([name, own], index) => (
            <div key={index} className="limit-agent-edit">
              <Group justify="space-between" gap="sm" className="limit-agent-head">
                <Select aria-label="Agent" data={[...(name ? [name] : []), ...unused]} value={name || null} placeholder="Pick an agent"
                  allowDeselect={false} w={260} onChange={(v) => setAgent(index, [v ?? '', own])} />
                <ActionIcon variant="subtle" color="gray" size="lg" aria-label={`Remove limits for ${name || 'this agent'}`}
                  onClick={() => setDraft({ ...draft, agents: draft.agents.filter((_, i) => i !== index) })}>
                  <Trash size={14} />
                </ActionIcon>
              </Group>
              <LimitRow id={`agent-${index}-rpm`} label="Requests per minute" value={own.requests_per_minute}
                plan={caps.agent_requests_per_minute} fallback={agentDefault('agent_requests_per_minute')}
                error={check('agent_requests_per_minute', own.requests_per_minute)}
                onChange={(v) => setAgent(index, [name, { ...own, requests_per_minute: v }])} />
              <LimitRow id={`agent-${index}-tokens`} label="Tokens per day" value={own.tokens_per_day}
                plan={caps.agent_tokens_per_day} fallback={agentDefault('agent_tokens_per_day')}
                error={check('agent_tokens_per_day', own.tokens_per_day)}
                onChange={(v) => setAgent(index, [name, { ...own, tokens_per_day: v }])} />
            </div>
          ))}
        </section>
        <div className="limit-footer" role="status">
          <Text size="sm" c={errors.length ? 'red.8' : 'dimmed'}>
            {errors.length ? 'Fix the fields marked in red.' : dirty ? 'Unsaved changes' : 'All changes saved'}
          </Text>
          <Group gap={8}>
            {data.custom.limits && (
              <Button variant="subtle" color="gray" leftSection={<RotateCcw size={13} />} disabled={saving} onClick={() => setConfirm({
                title: 'Reset to plan values?', label: 'Reset', run: reset, body: 'Your own limits go away. Your plan limits stay.',
              })}>Reset to plan values</Button>
            )}
            <Button variant="default" disabled={saving} onClick={() => (dirty ? setDraft(draftOf(data)) : go('limits'))}>
              {dirty ? 'Discard' : 'Back'}
            </Button>
            <Button type="submit" loading={saving} disabled={!dirty || errors.length > 0}>Save</Button>
          </Group>
        </div>
      </form>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}
