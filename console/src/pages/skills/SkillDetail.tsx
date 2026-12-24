// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Badge, Button, Group, Select, Stack, Text } from '@mantine/core';
import { type ReactNode, useEffect, useState } from 'react';
import { api, download, session, useApi } from '../../api';
import { Download, Plus, RotateCcw, Trash } from '../../icons';
import {
  type Column, CodeBlock, Confirm, type ConfirmState, DataTable, EmptyBlock, ErrorBlock, Facts, Grants, Page, Section, notify, toast, useGo,
} from '../../ui';
import { IdChip } from '../../ui/IdChip';
import { Loading } from '../../ui/Loading';
import { PageTabs, type TabItem, TabPanel, goToTab, useTab } from '../../ui/PageTabs';
import { Stat, StatGrid } from '../../ui/Stat';
import { stamp } from '../../ui/stamp';
import { Grants as GrantPicker } from '../SpaceForm';
import { Markdown } from './Markdown';
import { ScanFindings } from './ScanFindings';
import { Teaser } from './Teaser';
import {
  type Insights, type Policy, POLICY, type ReviewResult, SKILLS, type SkillDetailData, type SkillList, type SkillVersion, type Usage,
  type VersionRow, isAdmin, needsPlan, sizeLabel, skillPath,
} from './types';
import { StateBadge, VerdictBadge } from './Verdict';

