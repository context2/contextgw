// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// An organization's plan and how much of it is used, as figures; the owner may upgrade, anyone else asks them.
import { Anchor, Text } from '@mantine/core';
import { session } from '../api';
import { ExternalLink } from '../icons';

export interface Figure { key: string; label: string; used: number | null; limit: number | null; at_limit: string; daily: boolean }
export interface Usage { plan: string; stats: Figure[]; memory: boolean; intelligence: boolean; connectors: string[] | '*'; owner: boolean; owner_name: string | null }

export function Upgrade({ usage }: { usage: Pick<Usage, 'owner' | 'owner_name'> }) {
  const url = session.claims().billing_url;
  if (usage.owner && url) return <Anchor href={url} size="sm" fw={600}>Upgrade plan <ExternalLink size={12} /></Anchor>;
  if (usage.owner) return null;
  return <Text size="sm" c="dimmed">Ask {usage.owner_name ?? 'the owner'} to upgrade.</Text>;
}
