// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, DirtyActions, Group, NumberInput, Switch, Text } from '../ui/kit';
import { CheckList, CheckRow } from '../ui/CheckRows';
import { type ReactNode, useState } from 'react';
import { api, useApi } from '../api';
import { type Column, DataTable, EmptyBlock, ErrorBlock, ListShell, Page, Quiet, RowCaret, Section, Summary, notify, useGo, useListing } from '../ui';
import { DOCS_URL } from '../ui/context';
import { StackedBars } from '../ui/charts';
import { Filter } from '../ui/Filter';
import { Loading } from '../ui/Loading';
import { NameAvatar } from '../ui/NameAvatar';
import { PageTabs, type TabItem, useTab } from '../ui/PageTabs';
import { stamp } from '../ui/stamp';
import { StatusBadge, type Tone } from '../ui/status';

interface Usage {
  decisions: number; fallback_rate: number; error_rate: number; low_confidence: number;
  latency_ms: { p50: number; p95: number; p99: number };
  confidence: Record<string, number>;
  by_agent: Record<string, { decisions: number; tokens: number; fallbacks: number; cost_usd: number }>;
  by_type: Record<string, { decisions: number; latency_p95_ms: number }>;
  accuracy: Record<string, { reviewed: number; approved: number; accuracy: number }>;
}
interface Decision {
  decision_id: string; decision_type: string; agent: string; provider: string; at: string; fallback: boolean;
  latency_ms: number; result: { selected: unknown; confidence: number | null }; policy: { version: string; outcome: string };
}
interface Review { review_id: string; decision_type: string; subject: string; agent: string; status: string; at: string }
interface Policy { threshold: number; fallback: string; minimum_score: number; enabled: boolean }
interface Policies { enabled: boolean; provider: string | null; policy_version: string; features: Record<string, boolean>; policies: Record<string, Policy> }

const TABS: TabItem[] = ['Overview', 'Needs review', 'Decisions', 'Usage', 'Features', 'Policies']
  .map((label) => ({ value: label === 'Needs review' ? 'review' : label.toLowerCase(), label }));
const HOUR = 3_600_000;
const percent = (n: number) => `${(n * 100).toFixed(1)}%`;
const words = (name: string) => name.replace(/_/g, ' ');
const label = (name: string) => { const w = words(name); return w.charAt(0).toUpperCase() + w.slice(1); };
const money = (n: number) => `$${n.toFixed(2)}`;
const thousands = (n: number) => `${(n / 1000).toFixed(1)}K`;
const OUTCOME_TONE: Record<string, Tone> = { accepted: 'success', review: 'warning', fallback: 'danger' };
const who = (name: string) => <Group gap={8} wrap="nowrap"><NameAvatar kind="agent" name={name} size={22} /><Text size="sm">{name}</Text></Group>;
const FEATURES: Record<string, string> = {
  context_discovery: 'Route a question to the spaces that should answer it',
  document_classification: 'Suggest a kind, sensitivity and owner for each document',
  retrieval_scoring: 'Rate how relevant each passage is to the question',
  evidence_validation: 'Check that an answer is supported by its passages',
  agent_routing: 'Recommend which agent should handle a task',
  security_assessment: 'Flag bypass attempts and agents that ask too broadly',
  lifecycle: 'Recommend documents that are old, unused or superseded',
  federation: 'Choose which sources to search for a question',
  knowledge_gaps: 'Report searches that found nothing',
  contradictions: 'Find documents that disagree with each other',
  query_expansion: 'Suggest related terms for a question',
  content_budget: 'Pick the passages that fit a token budget',
  freshness: 'Rate how current a document is',
  source_trust: 'Rate how far each space can be trusted',
  tool_gate: 'Check a tool call before an agent makes it',
  guard_opinion: 'Add a second opinion beside the guardrails',
  judge: 'Score decisions with a judge',
  consistency: 'Check that repeated questions get the same answer',
  tuning: 'Suggest policy thresholds from past decisions',
  rerank: 'Re-rank search results by the provider rating',
  query_intent: 'Work out what a question is after and plan the search',
  memory_curation: 'Decide which memories to keep',
  personalization: 'Tailor results to the caller\'s own memories',
};