const TABS: TabItem[] = [
  { value: 'overview', label: 'Overview' }, { value: 'versions', label: 'Versions' }, { value: 'access', label: 'Access' },
  { value: 'security', label: 'Scan results' }, { value: 'usage', label: 'Usage' }, { value: 'insights', label: 'Insights' },
];
const sourceText = (s?: { kind: string; repo?: string; ref?: string; path?: string } | null) =>
  (s?.repo ? `${s.repo}${s.path ? `/${s.path}` : ''} at ${s.ref ?? 'main'}` : 'Uploaded in the console');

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

  const remove = () => setConfirm({
    title: `Remove ${name}?`, label: 'Remove', danger: true, body: 'Agents stop receiving it. An admin can restore it.',
    run: async () => { await api(skillPath(name), 'DELETE'); toast('success', `Removed ${name}`); go('skills'); },
  });
  if (needsPlan(view.error)) return <Page title="Skills"><Teaser /></Page>;
  return (
    <Page title={name} description={skill?.description} crumbs={[{ label: 'Skills', to: ['skills'] }, { label: name }]}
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
        <TabPanel id="skill" value={tab}>
          {tab === 'overview' && <Overview data={data} />}
          {tab === 'versions' && <Versions data={data} writer={publisher || admin} onChanged={view.refresh} setConfirm={setConfirm} />}
          {tab === 'access' && <Access data={data} writer={publisher || admin} onSaved={view.refresh} />}
          {tab === 'security' && <Security data={data} admin={admin} insights={insights.data?.insights} onChanged={view.refresh} />}
          {tab === 'usage' && <UsageTab name={name} />}
          {tab === 'insights' && <InsightsTab data={data} on={insights.data?.insights} writer={publisher || admin} />}
        </TabPanel>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

function Overview({ data }: { data: SkillDetailData }) {
  const { skill, latest } = data;
  const [open, setOpen] = useState<string | null>(null);
  const file = useApi<{ path: string; content: string; encoding: 'utf-8' | 'base64'; size: number }>(
    open && latest ? skillPath(skill.name, `/versions/${latest.version}/files/${open.split('/').map(encodeURIComponent).join('/')}`) : null);
  if (!latest) {
    return <Alert color="red" variant="light" title="Blocked">Every version is held back by a security check. Agents receive nothing.</Alert>;
  }
  const h = latest.header;
  return (
    <>
      {skill.verdict === 'warn' && <Alert color="yellow" variant="light" title="Open warnings">Agents may load it. Review the scan results.</Alert>}
      <Section title="About" description="The latest version agents receive.">
        <Facts items={[
          ['Version', <Group key="v" gap={6}><span className="mono">v{latest.version}</span><VerdictBadge verdict={latest.scan.verdict} /></Group>],
          ['Who may use it', <Grants key="g" value={skill.read} />],
          ['Size', sizeLabel(latest.size)],
          ['Source', sourceText(latest.source)],
          ['Published', <span key="p" className="mono">{stamp(latest.published_at, 'local')}</span>],
          ['Published by', latest.published_by],
          ...(h.license ? [['License', h.license] as [string, string]] : []),
          ...(h.compatibility ? [['Works with', h.compatibility] as [string, string]] : []),
          ...(h.allowed_tools ? [['Allowed tools', <span key="t" className="mono">{h.allowed_tools}</span>] as [string, ReactNode]] : []),
          ['Digest', <IdChip key="d" value={latest.digest.slice(0, 19)} label="digest" />],
        ]} />
      </Section>
      <Section title="Instructions" description="What the agent reads first.">
        <Markdown source={latest.instructions} />
      </Section>
      <Section title="Files" description={`${latest.files.length} files in this version.`}>
        <div className="skill-files">
          <div>
            {latest.files.map((f) => (
              <button key={f.path} type="button" className="skill-file" aria-current={open === f.path || undefined}
                onClick={() => setOpen(f.path)}>
                <span className="mono">{f.path}</span>
                <Text size="xs" c="dimmed" component="span">{sizeLabel(f.size)}</Text>
              </button>
            ))}
          </div>
          <div style={{ minWidth: 0 }}>
            {!open ? <Text size="sm" c="dimmed">Pick a file to read it.</Text>
              : file.error ? <ErrorBlock error={file.error} onRetry={file.reload} />
                : !file.data ? <Loading compact />
                  : file.data.encoding === 'base64' ? <Text size="sm" c="dimmed">This is not a text file. It holds {sizeLabel(file.data.size)}.</Text>
                    : <CodeBlock code={file.data.content} />}
          </div>
        </div>
      </Section>
    </>
  );
}

function Versions({ data, writer, onChanged, setConfirm }: {
  data: SkillDetailData; writer: boolean; onChanged: () => void; setConfirm: (c: ConfirmState) => void;
}) {
  const go = useGo();
  const { skill } = data;
  const rows = [...data.versions].sort((a, b) => b.version - a.version);
  const act = async (path: string, ok: string) => { await notify(api(skillPath(skill.name, path), 'POST', {}), ok); onChanged(); };
  const rollback = (v: VersionRow) => setConfirm({
    title: `Roll back to v${v.version}?`, label: 'Roll back', body: 'Agents get this version until you resume or publish.',
    run: async () => { await api(skillPath(skill.name, '/rollback'), 'POST', { version: v.version }); toast('success', `Latest is now v${v.version}`); onChanged(); },
  });
  const columns: Column<VersionRow>[] = [
    { key: 'v', title: 'Version', render: (v) => <Group gap={6}><span className="mono">v{v.version}</span>{v.version === skill.latest && <Badge color="gray" variant="light">Latest</Badge>}</Group> },
    { key: 'state', title: 'State', render: (v) => <StateBadge state={v.state} /> },
    { key: 'scan', title: 'Scan', render: (v) => <VerdictBadge verdict={v.verdict} state={v.state} /> },
    { key: 'by', title: 'Published', render: (v) => <div><Text size="sm">{v.published_by}</Text><Text size="xs" c="dimmed" className="mono">{stamp(v.published_at, 'local')}</Text></div> },
    { key: 'source', title: 'Source', render: (v) => <Text size="sm" c="dimmed">{sourceText(v.source)}</Text> },
    { key: 'size', title: 'Size', align: 'right', render: (v) => <span className="tabular">{sizeLabel(v.size)}</span> },
    {
      key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right',
      render: (v) => (v.state === 'quarantined'
        ? <Button variant="default" onClick={() => goToTab(go, 'skills', 'security', skill.name)}>See findings</Button>
        : writer && v.version !== skill.latest && (v.state === 'served' || v.state === 'superseded')
          ? <Button variant="default" leftSection={<RotateCcw size={13} />} onClick={() => rollback(v)}>Roll back</Button> : null),
    },
  ];
  return (
    <>
      {skill.pinned && (
        <Alert color="yellow" variant="light" title={`Latest is pinned to v${skill.latest}`}>
          <Group gap={8}>
            <Text size="sm">A new version or a resume brings back the newest.</Text>
            {writer && <Button variant="default" onClick={() => act('/resume', 'Latest resumed')}>Resume latest</Button>}
          </Group>
        </Alert>
      )}
      <Section title="Versions" description="Every version stays readable by number.">
        <DataTable label="Versions" columns={columns} rows={rows} rowKey={(v) => String(v.version)} />
      </Section>
    </>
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
  const rows = [...data.versions].sort((a, b) => b.version - a.version);
  const [n, setN] = useState<number | null>(null);
  const picked = n ?? rows[0]?.version ?? null;
  const version = useApi<SkillVersion>(picked === null ? null : skillPath(data.skill.name, `/versions/${picked}`));
  const policy = useApi<Policy>(POLICY);
  const [busy, setBusy] = useState('');
  const v = version.data;
  const row = rows.find((r) => r.version === picked);
  // copy-ok: a version comes from the New version button
  if (!rows.length) return <EmptyBlock art="skills" title="No versions" description="Publish a version to scan it." />;
  const run = async (path: string, ok: string, body: object = {}) => {
    setBusy(path);
    const done = await notify(api(skillPath(data.skill.name, path), 'POST', body), ok, 'Scanning…');
    setBusy('');
    if (done !== undefined) { version.refresh(); onChanged(); }
  };
  const canEdit = !!policy.data?.can_edit;
  const locked = new Set((policy.data?.catalog ?? []).filter((r) => r.locked).map((r) => r.id));
  return (
    <>
      {row?.state === 'quarantined' && (
        <Alert color="red" variant="light" title="Held back">
          Agents never receive this version. Fix the findings, accept them, or change your scan policy.
        </Alert>
      )}
      <Section title="Scan results" description="Checked on publish, and again when rules change."
        actions={(
          <Group gap={8}>
            <Select aria-label="Version" w={120} allowDeselect={false} value={String(picked)} onChange={(x) => x && setN(Number(x))}
              data={rows.map((r) => ({ value: String(r.version), label: `Version ${r.version}` }))} />
            {admin && <Button variant="default" loading={busy.endsWith('/scan')} onClick={() => run(`/versions/${picked}/scan`, 'Scan finished')}>Scan again</Button>}
          </Group>
        )}>
        {version.error ? <ErrorBlock error={version.error} onRetry={version.reload} /> : !v ? <Loading compact /> : (
          <Stack gap="md">
            <StatGrid>
              <Stat label="Critical" used={v.scan.counts.critical ?? 0} />
              <Stat label="High" used={v.scan.counts.high ?? 0} />
              <Stat label="Medium" used={v.scan.counts.medium ?? 0} />
              <Stat label="Low" used={v.scan.counts.low ?? 0} />
            </StatGrid>
            <Group gap={12} wrap="wrap">
              <VerdictBadge verdict={v.scan.verdict} state={v.state} />
              {v.scan.review && insights?.review && <Group gap={6}><Text size="sm" c="dimmed">Review</Text><VerdictBadge verdict={v.scan.review.verdict} /></Group>}
              <Text size="xs" c="dimmed">Scanned <span className="mono">{stamp(v.scan.scanned_at, 'local')}</span>, rules {v.scan.rules_version}</Text>
            </Group>
          </Stack>
        )}
      </Section>
      {v && (
        <Section title="Findings" description="Each with its file, line and reason.">
          <ScanFindings findings={v.findings ?? []} skill={data.skill.name} version={v.version} locked={locked} canSuppress={canEdit}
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
    { key: 'agent', title: 'Agent', render: (r) => <span className="mono">{r.agent}</span> },
    { key: 'version', title: 'Version', render: (r) => <span className="mono">v{r.version}</span> },
    { key: 'loads', title: 'Loads', align: 'right', render: (r) => <span className="tabular">{r.loads.toLocaleString()}</span> },
    { key: 'last', title: 'Last load', render: (r) => <span className="mono">{stamp(r.last_at, 'local')}</span> },
  ];
  return (
    <Section title="Usage" description="Loads by agents in the last 30 days.">
      {rows.length === 0 ? (
        <EmptyBlock art="skills" title="No loads yet" description="No agent has loaded it."
          action={session.can('tokens:issue') ? <Button variant="default" onClick={() => go('connect')}>Connect an agent</Button> : undefined} />
      ) : (
        <Stack gap="md">
          <StatGrid>
            <Stat label="Loads" used={total} />
            <Stat label="Agents" used={agents} />
            <Stat label="Last load" used={last ? stamp(last, 'local') : 'Never'} />
          </StatGrid>
          <DataTable label="Usage by agent" columns={columns} rows={rows} rowKey={(r) => `${r.agent}-${r.version}`} />
        </Stack>
      )}
    </Section>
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
