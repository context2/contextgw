// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, NumberInput, Text } from '../ui/kit';
import { AutosaveStatus } from '../ui/FormRows';
import { Inline, MetaChip, SettingGroup, SettingRow } from '../ui/SettingRow';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ExternalLink, RotateCcw } from '../icons';
import { api, session, useApi } from '../api';
import { Confirm, type ConfirmState, EmptyBlock, ErrorBlock, Page, Section, notify, toast, useGo } from '../ui';
import { Loading } from '../ui/Loading';
import { PageTabs, type TabItem, TabPanel, goToTab, useTab } from '../ui/PageTabs';
import { LimitBadge } from '../ui/Stat';
import { ADMIN_ONLY, type AgentLimit, LIMITS, type LimitKey, ORG_PATH, type OrgGuardrails, overCeiling } from './guardrails/org';

interface Figure { key: string; label: string; used: number | null; limit: number | null; at_limit: string }
interface Usage { plan: string; stats: Figure[]; owner: boolean; owner_name: string | null }
type Draft = { limits: Record<LimitKey, number | null>; agents: [string, AgentLimit][] };

const payloadOf = (d: Draft) => JSON.stringify({ limits: d.limits, agents: Object.fromEntries(d.agents.filter(([name]) => name)) });
const draftOf = (data: OrgGuardrails): Draft => ({ limits: { ...data.limits }, agents: Object.entries(data.agents) });
const inForce = (own: number | null | undefined, plan: number | null) => own ?? plan;
const num = (v: string | number) => (v === '' ? null : Number(v));
const placeholderOf = (n: number | null) => (n == null ? 'No limit' : n.toLocaleString());
const TABS: TabItem[] = [{ value: 'limits', label: 'Limits' }];
const USAGE_TAB: TabItem = { value: 'usage', label: 'Usage' };
// The unit each number is counted in, shown inside its field
const UNIT: Record<string, string> = {
  requests_per_minute: 'per min', agent_requests_per_minute: 'per min', agent_tokens_per_day: 'tokens', tokens_per_response: 'tokens', searches_per_day: 'per day',
};

