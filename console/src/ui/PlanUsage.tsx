// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// An organization's plan and how much of it is used, as figures; the owner may upgrade, anyone else asks them.
import { Anchor, Text, Tooltip } from '@mantine/core';
import { session, useApi } from '../api';
import { ExternalLink, InfoMark } from '../icons';
import { type Column, DataTable, Section } from '../ui';
import { Loading } from './Loading';
import { type SkillList, SKILLS } from '../pages/skills/types';
import { short } from './Stat';

export interface Figure { key: string; label: string; used: number | null; limit: number | null; at_limit: string; daily: boolean }
export interface Usage { plan: string; stats: Figure[]; memory: boolean; intelligence: boolean; connectors: string[] | '*'; owner: boolean; owner_name: string | null }

export function Upgrade({ usage }: { usage: Pick<Usage, 'owner' | 'owner_name'> }) {
  const url = session.claims().billing_url;
  if (usage.owner && url) return <Anchor href={url} size="sm" fw={600}>Upgrade plan <ExternalLink size={12} /></Anchor>;
  if (usage.owner) return null;
  return <Text size="sm" c="dimmed">Ask {usage.owner_name ?? 'the owner'} to upgrade.</Text>;
}

export interface LimitData { key: string; label: string; info: string; used: number; cap: number | null; text?: (n: number) => string }
const mb = (bytes: number) => Math.round(bytes / 100_000) / 10;
export const mbLimit = (key: string, label: string, info: string, used: number, cap: number | null): LimitData =>
  ({ key, label, info, used: mb(used), cap: cap ? mb(cap) : null, text: (n) => `${n.toLocaleString()} MB` });

// An organization's limits as one quiet table: what is used, and what is allowed
export function PlanLimits({ plan, rows }: { plan: string; rows: LimitData[] }) {
  const show = (r: LimitData, n: number) => (r.text ? r.text(n) : short(n));
  const columns: Column<LimitData>[] = [
    {
      key: 'limit', title: 'Limit', render: (r) => (
        <span className="limit-name">{r.label}
          <Tooltip label={r.info} multiline maw={260} withArrow events={{ hover: true, focus: true, touch: true }}>
            <button type="button" className="stat-hint" aria-label={r.info}><InfoMark size={14} /></button>
          </Tooltip>
        </span>
      ),
    },
    { key: 'used', title: 'Used', align: 'right', width: 100, render: (r) => <span className="tabular" style={{ whiteSpace: 'nowrap' }}>{show(r, r.used)}</span> },
    { key: 'allowed', title: 'Allowed', align: 'right', width: 90, render: (r) => <Text size="sm" c="dimmed" component="span" className="tabular">{r.cap ? show(r, r.cap) : 'Unlimited'}</Text> },
  ];
  return (
    <Section title="Plan limits" actions={<Text size="sm" c="dimmed">{plan}</Text>}>
      <DataTable narrow label="Plan limits" columns={columns} rows={rows} rowKey={(r) => r.key} />
    </Section>
  );
}

// The signed-in organization's plan and how much of it is used
export function PlanUsage() {
  const view = useApi<Usage>('/admin/console/usage');
  const skills = useApi<SkillList>(SKILLS);  // a plan without skills answers with an error, so no skill rows
  const usage = view.data;
  if (view.error) return null;
  if (!usage) return <Loading compact />;
  const held = skills.data?.limits;
  const rows: LimitData[] = [
    ...usage.stats.filter((f) => f.key !== 'requests_per_minute').map((f) => ({ key: f.key, label: f.label, info: f.at_limit, used: f.used ?? 0, cap: f.limit })),
    ...(held?.skills ? [{ key: 'skills', label: 'Skills', info: 'Skills your organization holds.', used: held.skills.used, cap: held.skills.cap ?? null }] : []),
    ...(held?.skill_bytes ? [mbLimit('skill_bytes', 'Skill storage', 'Space the skills take.', held.skill_bytes.used, held.skill_bytes.cap ?? null)] : []),
  ];
  return <PlanLimits plan={usage.plan} rows={rows} />;
}
