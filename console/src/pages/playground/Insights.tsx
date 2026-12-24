// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Collapse, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { EmptyBlock, Section } from '../../ui';
import { StatusBadge, type Tone } from '../../ui/status';
import type { Insights as InsightsRun } from './types';

const TONE: Record<string, Tone> = { High: 'success', Medium: 'warning', Low: 'neutral' };

// Where a question was sent and why, what each check decided, and what access rules held back
export function Insights({ insights }: { insights: InsightsRun }) {
  const [open, setOpen] = useState(true);
  const { routing = [], decisions = [], held_back: held = 0 } = insights;
  const toggle = (
    <Button variant="default" size="xs" aria-expanded={open} aria-controls="insights-body" onClick={() => setOpen(!open)}>
      {open ? 'Hide' : 'Show'}
    </Button>
  );
  return (
    <Section title={insights.title} description="Why these results were chosen." actions={toggle}>
      <Collapse expanded={open} id="insights-body">
        {!insights.available && <Text size="sm" c="dimmed">{insights.message}</Text>}
        {insights.available && !routing.length && !decisions.length && (
          // copy-ok: the search box above is the action
          <EmptyBlock art="search" title="No insights yet" description="Search to see them." />
        )}
        {insights.available && (routing.length > 0 || decisions.length > 0) && (
          <Stack gap="md">
            {routing.length > 0 && (
              <div>
                <Text size="xs" c="dimmed" mb={6}>Routed to</Text>
                <ul className="insight-list">
                  {routing.map((r) => (
                    <li key={r.space}>
                      <Text size="sm" fw={600}>{r.name}</Text>
                      {r.searched && <Badge color="gray" variant="light">Searched</Badge>}
                      <Text size="sm" c="dimmed" className="insight-note">{r.reason}</Text>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {decisions.length > 0 && (
              <div>
                <Text size="xs" c="dimmed" mb={6}>Decisions</Text>
                <ul className="insight-list">
                  {decisions.map((d) => (
                    <li key={d.policy}>
                      <Text size="sm" fw={600}>{d.policy}</Text>
                      <StatusBadge tone={TONE[d.confidence] ?? 'neutral'}>{d.confidence}</StatusBadge>
                      <Text size="sm" c="dimmed" className="insight-note">{d.summary}</Text>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <Text size="sm" c="dimmed">
              {held === 0 ? 'No passages held back by access rules.' : `${held} ${held === 1 ? 'passage' : 'passages'} held back by access rules.`}
            </Text>
          </Stack>
        )}
      </Collapse>
    </Section>
  );
}
