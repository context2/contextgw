// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Anchor, Button, Group, NumberInput, Select, Text } from '@mantine/core';
import { type ReactNode, useEffect, useState } from 'react';
import { ExternalLink, Plus, RotateCcw, Trash } from '../icons';
import { api, session, useApi } from '../api';
import { Confirm, type ConfirmState, EmptyBlock, ErrorBlock, Page, notify, useGo } from '../ui';
import { Loading } from '../ui/Loading';
import { PageTabs, type TabItem, TabPanel, goToTab, useTab } from '../ui/PageTabs';
import { Stat, StatRow, short } from '../ui/Stat';
import { ADMIN_ONLY, type AgentLimit, LIMITS, type LimitKey, ORG_PATH, type OrgGuardrails, overCeiling } from './guardrails/org';

interface Figure { key: string; label: string; used: number | null; limit: number | null; at_limit: string }
interface Usage { plan: string; stats: Figure[]; owner: boolean; owner_name: string | null }
type Draft = { limits: Record<LimitKey, number | null>; agents: [string, AgentLimit][] };

const draftOf = (data: OrgGuardrails): Draft => ({ limits: { ...data.limits }, agents: Object.entries(data.agents) });
const inForce = (own: number | null | undefined, plan: number | null) => own ?? plan;
const figure = (n: number | null | undefined) => (n == null ? 'No limit' : short(n));
const num = (v: string | number) => (v === '' ? null : Number(v));
const placeholderOf = (n: number | null) => (n == null ? 'No limit' : n.toLocaleString());
const TABS: TabItem[] = [{ value: 'overview', label: 'Overview' }, { value: 'edit', label: 'Edit' }, { value: 'agents', label: 'Agents' }];
const USAGE_TAB: TabItem = { value: 'usage', label: 'Usage' };

// Request limits on one page: what is in force, the form, single agents, and what today used
export default function Limits({ id }: { id?: string }) {
  const view = useApi<OrgGuardrails>(ORG_PATH);
  const usage = useApi<Usage>('/admin/console/usage');
  const go = useGo();
  useEffect(() => { if (id === 'edit') goToTab(go, 'limits', 'edit'); }, [id, go]);  // the old address of the form
  const tabs = usage.data?.stats.length ? [...TABS, USAGE_TAB] : TABS;
  const [tab, setTab] = useTab(tabs);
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
  return <LimitsPage data={view.data} usage={usage.data} tabs={tabs} tab={tab} setTab={setTab} onSaved={view.reload} />;
}

