// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Group, NumberInput, Text } from '../ui/kit';
import { AutosaveStatus } from '../ui/FormRows';
import { Inline, SettingGroup, SettingRow } from '../ui/SettingRow';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { ExternalLink, RotateCcw } from '../icons';
import { api, session, useApi } from '../api';
import { Confirm, type ConfirmState, EmptyBlock, ErrorBlock, Page, Section, notify, toast } from '../ui';
import { Loading } from '../ui/Loading';
import { PageTabs, TabPanel, type TabItem, useTab } from '../ui/PageTabs';
import { LimitBadge } from '../ui/Stat';
import { StackedBars } from '../ui/charts';
import { ADMIN_ONLY, type AgentLimit, LIMITS, type LimitKey, ORG_PATH, type OrgGuardrails, overCeiling } from './guardrails/org';

interface Figure { key: string; label: string; used: number | null; limit: number | null; at_limit: string }
interface Month { since: string; days: ({ day: string } & Record<'requests' | 'searches' | 'context_tokens' | 'intelligence_calls', number>)[]; totals: Record<'requests' | 'searches' | 'context_tokens' | 'intelligence_calls', number> }
interface Usage { plan: string; stats: Figure[]; owner: boolean; owner_name: string | null; intelligence?: boolean; month?: Month }
type Draft = { limits: Record<LimitKey, number | null>; agents: [string, AgentLimit][] };

const payloadOf = (d: Draft) => JSON.stringify({ limits: d.limits, agents: Object.fromEntries(d.agents.filter(([name]) => name)) });
const draftOf = (data: OrgGuardrails): Draft => ({ limits: { ...data.limits }, agents: Object.entries(data.agents) });
const inForce = (own: number | null | undefined, plan: number | null) => own ?? plan;
const num = (v: string | number) => (v === '' ? null : Number(v));
const placeholderOf = (n: number | null) => (n == null ? 'No limit' : n.toLocaleString());
// The unit each number is counted in, shown inside its field
const UNIT: Record<string, string> = {
  requests_per_minute: 'per min', agent_requests_per_minute: 'per min', agent_tokens_per_day: 'tokens', tokens_per_response: 'tokens', searches_per_day: 'per day',
};

const TABS_ID = 'limits-tabs';

// An organization's own request limits and its use today, under their own page
export default function Limits() {
  const view = useApi<OrgGuardrails>(ORG_PATH);
  const usage = useApi<Usage>('/admin/console/usage');
  const list: TabItem[] = [{ value: 'limits', label: 'Limits' }, ...(usage.data?.stats.length ? [{ value: 'usage', label: 'Usage' }] : [])];
  const [tab, setTab] = useTab(list, 'limits');
  const tabs = <PageTabs id={TABS_ID} tabs={list} value={tab} onChange={setTab} />;
  if (view.error) return <Page title="Request Limits" tabs={tabs}><ErrorBlock error={view.error} onRetry={view.reload} /></Page>;
  if (!view.data) return <Page title="Request Limits" tabs={tabs}><Loading /></Page>;
  if (!view.data.enabled) {
    return <Page title="Request Limits"><EmptyBlock art="limits" title="Not available" description="Request limits apply to organizations on a plan." /></Page>;
  }
  return <LimitsPage data={view.data} usage={usage.data} tabs={tabs} tab={tab} onSaved={view.reload} />;
}

export type { Usage };

export function LimitsPage({ data, usage, tabs, tab, onSaved }: {
  data: OrgGuardrails; usage?: Usage; tabs: ReactNode; tab: string; onSaved: () => void;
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
      <LimitRow key={key} id={`limit-${key}`} label={l.label} help={l.hint} unit={UNIT[key]} value={draft.limits[key]}
        plan={caps[key]} disabled={!edit} error={check(key, draft.limits[key])} onChange={(v) => setLimit(key, v)} />
    );
  };

  return (
    <Page title="Request Limits" description="How much your agents may ask for." tabs={tabs}>
      <TabPanel id={TABS_ID} value={tab}>
        {tab === 'limits' && (
          <Section title="Limits" description={edit ? 'Changes save by themselves. Empty fields use the plan value.' : ADMIN_ONLY}
            actions={<Group gap="sm">{edit && <AutosaveStatus saving={saving} savedAt={savedAt} error={failed} />}{resetAction}<Upgrade usage={usage} /></Group>}>
            <SettingGroup title="Requests">{row('requests_per_minute')}{row('agent_requests_per_minute')}</SettingGroup>
            <SettingGroup title="Content">{row('agent_tokens_per_day')}{row('tokens_per_response')}</SettingGroup>
            <SettingGroup title="Searches">{row('searches_per_day')}</SettingGroup>
          </Section>
        )}
        {tab === 'usage' && usage && (
          <>
            <Section title="Usage Today" description="Use so far against each limit.">
              <UsageRows usage={usage} data={data} />
            </Section>
            {usage.month && <MonthUsage month={usage.month} intelligence={!!usage.intelligence} />}
          </>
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

const MONTH_ROWS: { key: keyof Month['totals']; label: string; unit: string }[] = [
  { key: 'requests', label: 'Requests', unit: 'requests' },
  { key: 'searches', label: 'Searches', unit: 'searches' },
  { key: 'context_tokens', label: 'Tokens', unit: 'tokens' },
  { key: 'intelligence_calls', label: 'Intelligence calls', unit: 'calls' },
];

// The month so far: each total, then requests day by day
function MonthUsage({ month, intelligence }: { month: Month; intelligence: boolean }) {
  const name = new Date(`${month.since}T00:00:00`).toLocaleString(undefined, { month: 'long', year: 'numeric' });
  const rows = MONTH_ROWS.filter((r) => r.key !== 'intelligence_calls' || intelligence);
  const buckets = month.days.map((d) => ({ label: new Date(`${d.day}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }), tick: String(Number(d.day.slice(8))), values: [d.requests] }));
  return (
    <Section title="This Month" description={`${name} so far.`}>
      <SettingGroup>
        {rows.map((r) => (
          <SettingRow key={r.key} title={r.label} controlWidth="minmax(160px, 240px)">
            <Text size="sm" className="tabular">{month.totals[r.key].toLocaleString()} {r.unit}</Text>
          </SettingRow>
        ))}
      </SettingGroup>
      <StackedBars title="Requests each day this month" unit="Requests" buckets={buckets} series={[{ name: 'Requests', color: '--contextgw-chart-1' }]} height={200} />
    </Section>
  );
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
          <SettingRow key={f.key} title={f.label} description={f.at_limit} controlWidth="minmax(240px, 360px)">
            <Inline>
              <LimitBadge used={f.used ?? 0} cap={cap} />
              <Text size="sm" className="tabular">{(f.used ?? 0).toLocaleString()} of {cap == null ? 'unlimited' : cap.toLocaleString()}</Text>
            </Inline>
          </SettingRow>
        );
      })}
    </SettingGroup>
  );
}

// One row of the form: what it is and the number; an empty field shows what the plan allows
function LimitRow({ id, label, help, unit, value, plan, disabled, error, onChange }: {
  id: string; label: ReactNode; help?: string; unit?: string; value: number | null | undefined; plan: number | null;
  disabled: boolean; error?: string; onChange: (value: number | null) => void;
}) {
  return (
    <SettingRow title={label} description={help} htmlFor={id} controlWidth="minmax(240px, 360px)">
      <NumberInput id={id} min={1} disabled={disabled} suffix={unit} placeholder={placeholderOf(plan)} value={value ?? ''}
        error={error || undefined} onChange={(v) => onChange(num(v))} />
    </SettingRow>
  );
}
