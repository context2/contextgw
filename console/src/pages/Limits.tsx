// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Anchor, Button, Group, NumberInput, Select, Text } from '@mantine/core';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ExternalLink, Plus, RotateCcw, Trash } from '../icons';
import { api, session, useApi } from '../api';
import { Confirm, type ConfirmState, EmptyBlock, ErrorBlock, Page, Section, notify, toast, useGo } from '../ui';
import { Loading } from '../ui/Loading';
import { PageTabs, type TabItem, TabPanel, goToTab, useTab } from '../ui/PageTabs';
import { StatRow } from '../ui/Stat';
import { ADMIN_ONLY, type AgentLimit, LIMITS, type LimitKey, ORG_PATH, type OrgGuardrails, overCeiling } from './guardrails/org';

interface Figure { key: string; label: string; used: number | null; limit: number | null; at_limit: string }
interface Usage { plan: string; stats: Figure[]; owner: boolean; owner_name: string | null }
type Draft = { limits: Record<LimitKey, number | null>; agents: [string, AgentLimit][] };

const payloadOf = (d: Draft) => JSON.stringify({ limits: d.limits, agents: Object.fromEntries(d.agents.filter(([name]) => name)) });
const draftOf = (data: OrgGuardrails): Draft => ({ limits: { ...data.limits }, agents: Object.entries(data.agents) });
const inForce = (own: number | null | undefined, plan: number | null) => own ?? plan;
const num = (v: string | number) => (v === '' ? null : Number(v));
const placeholderOf = (n: number | null) => (n == null ? 'No limit' : n.toLocaleString());
const TABS: TabItem[] = [{ value: 'limits', label: 'Limits' }, { value: 'agents', label: 'Agents' }];
const USAGE_TAB: TabItem = { value: 'usage', label: 'Usage' };

