// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Button, Group, Progress, Stack, Text, Tooltip } from '@mantine/core';
import { useState } from 'react';
import { type AuditRecord, type Status, session, useApi } from '../api';
import { CircleCheck, X } from '../icons';
import { Panel, useGo } from '../ui';
import { InviteDialog } from './InviteDialog';
import { Loading } from './Loading';

const ASKED = ['console_playground_ask', 'console_playground_search', 'my_ask', 'search', 'ask'];
const dismissKey = (org: string) => `contextgw.console.started.${org}`;
const readDismissed = (org: string) => {
  try { return localStorage.getItem(dismissKey(org)) === '1'; } catch { return false; }
};

interface Row { id: string; label: string; done: boolean; action: string; go: () => void }

// A new organization's first steps, ticked from what the console already loads, until done or dismissed
export function GettingStarted({ records }: { records?: AuditRecord[] }) {
  const tenant = session.tenant();
  const org = session.memberships().find((m) => m.org_id === session.claims().org);  // the organization worked in
  const go = useGo();
  const [hidden, setHidden] = useState(() => !tenant || !org || readDismissed(org.org_id));
  const [inviting, setInviting] = useState(false);
  const status = useApi<Status>(hidden ? null : '/admin/status');
  const canTokens = session.can('tokens:manage');
  const tokens = useApi<{ tokens: unknown[] }>(hidden || !canTokens ? null : '/admin/console/tokens');
  if (hidden || !tenant || !org) return null;
  const spaces = status.data?.spaces ?? [];
  const me = session.claims().sub;
  const withDocs = spaces.find((x) => x.document_count > 0) ?? spaces[0];
  const rows: Row[] = [
    {
      id: 'space', label: 'Create a space', done: spaces.length > 0, action: 'New space',
      go: () => go('spaces', 'new'),
    },
    {
      id: 'document', label: 'Add a document', done: spaces.some((x) => x.document_count > 0), action: 'Upload files',
      go: () => (withDocs ? go('spaces', withDocs.space_id) : go('spaces', 'new')),
    },
    {
      id: 'agent', label: 'Connect an agent', done: (tokens.data?.tokens.length ?? 0) > 0, action: 'Connect',
      go: () => go('connect'),
    },
    {
      id: 'ask', label: 'Ask a question', done: !!records?.some((r) => r.agent === me && ASKED.includes(r.op)),
      action: 'Open Playground', go: () => go('search'),
    },
  ];
  const done = rows.filter((x) => x.done).length;
  const all = done === rows.length;
  const dismiss = () => {
    try { localStorage.setItem(dismissKey(org.org_id), '1'); } catch { /* storage may be blocked */ }
    setHidden(true);
  };
  // once the four are done, one optional step stays until it is dismissed
  const shown: Row[] = all
    ? [{
      id: 'invite', label: 'Invite a teammate', done: false, action: 'Invite people',
      go: () => setInviting(true),
    }]
    : rows;
  return (
    <Panel title={all ? 'You are set up' : 'Get started'} aside={(
      <Group gap={8}>
        <Text size="xs" c="dimmed" className="tabular" aria-live="polite">{done} of {rows.length}</Text>
        <Tooltip label="Dismiss">
          <ActionIcon variant="subtle" size="sm" aria-label="Dismiss the checklist" onClick={dismiss}>
            <X size={14} />
          </ActionIcon>
        </Tooltip>
      </Group>
    )}>
      {!status.data && !status.error ? <Loading compact /> : (
        <Stack gap={0}>
          <Progress value={(done / rows.length) * 100} size="xs" mb="sm"
            aria-label={`${done} of ${rows.length} steps done`} />
          <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {shown.map((x) => (
              <li key={x.id}>
                <Group justify="space-between" wrap="nowrap" gap="sm" py={8}>
                  <Group gap={10} wrap="nowrap" className="started-step" style={{ minWidth: 0 }}>
                    {x.done
                      ? <CircleCheck size={18} className="tone-success" aria-hidden="true" />
                      : <span className="started-dot" aria-hidden="true" />}
                    <Text size="sm" fw={500} truncate td={x.done ? 'line-through' : undefined}
                      c={x.done ? 'dimmed' : undefined}>
                      {x.label}<span className="sr-only">{x.done ? ', done' : ', to do'}</span>
                    </Text>
                  </Group>
                  {!x.done && (
                    <Button size="xs" variant="default" onClick={x.go} style={{ flexShrink: 0 }}>{x.action}</Button>
                  )}
                </Group>
              </li>
            ))}
          </ol>
        </Stack>
      )}
      <InviteDialog opened={inviting} orgs={[{ value: org.org_id, label: org.name }]}
        onClose={() => setInviting(false)} onSent={dismiss} />
    </Panel>
  );
}
