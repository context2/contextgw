// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// An organization's plan and how much of it is used, as figures; the owner may upgrade, anyone else asks them.
import { Anchor, Group, Stack, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { session, useApi } from '../api';
import { ExternalLink } from '../icons';
import { useGo } from '../ui';
import { Loading } from './Loading';
import { goToTab } from './PageTabs';
import { Stat, StatGrid, StatRow } from './Stat';

export interface Figure { key: string; label: string; used: number | null; limit: number | null; at_limit: string; daily: boolean }
export interface Usage { plan: string; stats: Figure[]; memory: boolean; intelligence: boolean; connectors: string[] | '*'; owner: boolean; owner_name: string | null }

const SUMMARY = ['spaces', 'documents', 'tokens', 'searches_per_day'];
export const near = (f: Figure) => f.limit !== null && f.used !== null && f.used >= f.limit * 0.8;
const name = (c: string) => c.charAt(0).toUpperCase() + c.slice(1).replace(/[-_]/g, ' ');

export function Upgrade({ usage }: { usage: Pick<Usage, 'owner' | 'owner_name'> }) {
  const url = session.claims().billing_url;
  if (usage.owner && url) return <Anchor href={url} size="sm" fw={600}>Upgrade plan <ExternalLink size={12} /></Anchor>;
  if (usage.owner) return null;
  return <Text size="sm" c="dimmed">Ask {usage.owner_name ?? 'the owner'} to upgrade.</Text>;
}

// The full view: every limit of the plan, what is used, and what happens at the limit
export function PlanUsage({ compact = false, org }: { compact?: boolean; org?: string }) {
  const view = useApi<Usage>('/admin/console/usage');
  const go = useGo();
  const usage = view.data;
  if (view.error) return null;
  if (!usage) return <Loading compact />;
  const shown = compact ? usage.stats.filter((f) => SUMMARY.includes(f.key)) : usage.stats;
  return (
    <Stack gap="sm">
      <Group justify="space-between" wrap="wrap" gap="xs">
        <Text size="sm"><Text span c="dimmed">Plan </Text><b>{usage.plan}</b></Text>
        <Group gap="md">
          {compact && org && session.can('tokens:manage') && <Anchor component="button" size="sm" onClick={() => goToTab(go, 'orgs', 'usage', org)}>See all usage</Anchor>}
          <Upgrade usage={usage} />
        </Group>
      </Group>
      <StatGrid>
        {shown.map((f) => (f.key === 'requests_per_minute'
          ? <Stat key={f.key} label={f.label} used={f.limit ?? 'Unlimited'} />
          : <Stat key={f.key} label={f.label} used={f.used ?? 0} cap={f.limit} unlimited={f.limit === null} hint={near(f) ? f.at_limit : undefined} />))}
        {!compact && <Stat label="Memory" used={usage.memory ? 'On' : 'Off'} />}
      </StatGrid>
      {!compact && (
        <Text size="sm"><Text span c="dimmed">Connectors </Text>{usage.connectors === '*' ? 'All' : usage.connectors.map(name).join(', ') || 'None'}</Text>
      )}
    </Stack>
  );
}

// The plan's figures as rows (name, then use of limit), for a section that already has its own frame; `extra` adds rows
export function PlanStats({ usage, extra }: { usage: Usage; extra?: ReactNode }) {
  return (
    <div className="plan-rows">
      {usage.stats.map((f) => (f.key === 'requests_per_minute'
        ? <StatRow key={f.key} label={f.label} used={f.limit ?? 'Unlimited'} />
        : <StatRow key={f.key} label={f.label} used={f.used ?? 0} cap={f.limit} unlimited={f.limit === null} hint={near(f) ? f.at_limit : undefined} />))}
      {extra}
    </div>
  );
}
