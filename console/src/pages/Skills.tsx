// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Anchor, Badge, Button, Group, SegmentedControl, SimpleGrid, Text } from '@mantine/core';
import { useState } from 'react';
import { api, session, useApi } from '../api';
import { ChevronRight, Info, Plus } from '../icons';
import { type Column, Confirm, type ConfirmState, DataTable, ErrorBlock, Grants, ListShell, Page, Summary, TimeAgo, useGo, useListing } from '../ui';
import { Loading } from '../ui/Loading';
import { goConnect } from './connect/link';
import { PageTabs, type TabItem, useTab } from '../ui/PageTabs';
import { SkillInsights } from './skills/Insights';
import NewSkill from './skills/NewSkill';
import SkillDetail from './skills/SkillDetail';
import { Teaser } from './skills/Teaser';
import { type SkillDetailData, type SkillList, type SkillSummary, type Usage, SKILLS, isAdmin, needsPlan, skillPath } from './skills/types';
import { VerdictBadge } from './skills/Verdict';

export default function Skills({ id }: { id?: string }) {
  if (!id) return <SkillsList />;
  if (id === 'new') return <NewSkill />;
  if (id.startsWith('version:')) return <NewVersion name={id.slice(8)} />;
  return <SkillDetail name={id} />;
}

// A new version needs the number it builds on, so the skill loads first
function NewVersion({ name }: { name: string }) {
  const view = useApi<SkillDetailData>(skillPath(name));
  if (view.error) return <Page title="New version"><ErrorBlock error={view.error} onRetry={view.reload} /></Page>;
  if (!view.data) return <Page title="New version"><Loading /></Page>;
  return <NewSkill name={name} latest={view.data.skill.latest ?? undefined} />;
}

const TABS: TabItem[] = [{ value: 'skills', label: 'Skills' }, { value: 'insights', label: 'Insights' }];
const mb = (bytes?: number) => Math.round((bytes ?? 0) / 100_000) / 10;