function LimitsPage({ data, usage, tabs, tab, setTab, onSaved }: {
  data: OrgGuardrails; usage?: Usage; tabs: TabItem[]; tab: string; setTab: (tab: string | null) => void; onSaved: () => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(data));
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const saved = JSON.stringify(draftOf(data));
  const dirty = JSON.stringify(draft) !== saved;
  // A live refresh fills the form again only while nothing is being edited
  // oxlint-disable-next-line react/exhaustive-deps
  useEffect(() => { if (!dirty) setDraft(draftOf(data)); }, [saved]);
  const caps = data.ceilings;
  const edit = data.can_edit;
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
  const custom = LIMITS.filter((l) => data.limits[l.key] != null).length;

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
  const bar = edit && (tab === 'edit' || tab === 'agents') && (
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
        <Button variant="default" disabled={saving || !dirty} onClick={() => setDraft(draftOf(data))}>Discard</Button>
        <Button type="submit" loading={saving} disabled={!dirty || errors.length > 0}>Save</Button>
      </Group>
    </div>
  );

  return (
    <Page title="Request Limits" description="How much your agents may ask for."
      tabs={<PageTabs id="limits" tabs={tabs} value={tab} onChange={setTab} />}>
      <TabPanel id="limits" value={tab}>
        <form className="limits-page" onSubmit={(e) => { e.preventDefault(); void save(); }} aria-label="Request limits">
          {tab === 'overview' && (
            <>
              <div className="limit-summary">
                <Text size="sm"><Text span c="dimmed">Plan </Text><b>{usage?.plan ?? data.plan ?? 'Current'}</b></Text>
                <Text size="sm" c="dimmed">{custom === 0 ? 'All limits from your plan' : `${custom} of ${LIMITS.length} limits set by you`}</Text>
                <Upgrade usage={usage} />
              </div>
              <div className="limit-grid">
                {LIMITS.map((l) => <LimitStat key={l.key} label={l.label} own={data.limits[l.key]} plan={caps[l.key]} />)}
                <Stat label="Agents with own limits" used={String(Object.keys(data.agents).length)}
                  extra={<span className="limit-caption"><span>{Object.keys(data.agents).length ? 'See Agents' : 'None yet'}</span></span>} />
              </div>
              <Text size="sm" c="dimmed">At a limit, calls are refused until the minute or the day is over.</Text>
            </>
          )}
          {tab === 'edit' && (
            <>
              <Text size="sm" c="dimmed">{edit ? 'Leave a field empty to use the plan value.' : ADMIN_ONLY}</Text>
              <section className="gr-card" aria-label="Your organization">
                {LIMITS.map((l) => (
                  <LimitRow key={l.key} id={`limit-${l.key}`} label={l.label} help={l.hint} value={draft.limits[l.key]} plan={caps[l.key]}
                    fallback={caps[l.key]} disabled={!edit} error={check(l.key, draft.limits[l.key])} onChange={(v) => setLimit(l.key, v)} />
                ))}
              </section>
            </>
          )}
          {tab === 'agents' && (
            <>
              {!edit && <Text size="sm" c="dimmed">{ADMIN_ONLY}</Text>}
              <section className="gr-card" aria-label="Single agents">
                <header className="gr-head">
                  <div>
                    <h2>Single agents<span>{draft.agents.length}</span></h2>
                    <p>Give one agent its own limits.</p>
                  </div>
                  {edit && (
                    <Group gap={8}>
                      <Button variant="default" leftSection={<Plus size={13} />} disabled={unused.length === 0}
                        onClick={() => setDraft({ ...draft, agents: [...draft.agents, [unused[0] ?? '', {}]] })}>Add agent</Button>
                    </Group>
                  )}
                </header>
                {draft.agents.length === 0 && (
                  <Text size="sm" c="dimmed" px={20} py={16}>{data.agent_choices.length ? 'No agent has its own limits.' : 'Connect an agent first.'}</Text>
                )}
                {draft.agents.map(([name, own], index) => (
                  <div key={index} className="limit-agent-edit">
                    <Group justify="space-between" gap="sm" className="limit-agent-head">
                      <Select aria-label="Agent" data={[...(name ? [name] : []), ...unused]} value={name || null} placeholder="Pick an agent"
                        allowDeselect={false} w={260} disabled={!edit} onChange={(v) => setAgent(index, [v ?? '', own])} />
                      {edit && (
                        <ActionIcon variant="subtle" color="gray" size="lg" aria-label={`Remove limits for ${name || 'this agent'}`}
                          onClick={() => setDraft({ ...draft, agents: draft.agents.filter((_, i) => i !== index) })}>
                          <Trash size={14} />
                        </ActionIcon>
                      )}
                    </Group>
                    <LimitRow id={`agent-${index}-rpm`} label="Requests per minute" value={own.requests_per_minute}
                      plan={caps.agent_requests_per_minute} fallback={agentDefault('agent_requests_per_minute')} disabled={!edit}
                      error={check('agent_requests_per_minute', own.requests_per_minute)}
                      onChange={(v) => setAgent(index, [name, { ...own, requests_per_minute: v }])} />
                    <LimitRow id={`agent-${index}-tokens`} label="Tokens per day" value={own.tokens_per_day}
                      plan={caps.agent_tokens_per_day} fallback={agentDefault('agent_tokens_per_day')} disabled={!edit}
                      error={check('agent_tokens_per_day', own.tokens_per_day)}
                      onChange={(v) => setAgent(index, [name, { ...own, tokens_per_day: v }])} />
                  </div>
                ))}
              </section>
            </>
          )}
          {tab === 'usage' && usage && <UsageRows usage={usage} data={data} />}
          {bar}
        </form>
      </TabPanel>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

function Upgrade({ usage }: { usage?: Usage }) {
  const url = session.claims().billing_url;
  if (!usage) return null;
  if (usage.owner && url) return <Anchor href={url} size="sm" fw={600}>Upgrade plan <ExternalLink size={12} /></Anchor>;
  if (usage.owner) return null;
  return <Text size="sm" c="dimmed">Ask {usage.owner_name ?? 'the owner'} to upgrade.</Text>;
}

// One figure: the limit in force large, where it comes from beneath, and the plan only when it differs
function LimitStat({ label, own, plan }: { label: string; own: number | null | undefined; plan: number | null }) {
  return (
    <Stat label={label} used={figure(inForce(own, plan))} extra={
      <span className="limit-caption">
        <span>{own != null ? 'Set by you' : 'From your plan'}</span>
        {own != null && own !== plan && <span>{plan == null ? 'Plan has no limit' : `Plan allows ${short(plan)}`}</span>}
      </span>
    } />
  );
}

// Today's use against the limit in force, for the limits that are counted
function UsageRows({ usage, data }: { usage: Usage; data: OrgGuardrails }) {
  const own: Record<string, number | null> = { searches_per_day: data.limits.searches_per_day, requests_per_minute: data.limits.requests_per_minute };
  const rows = usage.stats.filter((f) => ['searches_per_day', 'context_tokens_per_day', 'requests_per_minute'].includes(f.key) && f.used !== null);
  if (!rows.length) return <Text size="sm" c="dimmed">Nothing used today yet.</Text>;
  return (
    <section className="gr-card" aria-label="Usage today">
      <div className="gr-body">
        {rows.map((f) => (
          <div key={f.key} className="limit-usage">
            <StatRow label={f.label} used={f.used ?? 0} cap={inForce(own[f.key], f.limit)} unlimited={inForce(own[f.key], f.limit) == null} />
            <Text size="xs" c="dimmed">{f.at_limit}</Text>
          </div>
        ))}
      </div>
    </section>
  );
}

// One row of the form: what it is | the number | what the plan allows, in fixed columns
function LimitRow({ id, label, help, value, plan, fallback, disabled, error, onChange }: {
  id: string; label: ReactNode; help?: string; value: number | null | undefined; plan: number | null; fallback: number | null;
  disabled: boolean; error?: string; onChange: (value: number | null) => void;
}) {
  const described = [help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="limit-row">
      <div className="limit-label">
        <label htmlFor={id}>{label}</label>
        {help && <p id={`${id}-help`}>{help}</p>}
      </div>
      <div className="limit-input">
        <NumberInput id={id} hideControls min={1} allowDecimal={false} allowNegative={false} thousandSeparator disabled={disabled}
          placeholder={placeholderOf(fallback)} value={value ?? ''} error={!!error} aria-describedby={described}
          aria-invalid={!!error} onChange={(v) => onChange(num(v))} />
        {error && <span id={`${id}-error`} className="limit-error">{error}</span>}
      </div>
      <span className="limit-plan">{plan == null ? 'No plan limit' : `Plan allows ${plan.toLocaleString()}`}</span>
    </div>
  );
}
