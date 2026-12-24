// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// An organization's plan and how much of it is used, as figures; the owner may upgrade, anyone else asks them.
import { Anchor, Text } from '@mantine/core';
import { session, useApi } from '../api';
import { ExternalLink } from '../icons';
import { Summary } from '../ui';
import { Loading } from './Loading';
import { type SkillList, SKILLS } from '../pages/skills/types';
import { LimitBadge, short } from './Stat';

export interface Figure { key: string; label: string; used: number | null; limit: number | null; at_limit: string; daily: boolean }
export interface Usage { plan: string; stats: Figure[]; memory: boolean; intelligence: boolean; connectors: string[] | '*'; owner: boolean; owner_name: string | null }

export function Upgrade({ usage }: { usage: Pick<Usage, 'owner' | 'owner_name'> }) {
  const url = session.claims().billing_url;
  if (usage.owner && url) return <Anchor href={url} size="sm" fw={600}>Upgrade plan <ExternalLink size={12} /></Anchor>;
  if (usage.owner) return null;
  return <Text size="sm" c="dimmed">Ask {usage.owner_name ?? 'the owner'} to upgrade.</Text>;
}

// The cells of a Plan summary: each figure with "of N" beside it, and a badge from 80 percent of the limit
export const planCell = (label: string, info: string, used: number, cap: number | null, shown: string = short(used), capText?: string) => ({
  label, info, value: shown, badge: <LimitBadge used={used} cap={cap} />,
  extra: <span className="stat-of">{cap ? `of ${capText ?? short(cap)}` : 'No limit'}</span>,
});
const mb = (bytes: number) => Math.round(bytes / 100_000) / 10;

// The signed-in organization's plan and how much of it is used, as the standard summary card
export function PlanUsage() {
  const view = useApi<Usage>('/admin/console/usage');
  const skills = useApi<SkillList>(SKILLS);  // a plan without skills answers with an error, so no skill cells
  const usage = view.data;
  if (view.error) return null;
  if (!usage) return <Loading compact />;
  const held = skills.data?.limits;
  const cells = [
    ...usage.stats.filter((f) => f.key !== 'requests_per_minute').map((f) => planCell(f.label, f.at_limit, f.used ?? 0, f.limit)),
    ...(held?.skills ? [planCell('Skills', 'Skills your organization holds.', held.skills.used, held.skills.cap ?? null)] : []),
    ...(held?.skill_bytes ? [planCell('Skill storage, MB', 'Space the skills take.', mb(held.skill_bytes.used), held.skill_bytes.cap ? mb(held.skill_bytes.cap) : null)] : []),
  ];
  return (
    <Summary title="Plan" columns={4} items={cells} aside={(
      <>
        <Text size="sm" c="dimmed">{usage.plan}</Text>
        <Upgrade usage={usage} />
      </>
    )} />
  );
}
