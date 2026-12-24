// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Anchor, Badge, Button, Group, Select, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { api, download, session, useApi } from '../../api';
import { Download, Plus, RotateCcw, Trash } from '../../icons';
import {
  type Column, Confirm, type ConfirmState, DataTable, EmptyBlock, ErrorBlock, Facts, Grants, Page, Section, Summary, notify, toast, useGo,
} from '../../ui';
import { Loading } from '../../ui/Loading';
import { PageTabs, type TabItem, TabPanel, goToTab, useTab } from '../../ui/PageTabs';
import { RowMenu } from '../../ui/RowMenu';
import { stamp } from '../../ui/stamp';
import { Grants as GrantPicker } from '../SpaceForm';
import { ScanFindings } from './ScanFindings';
import { SkillFiles } from './SkillFiles';
import { SkillOverview } from './SkillOverview';
import { Teaser } from './Teaser';
import {
  type Insights, LEGACY_TAB, type Policy, POLICY, type ReviewResult, SKILLS, type SkillDetailData, type SkillList, type SkillVersion, type Usage,
  type VersionRow, isAdmin, needsPlan, openFile, sizeLabel, skillPath,
} from './types';
import { StateBadge, VerdictBadge } from './Verdict';

const TABS: TabItem[] = [
  { value: 'overview', label: 'Overview' }, { value: 'files', label: 'Files' }, { value: 'versions', label: 'Versions' },
  { value: 'access', label: 'Access' }, { value: 'security', label: 'Security' }, { value: 'usage', label: 'Usage' },
  { value: 'insights', label: 'Insights' },
];
export default function SkillDetail({ name }: { name: string }) {
  const go = useGo();
  const view = useApi<SkillDetailData>(skillPath(name));
  const [tab, setTab] = useTab(TABS);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const insights = useApi<SkillList>(SKILLS);
  const data = view.data;
  const skill = data?.skill;
  const publisher = session.can('skills:publish');
  const admin = isAdmin(session.claims());
  // An old address (?tab=scan, about, instructions) opens the tab that holds that content now
  useEffect(() => {
    const old = LEGACY_TAB[new URLSearchParams(window.location.search).get('tab') ?? ''];
    if (old) goToTab(go, 'skills', old, name);
  }, [go, name]);

  const remove = () => setConfirm({
    title: `Remove ${name}?`, label: 'Remove', danger: true, body: 'Agents stop receiving it. An admin can restore it.',
    run: async () => { await api(skillPath(name), 'DELETE'); toast('success', `Removed ${name}`); go('skills'); },
  });
  if (needsPlan(view.error)) return <Page title="Skills"><Teaser /></Page>;
  const shown = data?.latest ?? null;
  const newest = data ? [...data.versions].sort((a, b) => b.version - a.version)[0] : undefined;
  const counts = shown?.scan.counts ?? {};
  const open = Object.values(counts).reduce((n, v) => n + (v ?? 0), 0);
  const published = shown?.published_at ?? newest?.published_at;
  return (
    <Page title={name} jump={false}
      description={skill ? (
        <>
          {skill.description}
          <span className="skill-badges">
            {skill.latest !== null && <Badge component="span" color="gray" variant="light" className="mono">v{skill.latest}</Badge>}
            <VerdictBadge verdict={skill.verdict} state={skill.latest === null ? 'quarantined' : undefined} />
            {skill.quarantined > 0 && <Badge component="span" color="red" variant="light">Held back</Badge>}
            {skill.pinned && <Badge component="span" color="gray" variant="light">Rolled back</Badge>}
          </span>
        </>
      ) : undefined}
      crumbs={[{ label: 'Skills', to: ['skills'] }, { label: name }]}
      tabs={<PageTabs id="skill" tabs={TABS} value={tab} onChange={setTab} />}
      actions={(
        <>
          <Button variant="default" leftSection={<Download size={14} />} disabled={!data}
            onClick={() => notify(download(skillPath(name, '/download'), `${name}.zip`), 'Download started')}>Download</Button>
          {admin && <Button variant="default" className="btn-danger" leftSection={<Trash size={14} />} disabled={!data} onClick={remove}>Remove</Button>}
          {publisher && <Button leftSection={<Plus size={14} />} disabled={!data} onClick={() => go('skills', `version:${name}`)}>New version</Button>}
        </>
      )}>
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      {!data ? (!view.error && <Loading />) : (
        <>
          {(tab === 'overview' || tab === 'security') && <Summary columns={6} items={[
            { label: 'Version', info: 'The version agents receive now.', value: skill?.latest === null ? 'None' : `v${skill?.latest}` },
            { label: 'Size', info: 'What this version takes to store.', value: shown ? sizeLabel(shown.size) : '\u2014' },
            { label: 'Files', info: 'Files in this version.', value: shown?.files.length ?? 0 },
            { label: 'Loads, 7 days', info: 'Times agents loaded it.', value: skill?.loads_7d ?? 0 },
            { label: 'Findings', info: 'Open findings from the last scan.', value: open },
            { label: 'Published', info: 'When this version was published.', value: published ? <span style={{ fontSize: 16, whiteSpace: 'nowrap' }}>{stamp(published, 'local').slice(0, 10)}</span> : '\u2014' },
          ]} />}
          <TabPanel id="skill" value={tab}>
            {tab === 'overview' && <SkillOverview data={data} />}
            {tab === 'files' && <SkillFiles data={data} />}
            {tab === 'versions' && <Versions data={data} writer={publisher || admin} onChanged={view.refresh} setConfirm={setConfirm} />}
            {tab === 'access' && <Access data={data} writer={publisher || admin} onSaved={view.refresh} />}
            {tab === 'security' && <Security data={data} admin={admin} insights={insights.data?.insights} onChanged={view.refresh} />}
            {tab === 'usage' && <UsageTab name={name} />}
            {tab === 'insights' && <InsightsTab data={data} on={insights.data?.insights} writer={publisher || admin} />}
          </TabPanel>
        </>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

function Versions({ data, writer, onChanged, setConfirm }: {
  data: SkillDetailData; writer: boolean; onChanged: () => void; setConfirm: (c: ConfirmState) => void;
}) {
  const go = useGo();
  const { skill } = data;
  const rows = [...data.versions].sort((a, b) => b.version - a.version);
  const resume = async () => { await notify(api(skillPath(skill.name, '/resume'), 'POST', {}), 'Latest resumed'); onChanged(); };
  const rollback = (v: VersionRow) => setConfirm({
    title: `Roll back to v${v.version}?`, label: 'Roll back', body: 'Agents get this version until you resume or publish.',
    run: async () => { await api(skillPath(skill.name, '/rollback'), 'POST', { version: v.version }); toast('success', `Latest is now v${v.version}`); onChanged(); },
  });
  const columns: Column<VersionRow>[] = [
    { key: 'v', width: '14%', title: 'Version', render: (v) => <Group gap={6} wrap="nowrap"><span className="mono">v{v.version}</span>{v.version === skill.latest && <Badge color="gray" variant="light">Serving</Badge>}</Group> },
    { key: 'scan', width: '14%', title: 'Verdict', render: (v) => <VerdictBadge verdict={v.verdict} state={v.state} /> },
    { key: 'state', width: '12%', title: 'State', render: (v) => <StateBadge state={v.state} /> },
    { key: 'by', width: '20%', title: 'By', render: (v) => <Text size="sm">{v.published_by}</Text> },
    { key: 'size', width: '8%', align: 'right' as const, title: 'Size', render: (v) => <span className="tabular">{sizeLabel(v.size)}</span> },
    { key: 'at', width: '22%', title: 'Published', render: (v) => <span className="mono" style={{ whiteSpace: 'nowrap' }}>{stamp(v.published_at, 'local')}</span> },
    {
      key: 'actions', width: '10%', align: 'right' as const, title: <span className="sr-only">Actions</span>,
      render: (v) => (v.state === 'quarantined'
        ? <RowMenu label={`v${v.version}`} actions={[{ key: 'see', label: 'See findings', icon: <RotateCcw size={14} />, onClick: () => goToTab(go, 'skills', 'security', skill.name) }]} />
        : writer ? (
          <RowMenu label={`v${v.version}`} actions={[
            ...(skill.pinned && v.version === skill.latest ? [{ key: 'resume', label: 'Resume newest', icon: <RotateCcw size={14} />, onClick: resume }] : []),
            ...(v.version !== skill.latest && (v.state === 'served' || v.state === 'superseded')
              ? [{ key: 'rollback', label: 'Roll back', icon: <RotateCcw size={14} />, onClick: () => rollback(v) }] : []),
          ]} />
        ) : null),
    },
  ];
  return (
    <Section title="Versions" description="Every version stays readable by number.">
      <DataTable label="Versions" columns={columns} rows={rows} rowKey={(v) => String(v.version)} />
    </Section>
  );
}

function Access({ data, writer, onSaved }: { data: SkillDetailData; writer: boolean; onSaved: () => void }) {
  const { skill } = data;
  const [read, setRead] = useState(skill.read);
  const [write, setWrite] = useState(skill.write);
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify([read, write]) !== JSON.stringify([skill.read, skill.write]);
  useEffect(() => { setRead(skill.read); setWrite(skill.write); }, [skill.read, skill.write]);
  const save = async () => {
    setBusy(true);
    const done = await notify(api(skillPath(skill.name, '/access'), 'PUT', { read, write }), 'Access saved');
    setBusy(false);
    if (done !== undefined) onSaved();
  };
  return (
    <Section title="Who may use it" description="Everyone, or named groups, users and agents.">
      {!writer ? (
        <Facts items={[['Read', <Grants key="r" value={skill.read} />], ['Write', <Grants key="w" value={skill.write} empty="Admins only" />]]} />
      ) : (
        <Stack gap="md" maw={560}>
          <GrantPicker label="Read" required error={read.length === 0} value={read} onChange={setRead} placeholder="group:engineering" />
          <GrantPicker label="Write" value={write} onChange={setWrite} placeholder="group:ops" />
          <Group gap={8}>
            <Button loading={busy} disabled={!dirty || read.length === 0} onClick={save}>Save access</Button>
            <Button variant="default" disabled={!dirty || busy} onClick={() => { setRead(skill.read); setWrite(skill.write); }}>Discard</Button>
          </Group>
        </Stack>
      )}
    </Section>
  );
}

function Security({ data, admin, insights, onChanged }: { data: SkillDetailData; admin: boolean; insights?: Insights; onChanged: () => void }) {
  const go = useGo();
  const rows = [...data.versions].sort((a, b) => b.version - a.version);
  const quarantined = rows.find((r) => r.state === 'quarantined');
  const [n, setN] = useState<number | null>(null);
  const picked = n ?? quarantined?.version ?? rows[0]?.version ?? null;
  const version = useApi<SkillVersion>(picked === null ? null : skillPath(data.skill.name, `/versions/${picked}`));
  const policy = useApi<Policy>(POLICY);
  const [busy, setBusy] = useState('');
  const v = version.data;
  const row = rows.find((r) => r.version === picked);
  // copy-ok: a version comes from the New version button
  if (!rows.length) return <EmptyBlock art="skills" title="No versions" description="Publish a version to scan it." />;
  const run = async (path: string, ok: string) => {
    setBusy(path);
    const done = await notify(api(skillPath(data.skill.name, path), 'POST', {}), ok, 'Scanning\u2026');
    setBusy('');
    if (done !== undefined) { version.refresh(); onChanged(); }
  };
  const catalog = policy.data?.catalog ?? [];
  const locked = new Set(catalog.filter((r) => r.locked).map((r) => r.id));
  const titles = Object.fromEntries(catalog.map((r) => [r.id, r.title]));
  const findings = (v?.findings ?? []).filter((f) => !f.suppressed);
  const blocks = v?.scan.verdict === 'block' ? findings.filter((f) => ['critical', 'high'].includes(f.severity) || locked.has(f.rule)).length : 0;
  const sentence = !v ? '' : findings.length === 0 ? `Passed all ${catalog.length || ''} checks`.replace('  ', ' ')
    : `${findings.length} ${findings.length === 1 ? 'finding' : 'findings'}${blocks ? `, ${blocks} ${blocks === 1 ? 'blocks' : 'block'} this version` : ''}`;
  return (
    <>
      {row?.state === 'quarantined' && (
        <Alert color="red" variant="light" title="Held back">Agents never receive this version. Fix the findings, accept them, or change your scan policy.</Alert>
      )}
      <Section title="Result" description="Checked on publish, and again when rules change."
        actions={(
          <Group gap={8}>
            <Select aria-label="Version" w={120} allowDeselect={false} value={String(picked)} onChange={(x) => x && setN(Number(x))}
              data={rows.map((r) => ({ value: String(r.version), label: `Version ${r.version}` }))} />
            {admin && <Button variant="default" loading={busy.endsWith('/scan')} onClick={() => run(`/versions/${picked}/scan`, 'Scan finished')}>Scan again</Button>}
          </Group>
        )}>
        {version.error ? <ErrorBlock error={version.error} onRetry={version.reload} /> : !v ? <Loading compact /> : (
          <Stack gap={8}>
            <Group gap={12} wrap="wrap">
              <VerdictBadge verdict={v.scan.verdict} state={v.state} />
              <Text size="sm" fw={600}>{sentence}</Text>
              {v.scan.review && insights?.review && <Group gap={6}><Text size="sm" c="dimmed">Review</Text><VerdictBadge verdict={v.scan.review.verdict} /></Group>}
            </Group>
            <Text size="xs" c="dimmed">Scanned <span className="mono">{stamp(v.scan.scanned_at, 'local')}</span>, rules {v.scan.rules_version}.{' '}
              <Anchor component="button" type="button" size="xs" onClick={() => go('skill-security')}>Skill Security</Anchor> sets what blocks.</Text>
          </Stack>
        )}
      </Section>
      {v && findings.length > 0 && (
        <Section title="Findings" description="Worst first, each with its file and line.">
          <ScanFindings findings={findings} skill={data.skill.name} version={v.version} locked={locked} canSuppress={!!policy.data?.can_edit}
            titles={titles} onOpen={(file, line) => openFile(go, data.skill.name, file, line, v.version)}
            onDone={() => { version.refresh(); onChanged(); }} />
        </Section>
      )}
    </>
  );
}

function UsageTab({ name }: { name: string }) {
  const go = useGo();
  const usage = useApi<Usage>(`${SKILLS}/usage?days=30`);
  if (usage.error) return <ErrorBlock error={usage.error} onRetry={usage.reload} />;
  if (!usage.data) return <Loading />;
  const rows = usage.data.rows.filter((r) => r.name === name).sort((a, b) => b.loads - a.loads);
  const total = rows.reduce((n, r) => n + r.loads, 0);
  const agents = new Set(rows.map((r) => r.agent)).size;
  const last = rows.map((r) => r.last_at).sort().pop();
  const columns: Column<(typeof rows)[number]>[] = [
    { key: 'agent', width: '36%', title: 'Agent', render: (r) => <span className="mono">{r.agent}</span> },
    { key: 'version', width: '16%', title: 'Version', render: (r) => <span className="mono">v{r.version}</span> },
    { key: 'loads', width: '16%', align: 'right' as const, title: 'Loads', render: (r) => <span className="tabular">{r.loads.toLocaleString()}</span> },
    { key: 'last', width: '32%', title: 'Last load', render: (r) => <span className="mono" style={{ whiteSpace: 'nowrap' }}>{stamp(r.last_at, 'local')}</span> },
  ];
  return (
    <>
      {rows.length > 0 && <Summary items={[
            { label: 'Loads', info: 'Times agents loaded it.', value: total },
            { label: 'Agents', info: 'Agents that loaded it.', value: agents },
            { label: 'Last load', info: 'The most recent load.', value: last ? <span style={{ fontSize: 16, whiteSpace: 'nowrap' }}>{stamp(last, 'local')}</span> : 'Never' },
          ]} />}
    <Section title="Usage" description="Loads by agents in the last 30 days.">
      {rows.length === 0 ? (
        <EmptyBlock art="skills" title="No loads yet" description="No agent has loaded it."
          action={session.can('tokens:issue') ? <Button variant="default" onClick={() => go('connect')}>Connect an agent</Button> : undefined} />
      ) : (
        <Stack gap="md">

          <DataTable label="Usage by agent" columns={columns} rows={rows} rowKey={(r) => `${r.agent}-${r.version}`} />
        </Stack>
      )}
    </Section>
    </>
  );
}

function InsightsTab({ data, on, writer }: { data: SkillDetailData; on?: Insights; writer: boolean }) {
  const name = data.skill.name;
  const [review, setReview] = useState<ReviewResult | null>(null);
  const [suggestion, setSuggestion] = useState<{ suggestion: string; words: number } | null>(null);
  const [busy, setBusy] = useState('');
  if (!on || !(on.review || on.describe)) return <Teaser ultimate />;
  const run = async <T,>(kind: string, path: string, body: object, ok: string, set: (r: T) => void) => {
    setBusy(kind);
    const result = await notify(api<T>(skillPath(name, path), 'POST', body), ok);
    setBusy('');
    if (result !== undefined) set(result);
  };
  return (
    <>
      {on.review && (
        <Section title="Security review" description="It can only raise the result."
          actions={writer && data.latest ? (
            <Button variant="default" loading={busy === 'review'}
              onClick={() => run<ReviewResult>('review', '/review', { version: data.latest!.version }, 'Review finished', setReview)}>Run review</Button>
          ) : undefined}>
          {!review ? <Text size="sm" c="dimmed">Run a review of the latest version.</Text> : (
            <Stack gap="xs">
              <Group gap={8}><Text size="sm">Result</Text><VerdictBadge verdict={review.verdict} />
                {review.state !== 'done' && <Badge color="gray" variant="light">{review.state === 'skipped' ? 'Skipped' : 'Did not finish'}</Badge>}</Group>
              {review.risks.length === 0 && review.state === 'done' && <Text size="sm" c="dimmed">No risks found.</Text>}
              {review.risks.map((r) => (
                <Text key={r.kind} size="sm">{r.why} <Text span c="dimmed">{Math.round(r.likelihood * 100)}% likely</Text></Text>
              ))}
            </Stack>
          )}
        </Section>
      )}
      {on.describe && (
        <Section title="Description helper" description="Suggests a clearer description. Nothing is saved."
          actions={writer ? <Button variant="default" loading={busy === 'describe'}
            onClick={() => run<{ suggestion: string; words: number }>('describe', '/describe', {}, 'Suggestion ready', setSuggestion)}>Suggest</Button> : undefined}>
          {!suggestion ? <Text size="sm" c="dimmed">Ask for a suggestion, then paste it into a new version.</Text> : (
            <Stack gap="xs">
              <Text size="sm">{suggestion.suggestion}</Text>
              <Text size="xs" c="dimmed">{suggestion.words} words</Text>
            </Stack>
          )}
        </Section>
      )}
    </>
  );
}
