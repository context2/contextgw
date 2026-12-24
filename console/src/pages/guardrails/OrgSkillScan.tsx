// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Group, Select, SimpleGrid, Stack, Switch, TagsInput, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { api, useApi } from '../../api';
import { Lock } from '../../icons';
import { type Column, DataTable, EmptyBlock, ErrorBlock, Page, Section, notify, useGo } from '../../ui';
import { Loading } from '../../ui/Loading';
import { stamp } from '../../ui/stamp';
import { Teaser } from '../skills/Teaser';
import {
  type Policy, POLICY, RANK, SEVERITY_LABEL, type Severity, type Suppression, ULTIMATE_MESSAGE, needsPlan,
} from '../skills/types';
import { SeverityBadge } from '../skills/Verdict';
import { ADMIN_ONLY } from './org';

const HOST = /^(\*\.)?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
const LEVELS = (from: Severity[]) => from.map((value) => ({ value, label: SEVERITY_LABEL[value] }));
type Draft = Pick<Policy, 'block_at' | 'warn_at' | 'trusted_hosts' | 'rules' | 'review'>;
const draftOf = (p: Policy): Draft => ({ block_at: p.block_at, warn_at: p.warn_at, trusted_hosts: p.trusted_hosts, rules: p.rules, review: p.review });

