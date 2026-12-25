// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Group, Select, Switch, TagsInput, Text, Tooltip } from '../ui/kit';
import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from '../icons';
import { AutosaveStatus } from '../ui/FormRows';
import { Inline, SettingGroup, SettingRow } from '../ui/SettingRow';
import { api, useApi } from '../api';
import { type Column, Confirm, type ConfirmState, DataTable, EmptyBlock, ErrorBlock, ListShell, Page, Section, Summary, notify, toast, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { PageTabs, type TabItem, TabPanel, useTab } from '../ui/PageTabs';
import { stamp } from '../ui/stamp';
import { Teaser } from './skills/Teaser';
import { type Policy, POLICY, RANK, type Rule, SEVERITY_LABEL, type Severity, type Suppression, ULTIMATE_MESSAGE, needsPlan } from './skills/types';
import { SeverityBadge } from './skills/Verdict';
import { ADMIN_ONLY } from './guardrails/org';

const HOST = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
type Draft = Pick<Policy, 'block_at' | 'warn_at' | 'trusted_hosts' | 'rules' | 'review'>;
const DEFAULTS: Draft = { block_at: 'high', warn_at: 'medium', trusted_hosts: [], rules: {}, review: { on: true, raise_to: 'warn' } };
const draftOf = (p: Policy): Draft => ({ block_at: p.block_at, warn_at: p.warn_at, trusted_hosts: p.trusted_hosts, rules: p.rules, review: p.review });
const LEVELS = (from: Severity[]) => from.map((value) => ({ value, label: SEVERITY_LABEL[value] }));

// What a rule looks at, from the middle part of its id
const CATEGORY: Record<string, string> = {
  SEC: 'Secrets', INJ: 'Orders to agents', UNI: 'Hidden text', EXF: 'Data leaks', DST: 'Damage', OBF: 'Hidden code',
  TLS: 'Tools', ARC: 'Uploads', PAY: 'Files', NAM: 'Names', HDR: 'Header', DEP: 'Installs', MNY: 'Money',
};
const categoryOf = (r: Rule) => CATEGORY[r.id.split('-')[1]] ?? 'Other';
const TABS: TabItem[] = [{ value: 'policy', label: 'Policy' }, { value: 'rules', label: 'Rules' }, { value: 'accepted', label: 'Accepted findings' }];

// How strictly an organization's skills are checked; every change saves by itself
export default function SkillSecurity({ id }: { id?: string }) {
  const view = useApi<Policy>(POLICY);
  const [tab, setTab] = useTab(TABS);
  void id;
  if (needsPlan(view.error)) return <Page title="Skill security"><Teaser /></Page>;
  if (view.error) return <Page title="Skill security"><ErrorBlock error={view.error} onRetry={view.reload} /></Page>;
  if (!view.data) return <Page title="Skill security"><Loading /></Page>;
  return (
    <Page title="Skill security" description="Checks every skill before agents load it."
      tabs={<PageTabs id="skill-security" tabs={TABS} value={tab} onChange={setTab} />}>
      <Editor data={view.data} tab={tab} onSaved={view.refresh} />
    </Page>
  );
}

function Editor({ data, tab, onSaved }: { data: Policy; tab: string; onSaved: () => void }) {
  const [draft, setDraft] = useState<Draft>(() => draftOf(data));
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [savedAt, setSavedAt] = useState(0);
  const [touched, setTouched] = useState('');  // the section last changed, whose header shows the save status
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const edit = data.can_edit;
  const saved = JSON.stringify(draftOf(data));
  const now = JSON.stringify(draft);
  const dirty = now !== saved;
  // A live refresh fills the form again only while nothing is being edited
  // oxlint-disable-next-line react/exhaustive-deps
  useEffect(() => { if (!dirty) setDraft(draftOf(data)); }, [saved]);
  const bad = draft.trusted_hosts.find((h) => !HOST.test(h));
  const invalid = RANK[draft.warn_at] >= RANK[draft.block_at] || !!bad;
  const sent = useRef('');
  const save = async () => {
    sent.current = now;
    setSaving(true);
    setFailed(false);
    try { await api(POLICY, 'PUT', draft); setSavedAt(Date.now()); onSaved(); } catch (e) { setFailed(true); toast('error', (e as Error).message); }
    setSaving(false);
  };
  const saveNow = useRef(save);
  saveNow.current = save;
  useEffect(() => {
    if (!edit || !dirty || invalid || saving || now === sent.current) return;
    const timer = window.setTimeout(() => void saveNow.current(), 700);
    return () => window.clearTimeout(timer);
  }, [edit, dirty, invalid, saving, now, saved]);

  const set = (patch: Partial<Draft>, where = 'rules') => { setTouched(where); setDraft({ ...draft, ...patch }); };
  const status = (where: string) => (touched === where ? <AutosaveStatus saving={saving} savedAt={savedAt} error={failed} /> : undefined);
  const custom = saved !== JSON.stringify(DEFAULTS);
  const reset = () => setConfirm({
    title: 'Reset to defaults?', label: 'Reset', body: 'Levels, sites and rules go back to standard.',
    run: async () => { const done = await notify(api(POLICY, 'PUT', DEFAULTS), 'Skill security reset'); if (done !== undefined) { setDraft(DEFAULTS); onSaved(); } },
  });
  const resetAction = edit && custom && (
    <Button variant="subtle" color="gray" leftSection={<RotateCcw size={13} />} onClick={reset}>Reset to defaults</Button>
  );
  const warnOptions = (Object.keys(RANK) as Severity[]).filter((s) => RANK[s] < RANK[draft.block_at]);

  return (
    <TabPanel id="skill-security" value={tab}>
      {!edit && <Text size="sm" c="dimmed">{ADMIN_ONLY}</Text>}
      {tab === 'policy' && (
        <Section title="Policy" description="How skills are checked. Changes save by themselves."
          actions={<Group gap="sm">{status('policy')}{resetAction}</Group>}>
          <SettingGroup title="Levels">
            <SettingRow title="Block at" description="Held back, never served.">
              <Select aria-label="Block at" disabled={!edit} value={draft.block_at}
                data={LEVELS(['medium', 'high', 'critical'])}
                onChange={(v) => { if (v) { const block = v as Policy['block_at']; set({ block_at: block, warn_at: RANK[draft.warn_at] >= RANK[block] ? 'low' : draft.warn_at }, 'policy'); } }} />
            </SettingRow>
            <SettingRow title="Warn at" description="Served, with a notice.">
              <Select aria-label="Warn at" disabled={!edit} value={draft.warn_at}
                data={LEVELS(warnOptions)} onChange={(v) => v && set({ warn_at: v as Severity }, 'policy')} />
            </SettingRow>
          </SettingGroup>
          <SettingGroup title="Trusted sites">
            <SettingRow title="Sites" description="Calls here never raise a finding." stacked>
              <TagsInput aria-label="Trusted sites" placeholder={edit ? 'Add a site, like github.com' : undefined} disabled={!edit}
                value={draft.trusted_hosts} error={bad ? `Not a site name: ${bad}` : undefined}
                onChange={(v: string[]) => set({ trusted_hosts: [...new Set(v.map((h) => h.trim().toLowerCase()).filter(Boolean))] }, 'policy')} />
            </SettingRow>
          </SettingGroup>
          <SettingGroup title="Smart review">
            {!data.review_available ? <Text size="sm" c="dimmed" py={12}>{ULTIMATE_MESSAGE}</Text> : (
              <>
                <SettingRow title="Review new versions" description="A second look at each new version.">
                  <Inline><Switch aria-label="Review new versions" checked={draft.review.on} disabled={!edit}
                    onChange={(e) => set({ review: { ...draft.review, on: e.currentTarget.checked } }, 'policy')} /></Inline>
                </SettingRow>
                <SettingRow title="May raise a result to" description="It never lowers one.">
                  <Select aria-label="May raise a result to" disabled={!edit || !draft.review.on}
                    value={draft.review.raise_to} data={[{ value: 'warn', label: 'Warning' }, { value: 'block', label: 'Blocked' }]}
                    onChange={(v) => v && set({ review: { ...draft.review, raise_to: v as 'warn' | 'block' } }, 'policy')} />
                </SettingRow>
              </>
            )}
          </SettingGroup>
        </Section>
      )}
      {tab === 'rules' && <Rules data={data} draft={draft} edit={edit} set={set} action={<Group gap="sm">{status('rules')}{resetAction}</Group>} />}
      {tab === 'accepted' && <Accepted rows={data.suppressions} />}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </TabPanel>
  );
}

function Rules({ data, draft, edit, set, action }: {
  data: Policy; draft: Draft; edit: boolean; set: (p: Partial<Draft>) => void; action: React.ReactNode;
}) {
  const [severity, setSeverity] = useState('all');
  const [category, setCategory] = useState('all');
  const on = (r: Rule) => r.locked || (draft.rules[r.id] ?? r.default_on);
  const toggle = (r: Rule, value: boolean) => {
    const rules = { ...draft.rules };
    if (value === r.default_on) delete rules[r.id]; else rules[r.id] = value;
    set({ rules });
  };
  const all = data.catalog;
  const shown = all.filter((r) => (severity === 'all' || r.severity === severity) && (category === 'all' || categoryOf(r) === category));
  const list = useListing(shown, {
    search: (r) => [r.title, r.description, r.id, categoryOf(r)],
    sorts: { rule: (r) => r.title.toLowerCase(), severity: (r) => -RANK[r.severity], category: (r) => categoryOf(r), status: (r) => (on(r) ? 1 : 0) },
    sort: ['severity', 'asc'], pageSize: 25,
  });
  const columns: Column<Rule>[] = [
    { key: 'rule', width: '22%', title: 'Rule', sortable: true, render: (r) => <div><Text size="sm" fw={500}>{r.title}</Text><Text size="xs" c="dimmed" className="mono">{r.id}</Text></div> },
    { key: 'category', width: '12%', title: 'Looks at', sortable: true, render: (r) => <Text size="sm" style={{ whiteSpace: 'nowrap' }}>{categoryOf(r)}</Text> },
    { key: 'severity', width: '10%', title: 'Severity', sortable: true, render: (r) => <SeverityBadge severity={r.severity} /> },
    { key: 'finds', width: '36%', title: 'What it finds', render: (r) => <Text size="sm">{r.description}</Text> },
    {
      key: 'status', width: '12%', title: 'Status', sortable: true,
      render: (r) => (r.locked
        ? <Tooltip label="Always runs. It cannot be turned off."><Badge color="gray">Locked</Badge></Tooltip>
        : <Switch checked={on(r)} disabled={!edit} aria-label={`${r.title} on`} onChange={(e) => toggle(r, e.currentTarget.checked)} />),
    },
  ];
  const off = all.filter((r) => !on(r)).length;
  const sevData = [{ value: 'all', label: 'Every severity' }, ...(['critical', 'high', 'medium', 'low'] as Severity[]).map((s) => ({ value: s, label: SEVERITY_LABEL[s] }))];
  const catData = [{ value: 'all', label: 'Every kind' }, ...[...new Set(all.map(categoryOf))].sort().map((c) => ({ value: c, label: c }))];
  return (
    <>
      <Summary items={[
        { label: 'Rules', info: 'Every check a skill passes.', value: all.length },
        { label: 'Rules on', info: 'Checks running now.', value: all.length - off },
        { label: 'Always on', info: 'Checks no one can turn off.', value: all.filter((r) => r.locked).length },
        { label: 'Turned off', info: 'Checks your admins switched off.', value: off },
      ]} />
      <Section title="Rules" description="Turn checks off. Locked ones always run." actions={action}>
        <ListShell state={{ loading: false, count: all.length, filtered: list.filtered.length }} search={list.search} onSearch={list.setSearch}
          placeholder="Search rules" onClear={() => { setSeverity('all'); setCategory('all'); }}
          toolbar={(
            <>
              <Select aria-label="Severity" w={170} value={severity} data={sevData} onChange={(v) => v && setSeverity(v)} />
              <Select aria-label="Kind" w={170} value={category} data={catData} onChange={(v) => v && setCategory(v)} />
            </>
          )}
          empty={{ art: 'guardrails', title: 'No rules', description: 'Rules appear here.', action: undefined }}>
          <DataTable label="Rules" columns={columns} rows={shown} listing={list} rowKey={(r) => r.id} />
        </ListShell>
      </Section>
    </>
  );
}

function Accepted({ rows }: { rows: Suppression[] }) {
  const columns: Column<Suppression>[] = [
    { key: 'skill', width: '18%', title: 'Skill', render: (s) => <span className="mono">{s.skill}</span> },
    { key: 'rule', width: '14%', title: 'Rule', render: (s) => <span className="mono">{s.rule}</span> },
    { key: 'reason', width: '26%', title: 'Reason', render: (s) => <Text size="sm">{s.reason}</Text> },
    { key: 'by', width: '22%', title: 'Accepted by', render: (s) => <Text size="sm">{s.by}</Text> },
    { key: 'at', width: '20%', title: 'When', render: (s) => <span className="mono" style={{ whiteSpace: 'nowrap' }}>{stamp(s.at, 'local')}</span> },
  ];
  return (
    <>
      <Summary items={[{ label: 'Accepted findings', info: 'Findings an admin chose to allow.', value: rows.length }]} />
      <Section title="Accepted findings" description="Findings an admin chose to allow.">
        {rows.length === 0
          // copy-ok: findings are accepted from a skill's scan results
          ? <EmptyBlock art="guardrails" title="None accepted" description="Every finding still counts." />
          : <DataTable label="Accepted findings" columns={columns} rows={rows} rowKey={(s) => s.fingerprint} />}
      </Section>
    </>
  );
}
