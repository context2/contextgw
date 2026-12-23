// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Group, SimpleGrid, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { CircleCheck, X } from '../icons';
import { useState } from 'react';
import { type AuditRecord, type Status, session, useApi } from '../api';
import { Panel, useGo } from '../ui';
import { Loading } from './Loading';

const ASKED = ['console_playground_ask', 'console_playground_search', 'my_ask', 'search', 'ask'];
const dismissKey = (org: string) => `contextgw.console.started.${org}`;
const readDismissed = (org: string) => { try { return localStorage.getItem(dismissKey(org)) === '1'; } catch { return false; } };

// A new workspace's first steps, ticked from what the console already knows, until all are done or it is dismissed
export function GettingStarted({ records }: { records?: AuditRecord[] }) {
  const tenant = session.tenant();
  const go = useGo();
  const [hidden, setHidden] = useState(() => !tenant || readDismissed(tenant.org_id));
  const status = useApi<Status>(hidden ? null : '/admin/status');
  const tokens = useApi<{ tokens: unknown[] }>(hidden || !session.can('tokens:manage') ? null : '/admin/console/tokens');
  if (hidden || !tenant) return null;
  const spaces = status.data?.spaces ?? [];
  const me = session.claims().sub;
  const steps = [
    { label: 'Create a space', done: spaces.length > 0, page: 'spaces' },
    { label: 'Add documents', done: spaces.some((x) => x.document_count > 0), page: 'spaces' },
    { label: 'Issue a token for an agent', done: (tokens.data?.tokens.length ?? 0) > 0, page: 'connect' },
    { label: 'Ask a question in the Playground', done: !!records?.some((r) => r.agent === me && ASKED.includes(r.op)), page: 'search' },
  ];
  const left = steps.filter((x) => !x.done).length;
  if (status.data && left === 0) return null;
  const dismiss = () => { try { localStorage.setItem(dismissKey(tenant.org_id), '1'); } catch { /* storage may be blocked */ } setHidden(true); };
  return (
    <Panel title="Getting started" aside={(
      <Group gap={8}>
        <Text size="xs" c="dimmed" className="tabular">{steps.length - left} of {steps.length} done</Text>
        <Tooltip label="Dismiss"><ActionIcon variant="subtle" size="sm" aria-label="Dismiss getting started" onClick={dismiss}><X size={14} /></ActionIcon></Tooltip>
      </Group>
    )}>
      {!status.data && !status.error ? <Loading compact /> : (
        <SimpleGrid cols={{ base: 1, sm: 2, lg: 4 }} spacing="sm">
          {steps.map((x) => (
            <UnstyledButton key={x.label} className="choice started-step" data-done={x.done || undefined} onClick={() => go(x.page)}>
              {x.done ? <CircleCheck size={18} className="tone-success" aria-hidden="true" /> : <span className="started-dot" aria-hidden="true" />}
              <Text size="sm" fw={500} td={x.done ? 'line-through' : undefined} c={x.done ? 'dimmed' : undefined}>{x.label}</Text>
              <span className="sr-only">{x.done ? ', done' : ', to do'}</span>
            </UnstyledButton>
          ))}
        </SimpleGrid>
      )}
    </Panel>
  );
}