// How strictly an organization's skills are checked: when to block, what to trust, which rules run
export default function OrgSkillScan() {
  const view = useApi<Policy>(POLICY);
  const go = useGo();
  const data = view.data;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const saved = data ? JSON.stringify(draftOf(data)) : '';
  const dirty = !!draft && JSON.stringify(draft) !== saved;
  // A live refresh fills the form again only while nothing is being edited
  // oxlint-disable-next-line react/exhaustive-deps
  useEffect(() => { if (data && !dirty) setDraft(draftOf(data)); }, [saved]);

  const crumbs = [{ label: 'Guardrails', to: ['guardrails'] as [string], }, { label: 'Skill scanning' }];
  if (needsPlan(view.error)) return <Page title="Skill scanning" crumbs={crumbs}><Teaser /></Page>;
  if (view.error) return <Page title="Skill scanning" crumbs={crumbs}><ErrorBlock error={view.error} onRetry={view.reload} /></Page>;
  if (!data || !draft) return <Page title="Skill scanning" crumbs={crumbs}><Loading /></Page>;

  const edit = data.can_edit;
  const set = (patch: Partial<Draft>) => setDraft({ ...draft, ...patch });
  const warnOptions = (Object.keys(RANK) as Severity[]).filter((s) => RANK[s] < RANK[draft.block_at]);
  const badHosts = draft.trusted_hosts.filter((h) => !HOST.test(h));
  const problem = RANK[draft.warn_at] >= RANK[draft.block_at] ? 'Warn level must sit below the block level.'
    : badHosts.length ? `Not a site name: ${badHosts[0]}` : draft.trusted_hosts.length > 100 ? 'Up to 100 sites.' : '';
  const on = (id: string, fallback: boolean) => draft.rules[id] ?? fallback;
  const toggle = (id: string, value: boolean, fallback: boolean) => {
    const rules = { ...draft.rules };
    if (value === fallback) delete rules[id]; else rules[id] = value;
    set({ rules });
  };
  const save = async () => {
    if (problem) return;
    setSaving(true);
    const done = await notify(api(POLICY, 'PUT', draft), 'Scan policy saved. Skills are being checked again.');
    setSaving(false);
    if (done !== undefined) view.refresh();
  };
  const columns: Column<Suppression>[] = [
    { key: 'skill', title: 'Skill', render: (s) => <span className="mono">{s.skill}</span> },
    { key: 'rule', title: 'Rule', render: (s) => <span className="mono">{s.rule}</span> },
    { key: 'reason', title: 'Reason', render: (s) => <Text size="sm">{s.reason}</Text> },
    { key: 'by', title: 'Accepted by', render: (s) => <div><Text size="sm">{s.by}</Text><Text size="xs" c="dimmed" className="mono">{stamp(s.at, 'local')}</Text></div> },
  ];
  return (
    <Page title="Skill scanning" description="Checks every skill before agents load it." crumbs={crumbs}
      actions={<Button variant="default" onClick={() => go('skills')}>See skills</Button>}>
      {!edit && <Text size="sm" c="dimmed">{ADMIN_ONLY}</Text>}
      <Section title="Block and warn" description="Findings at these levels act on a version.">
        <SimpleGrid cols={{ base: 1, sm: 2 }} maw={640}>
          <Select label="Block at" description="Held back, never served." disabled={!edit} allowDeselect={false} value={draft.block_at}
            data={LEVELS(['medium', 'high', 'critical'])}
            onChange={(v) => { if (v) { const block = v as Policy['block_at']; set({ block_at: block, warn_at: RANK[draft.warn_at] >= RANK[block] ? 'low' : draft.warn_at }); } }} />
          <Select label="Warn at" description="Served, with a notice." disabled={!edit} allowDeselect={false} value={draft.warn_at}
            data={LEVELS(warnOptions)} onChange={(v) => v && set({ warn_at: v as Severity })} />
        </SimpleGrid>
      </Section>
      <Section title="Trusted sites" description="Calls to these sites never raise a finding.">
        <TagsInput aria-label="Trusted sites" placeholder={edit ? 'github.com or *.acme.com' : undefined} disabled={!edit} maw={640}
          value={draft.trusted_hosts} onChange={(v) => set({ trusted_hosts: [...new Set(v.map((h) => h.trim().toLowerCase()).filter(Boolean))] })}
          error={badHosts.length ? `Not a site name: ${badHosts[0]}` : undefined} />
      </Section>
      <Section title="Rules" description="Turn checks off. Locked ones always run.">
        <ul className="gr-list">
          {data.catalog.map((r) => (
            <li key={r.id} className="gr-row" data-off={(!r.locked && !on(r.id, r.default_on)) || undefined}>
              <div style={{ minWidth: 0 }}>
                <Group gap={8}><b>{r.title}</b><SeverityBadge severity={r.severity} /><Text size="xs" c="dimmed" className="mono">{r.id}</Text></Group>
                <p>{r.description}</p>
              </div>
              {r.locked ? <Badge color="gray" variant="light" leftSection={<Lock size={11} />}>Always on</Badge>
                : <Switch checked={on(r.id, r.default_on)} disabled={!edit} aria-label={`${r.title} on`} onChange={(e) => toggle(r.id, e.currentTarget.checked, r.default_on)} />}
            </li>
          ))}
        </ul>
      </Section>
      <Section title="Security review" description="A second look at each new version.">
        {!data.review_available ? <Text size="sm" c="dimmed">{ULTIMATE_MESSAGE}</Text> : (
          <Stack gap="md" maw={640}>
            <Switch label="Review new versions" checked={draft.review.on} disabled={!edit} onChange={(e) => set({ review: { ...draft.review, on: e.currentTarget.checked } })} />
            <Select label="May raise a result to" description="It never lowers one." disabled={!edit || !draft.review.on} allowDeselect={false}
              value={draft.review.raise_to} data={[{ value: 'warn', label: 'Warning' }, { value: 'block', label: 'Blocked' }]}
              onChange={(v) => v && set({ review: { ...draft.review, raise_to: v as 'warn' | 'block' } })} />
          </Stack>
        )}
      </Section>
      <Section title="Accepted findings" description="Findings an admin chose to allow.">
        {data.suppressions.length === 0
          // copy-ok: findings are accepted from a skill's scan results
          ? <EmptyBlock art="guardrails" title="None accepted" description="Every finding still counts." />
          : <DataTable label="Accepted findings" columns={columns} rows={data.suppressions} rowKey={(s) => s.fingerprint} />}
      </Section>
      {edit && (
        <div className="gr-savebar" role="status">
          <Text size="sm" c={problem ? 'red' : 'dimmed'}>{problem || (dirty ? 'Unsaved changes' : 'All changes saved')}</Text>
          <Group gap={8}>
            <Button variant="default" disabled={!dirty || saving} onClick={() => setDraft(draftOf(data))}>Discard</Button>
            <Button loading={saving} disabled={!dirty || !!problem} onClick={save}>Save</Button>
          </Group>
        </div>
      )}
    </Page>
  );
}