export default function IntelligencePage() {
  const go = useGo();
  const policies = useApi<Policies>('/intelligence/policies');
  const enabled = policies.data?.enabled ?? false;
  const usage = useApi<Usage>(enabled ? '/intelligence/usage' : null);
  const decisions = useApi<{ decisions: Decision[] }>(enabled ? '/intelligence/decisions?limit=200' : null);
  const reviews = useApi<{ reviews: Review[] }>(enabled ? '/intelligence/review?status=pending' : null);
  const [edits, setEdits] = useState<Record<string, number>>({});
  const [tab, setTab] = useTab(TABS);
  const [saving, setSaving] = useState(false);
  const [find, setFind] = useState('');
  const [findKind, setFindKind] = useState('');
  const [agentFilter, setAgentFilter] = useState<string[]>([]);
  const [kindFilter, setKindFilter] = useState<string[]>([]);
  const [outcomeFilter, setOutcomeFilter] = useState<string[]>([]);
  const [decAgents, setDecAgents] = useState<string[]>([]);
  const [decKinds, setDecKinds] = useState<string[]>([]);
  const [openDecisions, setOpenDecisions] = useState<Set<string>>(() => new Set());
  const toggleDecision = (d: Decision) => setOpenDecisions((now) => {
    const next = new Set(now);
    if (!next.delete(d.decision_id)) next.add(d.decision_id);
    return next;
  });
  const u = usage.data;
  const waiting = reviews.data?.reviews ?? [];
  const recent = decisions.data?.decisions ?? [];
  const none = !!u && u.decisions === 0;

  const pickedDecisions = recent.filter((d) => (outcomeFilter.length === 0 || outcomeFilter.includes(d.policy.outcome))
    && (decAgents.length === 0 || decAgents.includes(d.agent)) && (decKinds.length === 0 || decKinds.includes(d.decision_type)));
  const decisionList = useListing(pickedDecisions, {
    search: (d) => [d.decision_type, d.agent, String(d.result.selected ?? '')], sorts: { at: (d) => d.at, confidence: (d) => d.result.confidence ?? 0 }, sort: ['at', 'desc'],
  });
  const kindRows = Object.entries(u?.by_type ?? {}).sort((a, b) => b[1].decisions - a[1].decisions);
  const agentRows = Object.entries(u?.by_agent ?? {}).sort((a, b) => b[1].decisions - a[1].decisions);
  const q = find.trim().toLowerCase();
  const qk = findKind.trim().toLowerCase();
  const shownKinds = kindRows.filter(([name]) => (kindFilter.length === 0 || kindFilter.includes(name)) && (!qk || label(name).toLowerCase().includes(qk)));
  const shownAgents = agentRows.filter(([name]) => (agentFilter.length === 0 || agentFilter.includes(name)) && (!q || name.toLowerCase().includes(q)));
  const featureRows = Object.entries(policies.data?.features ?? {});
  const policyRows = Object.entries(policies.data?.policies ?? {});

  const timeline = (() => {  // the last 24 hours in hourly buckets, split by kind of decision: the four busiest, then Other
    const end = Math.ceil(Date.now() / HOUR) * HOUR;
    const start = end - 24 * HOUR;
    const within = recent.filter((d) => Date.parse(d.at) >= start && Date.parse(d.at) <= end);
    const counts = new Map<string, number>();
    within.forEach((d) => counts.set(d.decision_type, (counts.get(d.decision_type) ?? 0) + 1));
    const named = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4).map(([name]) => name).sort();  // by name, so a kind keeps its colour
    const names = counts.size > named.length ? [...named, 'Other'] : named;
    const buckets = Array.from({ length: 24 }, (_, i) => {
      const at = new Date(start + i * HOUR);
      const here = within.filter((d) => Math.min(23, Math.floor((Date.parse(d.at) - start) / HOUR)) === i);
      return {
        label: at.toLocaleString([], { weekday: 'short', hour: 'numeric' }), tick: at.toLocaleTimeString([], { hour: 'numeric' }),
        values: names.map((n) => here.filter((d) => (n === 'Other' ? !named.includes(d.decision_type) : d.decision_type === n)).length),
      };
    });
    return { buckets, series: names.map((name, i) => ({ name: name === 'Other' ? name : label(name), color: `--contextgw-chart-${i + 1}` })) };
  })();

  const changed = Object.entries(edits).filter(([name, value]) => value !== policies.data?.policies[name]?.threshold);
  const saveThresholds = async () => {
    setSaving(true);
    const done = await notify(api('/intelligence/policies', 'PUT', { policies: Object.fromEntries(changed.map(([name, threshold]) => [name, { threshold }])) }), 'Thresholds saved');
    setSaving(false);
    if (done === undefined) return;
    setEdits({});
    policies.refresh();
  };
  const toggle = async (name: string, on: boolean) => {
    const done = await notify(api('/intelligence/features', 'PUT', { features: { [name]: on } }), `${label(name)} ${on ? 'on' : 'off'}`);
    if (done !== undefined) policies.refresh();
  };
  const resolve = async (id: string, action: 'approve' | 'reject') => {
    const done = await notify(api('/intelligence/review', 'POST', { review_id: id, action }), action === 'approve' ? 'Approved' : 'Rejected');
    if (done === undefined) return;
    reviews.refresh();
    usage.refresh();
  };

  const decisionColumns: Column<Decision>[] = [
    { key: 'open', width: '5%', title: <span className="sr-only">Open</span>,
      render: (d) => <RowCaret rowKey={d.decision_id} name={label(d.decision_type)} open={openDecisions.has(d.decision_id)} onToggle={() => toggleDecision(d)} /> },
    { key: 'at', width: '18%', title: 'Time', sortable: true, render: (d) => <span style={{ whiteSpace: 'nowrap' }}>{stamp(d.at, 'local')}</span> },
    { key: 'outcome', width: '14%', title: 'Outcome', render: (d) => <StatusBadge upper tone={OUTCOME_TONE[d.policy.outcome] ?? 'neutral'}>{label(d.policy.outcome)}</StatusBadge> },
    { key: 'agent', width: '28%', title: 'Agent', render: (d) => who(d.agent) },
    { key: 'type', width: '35%', title: 'Decision', render: (d) => <Text size="sm" fw={500}>{label(d.decision_type)}</Text> },
  ];
  const reviewColumns: Column<Review>[] = [
    { key: 'subject', width: '32%', title: 'Subject', render: (r) => <Text size="sm" fw={500}>{r.subject}</Text> },
    { key: 'type', width: '18%', title: 'Decision', render: (r) => label(r.decision_type) },
    { key: 'agent', width: '16%', title: 'Agent', render: (r) => who(r.agent) },
    { key: 'at', width: 180, title: 'Time', render: (r) => <span style={{ whiteSpace: 'nowrap' }}>{stamp(r.at, 'local')}</span> },
    {
      key: 'actions', width: 180, align: 'right', title: <span className="sr-only">Actions</span>,
      render: (r) => (
        <Group gap={8} wrap="nowrap" justify="flex-end">
          <Button size="xs" variant="default" onClick={() => resolve(r.review_id, 'reject')}>Reject</Button>
          <Button size="xs" onClick={() => resolve(r.review_id, 'approve')}>Approve</Button>
        </Group>
      ),
    },
  ];
  const kindColumns: Column<[string, Usage['by_type'][string]]>[] = [
    { key: 'type', width: '34%', title: 'Decision', render: ([name]) => <Text size="sm" fw={500}>{label(name)}</Text> },
    { key: 'count', width: '14%', align: 'right', title: 'Count', render: ([, t]) => t.decisions.toLocaleString() },
    { key: 'p95', width: '18%', align: 'right', title: 'Latency p95', render: ([, t]) => `${t.latency_p95_ms} ms` },
    {
      key: 'accuracy', width: '34%', align: 'right', title: 'Agreed with a person',
      render: ([name]) => {
        const a = u?.accuracy[name];
        return a ? <span>{percent(a.accuracy)} <Text span size="xs" c="dimmed">of {a.reviewed}</Text></span> : <Text size="sm" c="dimmed" span>Not reviewed yet</Text>;
      },
    },
  ];
  const agentColumns: Column<[string, Usage['by_agent'][string]]>[] = [
    { key: 'agent', width: '32%', title: 'Agent', render: ([name]) => who(name) },
    { key: 'decisions', width: '17%', align: 'right', title: 'Decisions', render: ([, a]) => a.decisions.toLocaleString() },
    { key: 'tokens', width: '17%', align: 'right', title: 'Tokens', render: ([, a]) => thousands(a.tokens) },
    { key: 'fallbacks', width: '17%', align: 'right', title: 'Fallbacks', render: ([, a]) => a.fallbacks },
    { key: 'cost', width: '17%', align: 'right', title: 'Cost', render: ([, a]) => money(a.cost_usd) },
  ];
  const policyColumns: Column<[string, Policy]>[] = [
    { key: 'name', width: '34%', title: 'Decision', render: ([name]) => <Text size="sm" fw={500}>{label(name)}</Text> },
    { key: 'fallback', width: '26%', title: 'Otherwise', render: ([, p]) => label(p.fallback) },
    { key: 'minimum', width: '15%', align: 'right', title: 'Minimum', render: ([, p]) => p.minimum_score },
    {
      key: 'threshold', title: 'Threshold', align: 'right', width: '25%',
      render: ([name, p]) => (
        <Group justify="flex-end">
          <NumberInput aria-label={`${label(name)} threshold`} w={96} size="xs" min={0} max={1} step={0.05}
            value={edits[name] ?? p.threshold} onChange={(v) => setEdits((e) => ({ ...e, [name]: Number(v) }))} />
        </Group>
      ),
    },
  ];

  const labels = TABS.map((t) => (t.value === 'review' && waiting.length > 0
    ? { ...t, label: <>{t.label}<Badge ml={8} size="sm" color="yellow" variant="light">{waiting.length}</Badge></> } : t));
  const tabs = <PageTabs id="intelligence" tabs={labels} value={tab} onChange={setTab} />;
  const playground = <Button variant="default" onClick={() => go('search')}>Open playground</Button>;
  // copy-ok: each call below is checked on its own
  const empty = (title: string, description: string, action: ReactNode) => <EmptyBlock art="audit" title={title} description={description} action={action} />;

  return (
    <Page title="Intelligence" tabs={enabled ? tabs : undefined}
      actions={enabled && tab === 'policies' ? <DirtyActions dirty={changed.length > 0} saving={saving} onSave={saveThresholds} onDiscard={() => setEdits({})} /> : undefined}
      description={enabled ? `Decisions beside retrieval, under policy ${policies.data?.policy_version}.` : 'Decisions beside retrieval, and their review.'}>
      {policies.error && <ErrorBlock error={policies.error} />}
      {!policies.data && !policies.error && <Loading />}
      {policies.data && !enabled && (
        <EmptyBlock art="modules" title="Intelligence is off" description="Search works fine without it."
          action={<Button variant="default" component="a" href={DOCS_URL} target="_blank" rel="noreferrer">How to turn on</Button>} />
      )}
      {enabled && usage.error && <ErrorBlock error={usage.error} />}
      {enabled && u && tab === 'overview' && (
        <Summary items={[
          { label: 'Decisions', info: 'Decisions the gateway kept a record of.', value: u.decisions.toLocaleString() },
          { label: 'Latency p95', info: 'Most decisions finish within this time.', value: none ? '–' : u.latency_ms.p95, extra: none ? null : <span className="stat-of">ms</span> },
          { label: 'Fallback rate', info: 'Unsure decisions that used the fallback.', value: none ? '–' : percent(u.fallback_rate) },
          { label: 'Error rate', info: 'Calls that failed and used rules.', value: none ? '–' : percent(u.error_rate) },
        ]} />
      )}

      {enabled && tab === 'overview' && (
        <Section title="Decisions by kind" description="The last 24 hours, hour by hour.">
          {none ? empty('No decisions yet', 'Decisions appear when agents ask.', playground)
            : !decisions.data ? <Loading compact /> : timeline.buckets.every((b) => b.values.every((v) => v === 0)) ? <Quiet text="No decisions in the last 24 hours." />
              : <StackedBars title="Decisions over the last 24 hours, by kind" unit="Decisions" buckets={timeline.buckets} series={timeline.series} />}
        </Section>
      )}

      {enabled && tab === 'review' && (
        <Section title="Needs review" description="Unsure decisions wait for you here.">
          {reviews.error && <ErrorBlock error={reviews.error} />}
          {!reviews.data && !reviews.error ? <Loading compact /> : waiting.length === 0
            ? empty('Nothing to review', 'Unsure decisions wait here.', <Button variant="default" onClick={() => setTab('decisions')}>View decisions</Button>)
            : <DataTable label="Needs review" columns={reviewColumns} rows={waiting} rowKey={(r) => r.review_id} />}
        </Section>
      )}

      {enabled && tab === 'decisions' && (
        <Section title="Recent decisions" description="Open one to see how it was made.">
          <ListShell state={{ loading: !decisions.data && !decisions.error, error: decisions.error ?? undefined, count: recent.length, filtered: decisionList.filtered.length }}
            empty={{ art: 'audit', title: 'No decisions yet', description: 'Decisions appear when agents ask.', action: playground }}
            toolbar={(
              <>
                <Filter label="Outcome" options={['accepted', 'review', 'fallback'].map((o) => ({ value: o, label: label(o) }))} value={outcomeFilter}
                  onChange={(v) => { setOutcomeFilter(v); decisionList.setPage(1); }} />
                <Filter label="Agent" options={[...new Set(recent.map((d) => d.agent))].sort()} value={decAgents}
                  onChange={(v) => { setDecAgents(v); decisionList.setPage(1); }} />
                <Filter label="Decision" options={[...new Set(recent.map((d) => d.decision_type))].sort().map((k) => ({ value: k, label: label(k) }))} value={decKinds}
                  onChange={(v) => { setDecKinds(v); decisionList.setPage(1); }} />
              </>
            )}>
            <DataTable label="Recent decisions" columns={decisionColumns} rows={pickedDecisions} listing={decisionList} rowKey={(d) => d.decision_id}
              onRowClick={toggleDecision} expanded={(d) => (openDecisions.has(d.decision_id) ? <DecisionDetail decision={d} /> : null)} />
          </ListShell>
        </Section>
      )}

      {enabled && tab === 'usage' && (
        <>
          <Section title="By agent" description="Decisions, tokens and cost per agent.">
            <ListShell state={{ loading: !u && !usage.error, error: undefined, count: agentRows.length, filtered: shownAgents.length }}
              search={find} onSearch={setFind} placeholder="Search agents" onClear={() => setAgentFilter([])}
              empty={{ art: 'agents', title: 'No usage yet', description: 'Counted once agents start asking.', action: playground }}
              toolbar={<Filter label="Agent" options={agentRows.map(([name]) => name).sort()} value={agentFilter} onChange={setAgentFilter} />}>
              <DataTable label="Usage by agent" columns={agentColumns} rows={shownAgents} rowKey={([name]) => name} />
            </ListShell>
          </Section>
          <Section title="By decision" description="Counts, speed and agreement per kind.">
            <ListShell state={{ loading: !u && !usage.error, error: undefined, count: kindRows.length, filtered: shownKinds.length }}
              search={findKind} onSearch={setFindKind} placeholder="Search decisions" onClear={() => setKindFilter([])}
              empty={{ art: 'audit', title: 'No usage yet', description: 'Counted once agents start asking.', action: playground }}
              toolbar={<Filter label="Decision" options={kindRows.map(([name]) => ({ value: name, label: label(name) }))} value={kindFilter} onChange={setKindFilter} />}>
              <DataTable label="Usage by decision" columns={kindColumns} rows={shownKinds} rowKey={([name]) => name} />
            </ListShell>
          </Section>
        </>
      )}

      {enabled && tab === 'features' && (
        <Section title="Features" description="Turn each decision on or off.">
          <CheckList label="Features" ordered={false}>
            {featureRows.map(([name, on]) => (
              <CheckRow key={name} title={label(name)} description={FEATURES[name] ?? ''} dim={!on}
                end={<Switch checked={on} onChange={(e) => toggle(name, e.currentTarget.checked)} aria-label={`${label(name)} enabled`} />} />
            ))}
          </CheckList>
        </Section>
      )}

      {enabled && tab === 'policies' && (
        <Section title="Policies" description={`Version ${policies.data?.policy_version}. Each save adds a version.`}>
          <DataTable label="Policies" columns={policyColumns} rows={policyRows} rowKey={([name]) => name} />
        </Section>
      )}
    </Page>
  );
}

// One decision opened in place: what it chose and how sure it was, then how it was made
function DecisionDetail({ decision: d }: { decision: Decision }) {
  const rows: [string, ReactNode][] = [
    ['Chose', <span key="chose" className="mono" style={{ wordBreak: 'break-word' }}>{String(d.result.selected ?? 'nothing')}</span>],
    ['Confidence', d.result.confidence === null ? 'None' : d.result.confidence.toFixed(2)],
    ['Provider', `${d.provider}${d.fallback ? ' (fallback)' : ''}`],
    ['Latency', `${d.latency_ms} ms`],
    ['Policy', d.policy.version],
  ];
  return (
    <div className="audit-json">
      {rows.map(([name, value]) => (
        <Group key={name} gap="md" wrap="nowrap" align="flex-start" py={2}>
          <Text size="sm" c="dimmed" w={96} style={{ flexShrink: 0 }}>{name}</Text>
          <Text size="sm" component="div">{value}</Text>
        </Group>
      ))}
    </div>
  );
}