function SkillsList() {
  const go = useGo();
  const [shown, setShown] = useState('active');
  const [tab, setTab] = useTab(TABS);
  const view = useApi<SkillList>(`${SKILLS}?state=${shown}`);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [noted, setNoted] = useState(true);  // the MCP note closes for this visit only
  const [open, setOpen] = useState<Set<string>>(new Set());
  const usage = useApi<Usage>(`${SKILLS}/usage?days=7`);
  const toggle = (name: string) => setOpen((o) => { const n = new Set(o); if (!n.delete(name)) n.add(name); return n; });
  const admin = isAdmin(session.claims());
  const publisher = session.can('skills:publish');
  const all = view.data?.skills ?? [];
  const list = useListing(all, {
    search: (s) => [s.name, s.description],
    sorts: { name: (s) => s.name, version: (s) => s.latest ?? 0, loads: (s) => s.loads_7d, updated: (s) => s.updated_at },
    sort: ['name', 'asc'],
  });
  if (needsPlan(view.error)) return <Page title="Skills"><Teaser /></Page>;

  const restore = (s: SkillSummary) => setConfirm({
    title: `Restore ${s.name}?`, label: 'Restore', body: 'Its versions are scanned again against your policy.',
    run: async () => { await api(skillPath(s.name, '/restore'), 'POST', {}); view.refresh(); },
  });
  const columns: Column<SkillSummary>[] = [
    { key: 'caret', title: <span className="sr-only">Details</span>, width: '5%',
      render: (s) => <span className="row-caret" data-open={open.has(s.name) || undefined} aria-hidden="true"><ChevronRight size={14} /></span> },
    {
      key: 'name', title: 'Name', sortable: true, width: '41%',
      render: (s) => (
        <div style={{ minWidth: 0 }}>
          <Anchor component="button" type="button" size="sm" fw={500} onClick={(e) => { e.stopPropagation(); go('skills', s.name); }}>{s.name}</Anchor>
          <Text size="xs" c="dimmed" truncate>{s.description}</Text>
        </div>
      ),
    },
    { key: 'scan', title: 'Scan', width: '18%', render: (s) => <VerdictBadge verdict={s.verdict} state={s.latest === null ? 'quarantined' : undefined} /> },
    {
      key: 'version', title: 'Version', sortable: true, width: '18%',
      render: (s) => (
        <Group gap={6} wrap="nowrap">
          <span className="mono">{s.latest === null ? 'None' : `v${s.latest}`}</span>
          {s.quarantined > 0 && <Badge color="red" variant="light">{s.quarantined} held</Badge>}
        </Group>
      ),
    },
    { key: 'updated', title: 'Updated', sortable: true, width: '18%', render: (s) => <Text size="sm" c="dimmed" component="span"><TimeAgo iso={s.updated_at} /></Text> },
    ...(shown === 'deleted' && admin ? [{
      key: 'actions', title: <span className="sr-only">Actions</span>, align: 'right' as const, width: '12%',
      render: (s: SkillSummary) => <Button variant="default" onClick={() => restore(s)}>Restore</Button>,
    }] : []),
  ];
  const limits = view.data?.limits;
  const connected = all.some((s) => s.loads_7d > 0);  // an agent that loaded a skill is already connected
  const attention = all.filter((s) => s.verdict !== 'pass' || s.quarantined > 0).length;
  return (
    <Page title="Skills" description="Instructions your agents can load."
      tabs={<PageTabs id="skills" tabs={TABS} value={tab} onChange={setTab} />}
      actions={(
        <>
          <Button variant="default" onClick={() => go('guardrails', 'skills')}>Scan policy</Button>
          {publisher && <Button leftSection={<Plus size={14} />} onClick={() => go('skills', 'new')}>New skill</Button>}
        </>
      )}>
      {tab === 'insights' ? (view.data ? <SkillInsights on={view.data.insights} admin={admin} /> : <Loading />) : (
        <>
          {all.length > 0 && !connected && noted && (
            <Alert variant="light" color="gray" icon={<Info size={18} />} withCloseButton closeButtonLabel="Dismiss" onClose={() => setNoted(false)}>
              <Group gap="sm" justify="space-between" wrap="wrap">
                <Text size="sm">Skills reach agents through MCP.</Text>
                <Button size="compact-sm" onClick={() => goConnect(go)}>Connect an agent</Button>
              </Group>
            </Alert>
          )}
          {view.data && (
            <Summary items={[
              { label: 'Skills', info: 'Skills your organization holds.', value: limits?.skills?.used ?? all.length,
                extra: limits?.skills?.cap ? <span className="stat-of">of {limits.skills.cap}</span> : undefined },
              { label: 'Storage, MB', info: 'Space the skills take.', value: mb(limits?.skill_bytes?.used),
                extra: limits?.skill_bytes?.cap ? <span className="stat-of">of {mb(limits.skill_bytes.cap)}</span> : undefined },
              { label: 'Loads, 7 days', info: 'Times agents loaded a skill.', value: all.reduce((n, s) => n + s.loads_7d, 0) },
              { label: 'Need a look', info: 'Skills with warnings or held versions.', value: attention },
            ]} />
          )}
          <ListShell state={{ loading: view.loading, error: view.error, count: all.length, filtered: list.filtered.length }}
            search={list.search} onSearch={list.setSearch} placeholder="Search skills"
            toolbar={<SegmentedControl value={shown} onChange={setShown} aria-label="Show"
              data={[{ value: 'active', label: 'Active' }, { value: 'deleted', label: 'Removed' }]} />}
            empty={shown === 'deleted' ? { art: 'skills', title: 'Nothing removed', description: 'Removed skills wait here.' }
              : { art: 'skills', title: 'No skills yet', description: 'Agents load skills over MCP.',
                action: publisher ? <Button leftSection={<Plus size={14} />} onClick={() => go('skills', 'new')}>New skill</Button> : undefined }}>
            <DataTable label="Skills" columns={columns} rows={all} listing={list} rowKey={(s) => s.name}
              onRowClick={(s) => toggle(s.name)}
              expanded={(s) => (open.has(s.name) ? <Details skill={s} usage={usage.data} /> : null)} />
          </ListShell>
        </>
      )}
      <Confirm state={confirm} onClose={() => setConfirm(null)} />
    </Page>
  );
}

// A row opened in place: who may use the skill, and which agents loaded it this week
function Details({ skill, usage }: { skill: SkillSummary; usage?: Usage }) {
  const agents = (usage?.rows ?? []).filter((r) => r.name === skill.name).sort((a, b) => b.loads - a.loads);
  return (
    <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="lg" py="xs">
      <div>
        <Text size="sm" fw={600} mb={6}>Who may use it</Text>
        <Grants value={skill.read} />
      </div>
      <div>
        <Text size="sm" fw={600} mb={6}>Loads, 7 days</Text>
        <Text size="sm" mb={4}><b className="tabular">{skill.loads_7d.toLocaleString()}</b> in all</Text>
        {agents.map((r) => <Text key={r.agent} size="xs" c="dimmed"><span className="mono">{r.agent}</span>, {r.loads.toLocaleString()}</Text>)}
      </div>
    </SimpleGrid>
  );
}
