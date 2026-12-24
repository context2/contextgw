// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Group } from '@mantine/core';
import { useApi } from '../../api';
import { EmptyBlock } from '../../ui';
import { Upgrade, type Usage } from '../../ui/PlanUsage';
import { PLAN_MESSAGE, ULTIMATE_MESSAGE } from './types';

// What a plan without skills sees: one message, and the way to the upgrade
export function Teaser({ ultimate }: { ultimate?: boolean }) {
  const usage = useApi<Usage>('/admin/console/usage');
  return (
    // copy-ok: the plan's own words
    <EmptyBlock art="skills" title={ultimate ? 'Skill insights' : 'Skills'} description={ultimate ? ULTIMATE_MESSAGE : PLAN_MESSAGE}
      action={usage.data ? <Group justify="center"><Upgrade usage={usage.data} /></Group> : undefined} />
  );
}