// Request limits on one page: what is in force, the form, single agents, and what today used
export default function Limits({ id }: { id?: string }) {
  const view = useApi<OrgGuardrails>(ORG_PATH);
  const usage = useApi<Usage>('/admin/console/usage');
  const go = useGo();
  useEffect(() => { if (id) goToTab(go, 'limits', 'limits'); }, [id, go]);  // the old address of the form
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

  const invalid = LIMITS.some((l) => overCeiling(draft.limits[l.key], caps[l.key])) || draft.agents.some(([, own]) =>
    overCeiling(own.requests_per_minute, caps.agent_requests_per_minute) || overCeiling(own.tokens_per_day, caps.agent_tokens_per_day));
  const changed = payloadOf(draft) !== payloadOf(draftOf(data));
  // Each change is saved a moment after the last keystroke; a value over the plan waits until it is fixed
  const sent = useRef('');  // what was last sent, so a change that failed is not sent again until it changes
  const save = async () => {
    sent.current = payloadOf(draft);
    setSaving(true);
    try {
      await api(`${ORG_PATH}/limits`, 'PUT', { ...draft.limits, agents: Object.fromEntries(draft.agents.filter(([name]) => name)) });
      onSaved();
    } catch (e) {
      toast('error', (e as Error).message);
    }
    setSaving(false);
  };
  const saveNow = useRef(save);
  saveNow.current = save;
  const sending = payloadOf(draft);
  useEffect(() => {
    if (!edit || !changed || invalid || saving || sending === sent.current) return;
    const timer = window.setTimeout(() => void saveNow.current(), 700);
    return () => window.clearTimeout(timer);
  }, [edit, changed, invalid, saving, sending, saved]);
  const reset = async () => {
    const done = await notify(api<OrgGuardrails>(`${ORG_PATH}/reset`, 'POST', { part: 'limits' }), 'Request limits reset');
    if (done !== undefined) { setDraft(draftOf(done)); onSaved(); }
  };
  const resetAction = edit && data.custom.limits && (
    <Button variant="subtle" color="gray" leftSection={<RotateCcw size={13} />} disabled={saving} onClick={() => setConfirm({
      title: 'Reset to plan values?', label: 'Reset', run: reset, body: 'Your own limits go away. Your plan limits stay.',
    })}>Reset to plan values</Button>
  );

  const plan = usage?.plan ?? data.plan ?? 'Current';
  const origin = custom === 0 ? 'all limits from your plan' : `${custom} of ${LIMITS.length} set by you`;

  return (
    <Page title="Request Limits" description="How much your agents may ask for."
      tabs={<PageTabs id="limits" tabs={tabs} value={tab} onChange={setTab} />}>
      <TabPanel id="limits" value={tab}>
        <form className="limits-page" onSubmit={(e) => e.preventDefault()} aria-label="Request limits">
          {tab === 'limits' && (
            <Section title="Limits" description={`Plan ${plan}, ${origin}.`} actions={<Group gap="md">{resetAction}<Upgrade usage={usage} /></Group>}>
              {LIMITS.map((l) => (
                <LimitRow key={l.key} id={`limit-${l.key}`} label={l.label} help={l.hint} value={draft.limits[l.key]} plan={caps[l.key]}
                  fallback={caps[l.key]} disabled={!edit} error={check(l.key, draft.limits[l.key])} onChange={(v) => setLimit(l.key, v)} />
              ))}
              <Text size="sm" c="dimmed" className="limit-note">
                {edit ? 'Changes save by themselves. Leave a field empty to use the plan value. ' : `${ADMIN_ONLY} `}At a limit, calls are refused until the minute or the day is over.
              </Text>
            </Section>
          )}
          {tab === 'agents' && (
            <Section title="Single agents" description="Give one agent its own limits." actions={edit && (
              <Button variant="default" leftSection={<Plus size={13} />} disabled={unused.length === 0}
                onClick={() => setDraft({ ...draft, agents: [...draft.agents, [unused[0] ?? '', {}]] })}>Add agent</Button>
            )}>
              {!edit && <Text size="sm" c="dimmed" className="limit-note">{ADMIN_ONLY}</Text>}
              {draft.agents.length === 0 && (
                <Text size="sm" c="dimmed" className="limit-note">{data.agent_choices.length ? 'No agent has its own limits.' : 'Connect an agent first.'}</Text>
              )}
              {draft.agents.length > 0 && (
                <div className="agent-table-wrap">
                  <table className="agent-table">
                    <thead>
                      <tr>
                        <th scope="col">Agent</th>
                        <th scope="col">Requests per minute<small>{caps.agent_requests_per_minute == null ? 'No plan limit' : `Plan allows ${caps.agent_requests_per_minute.toLocaleString()}`}</small></th>
                        <th scope="col">Tokens per day<small>{caps.agent_tokens_per_day == null ? 'No plan limit' : `Plan allows ${caps.agent_tokens_per_day.toLocaleString()}`}</small></th>
                        <th scope="col"><span className="sr-only">Remove</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {draft.agents.map(([name, own], index) => (
                        <tr key={index}>
                          <th scope="row">
                            {name
                              ? <Text size="sm" fw={600}>{name}</Text>
                              : <Select aria-label="Agent" data={unused} value={null} placeholder="Pick an agent" allowDeselect={false} w={200}
                                  disabled={!edit} onChange={(v) => setAgent(index, [v ?? '', own])} />}
                          </th>
                          <td>
                            <AgentCell label={`${name || 'Agent'} requests per minute`} value={own.requests_per_minute} disabled={!edit || !name}
                              fallback={agentDefault('agent_requests_per_minute')} error={check('agent_requests_per_minute', own.requests_per_minute)}
                              onChange={(v) => setAgent(index, [name, { ...own, requests_per_minute: v }])} />
                          </td>
                          <td>
                            <AgentCell label={`${name || 'Agent'} tokens per day`} value={own.tokens_per_day} disabled={!edit || !name}
                              fallback={agentDefault('agent_tokens_per_day')} error={check('agent_tokens_per_day', own.tokens_per_day)}
                              onChange={(v) => setAgent(index, [name, { ...own, tokens_per_day: v }])} />
                          </td>
                          <td className="agent-remove">
                            {edit && (
                              <ActionIcon variant="subtle" color="gray" size="lg" aria-label={`Remove limits for ${name || 'this agent'}`}
                                onClick={() => setDraft({ ...draft, agents: draft.agents.filter((_, i) => i !== index) })}>
                                <Trash size={14} />
                              </ActionIcon>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>
          )}
          {tab === 'usage' && usage && (
            <Section title="Today" description="Use so far against each limit.">
              <UsageRows usage={usage} data={data} />
            </Section>
          )}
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

// Today's use against the limit in force, for the limits that are counted
function UsageRows({ usage, data }: { usage: Usage; data: OrgGuardrails }) {
  const own: Record<string, number | null> = { searches_per_day: data.limits.searches_per_day, requests_per_minute: data.limits.requests_per_minute };
  const rows = usage.stats.filter((f) => ['searches_per_day', 'context_tokens_per_day', 'requests_per_minute'].includes(f.key) && f.used !== null);
  if (!rows.length) return <Text size="sm" c="dimmed">Nothing used today yet.</Text>;
  return (
    <div aria-label="Usage today">
      {rows.map((f) => (
        <div key={f.key} className="limit-usage">
          <StatRow label={f.label} used={f.used ?? 0} cap={inForce(own[f.key], f.limit)} unlimited={inForce(own[f.key], f.limit) == null} />
          <Text size="xs" c="dimmed">{f.at_limit}</Text>
        </div>
      ))}
    </div>
  );
}

// One number in the agents table: right aligned, the value in force as its placeholder, a problem beneath it
function AgentCell({ label, value, fallback, disabled, error, onChange }: {
  label: string; value: number | null | undefined; fallback: number | null; disabled: boolean; error?: string; onChange: (value: number | null) => void;
}) {
  return (
    <div className="agent-cell">
      <NumberInput aria-label={label} hideControls min={1} allowDecimal={false} allowNegative={false} thousandSeparator disabled={disabled}
        placeholder={placeholderOf(fallback)} value={value ?? ''} error={!!error} aria-invalid={!!error} onChange={(v) => onChange(num(v))} />
      {error && <span className="limit-error">{error}</span>}
    </div>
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