// Request limits on one page: the form that saves by itself, and what today used
export default function Limits({ id }: { id?: string }) {
  const view = useApi<OrgGuardrails>(ORG_PATH);
  const usage = useApi<Usage>('/admin/console/usage');
  const go = useGo();
  useEffect(() => { if (id) goToTab(go, 'limits', 'limits'); }, [id, go]);  // the old address of the form
  const tabs = usage.data?.stats.length ? [...TABS, USAGE_TAB] : TABS;
  const [tab, setTab] = useTab(tabs);
  if (view.error) return <Page title="Request limits"><ErrorBlock error={view.error} onRetry={view.reload} /></Page>;
  if (!view.data) return <Page title="Request limits"><Loading /></Page>;
  if (!view.data.enabled) {
    return (
      <Page title="Request limits">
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
  const [savedAt, setSavedAt] = useState(0);
  const [failed, setFailed] = useState(false);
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

  const invalid = LIMITS.some((l) => overCeiling(draft.limits[l.key], caps[l.key]));
  const changed = payloadOf(draft) !== payloadOf(draftOf(data));
  // Each change is saved a moment after the last keystroke; a value over the plan waits until it is fixed
  const sent = useRef('');  // what was last sent, so a change that failed is not sent again until it changes
  const save = async () => {
    sent.current = payloadOf(draft);
    setSaving(true);
    try {
      await api(`${ORG_PATH}/limits`, 'PUT', { ...draft.limits, agents: Object.fromEntries(draft.agents.filter(([name]) => name)) });
      onSaved();
      setFailed(false);
      setSavedAt(Date.now());
    } catch (e) {
      setFailed(true);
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
    <Button variant="subtle" leftSection={<RotateCcw size={14} />} disabled={saving} onClick={() => setConfirm({
      title: 'Reset to plan values?', label: 'Reset', run: reset, body: 'Your own limits go away. Your plan limits stay.',
    })}>Reset to plan values</Button>
  );

  const row = (key: LimitKey) => {
    const l = LIMITS.find((x) => x.key === key)!;
    return (
      <LimitRow key={key} id={`limit-${key}`} label={l.label} help={l.hint} unit={UNIT[key]} per={l.unit.replace(/^an? /, 'per ')} value={draft.limits[key]}
        plan={caps[key]} disabled={!edit} error={check(key, draft.limits[key])} onChange={(v) => setLimit(key, v)} />
    );
  };

  return (
    <Page title="Request limits" description="How much your agents may ask for."
      tabs={tabs.length > 1 ? <PageTabs id="limits" tabs={tabs} value={tab} onChange={setTab} /> : undefined}>
      <TabPanel id="limits" value={tab}>
        {tab === 'limits' && (
          <Section title="Limits" description={edit ? 'Changes save by themselves. Empty fields use the plan value.' : ADMIN_ONLY}
            actions={<Group gap="sm">{edit && <AutosaveStatus saving={saving} savedAt={savedAt} error={failed} />}{resetAction}<Upgrade usage={usage} /></Group>}>
            <SettingGroup title="Requests">{row('requests_per_minute')}{row('agent_requests_per_minute')}</SettingGroup>
            <SettingGroup title="Content">{row('agent_tokens_per_day')}{row('tokens_per_response')}</SettingGroup>
            <SettingGroup title="Searches">{row('searches_per_day')}</SettingGroup>
          </Section>
        )}
        {tab === 'usage' && usage && (
          <Section title="Today" description="Use so far against each limit.">
            <UsageRows usage={usage} data={data} />
          </Section>
        )}
      </TabPanel>
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

function Upgrade({ usage }: { usage?: Usage }) {
  const url = session.claims().billing_url;
  if (!usage) return null;
  if (usage.owner && url) return <Button component="a" href={url} variant="default" rightSection={<ExternalLink size={14} />}>Upgrade plan</Button>;
  if (usage.owner) return null;
  return <Text size="sm" c="dimmed">Ask {usage.owner_name ?? 'the owner'} to upgrade.</Text>;
}

// Today's use against the limit in force, for the limits that are counted, as rows of figures
function UsageRows({ usage, data }: { usage: Usage; data: OrgGuardrails }) {
  const own: Record<string, number | null> = { searches_per_day: data.limits.searches_per_day, requests_per_minute: data.limits.requests_per_minute };
  const rows = usage.stats.filter((f) => ['searches_per_day', 'context_tokens_per_day', 'requests_per_minute'].includes(f.key) && f.used !== null);
  if (!rows.length) return <Text size="sm" c="dimmed">Nothing used today yet.</Text>;
  return (
    <SettingGroup>
      {rows.map((f) => {
        const cap = inForce(own[f.key], f.limit);
        return (
          <SettingRow key={f.key} title={f.label} description={f.at_limit} controlWidth="minmax(160px, 220px)" metaWidth={110}
            meta={<LimitBadge used={f.used ?? 0} cap={cap} />}>
            <Inline><Text size="sm" className="tabular">{(f.used ?? 0).toLocaleString()} of {cap == null ? 'unlimited' : cap.toLocaleString()}</Text></Inline>
          </SettingRow>
        );
      })}
    </SettingGroup>
  );
}

// One row of the form: what it is, the number, and what the plan allows as a chip beside it
function LimitRow({ id, label, help, unit, per, value, plan, disabled, error, onChange }: {
  id: string; label: ReactNode; help?: string; unit?: string; per: string; value: number | null | undefined; plan: number | null;
  disabled: boolean; error?: string; onChange: (value: number | null) => void;
}) {
  const custom = value != null && value !== plan;
  return (
    <SettingRow title={label} description={help} htmlFor={id} metaWidth={172} controlWidth="minmax(160px, 220px)" meta={(
      <>
        <MetaChip label={plan == null ? 'Plan: none' : `Plan: ${plan.toLocaleString()}`}
          tip={plan == null ? 'Your plan sets no limit here' : `Your plan allows up to ${plan.toLocaleString()} ${per}`} />
        {custom && <MetaChip label="Custom" />}
      </>
    )}>
      <NumberInput id={id} min={1} disabled={disabled} suffix={unit} placeholder={placeholderOf(plan)} value={value ?? ''}
        error={error || undefined} onChange={(v) => onChange(num(v))} />
    </SettingRow>
  );
}
