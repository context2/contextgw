// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Button, Group, Text, Tooltip } from '@mantine/core';
import { useState } from 'react';
import { type AuditRecord, type Status, session, useApi } from '../api';
import { X } from '../icons';
import { useGo } from '../ui';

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
  const next = rows.find((x) => !x.done);
  const dismiss = () => {
    try { localStorage.setItem(dismissKey(org.org_id), '1'); } catch { /* storage may be blocked */ }
    setHidden(true);
  };
  if (!status.data || !next) return null;  // nothing to show while loading, or once every step is done
  return (
    <div className="started-bar" role="region" aria-label="Get started">
      <Group gap={12} wrap="wrap">
        <Text size="sm" fw={600}>Get started</Text>
        <Text size="sm">Next: {next.label}</Text>
        <Button size="xs" variant="default" onClick={next.go}>{next.action}</Button>
      </Group>
      <Group gap={8}>
        <Text size="xs" c="dimmed" className="tabular" aria-live="polite">{done} of {rows.length} done</Text>
        <Tooltip label="Dismiss">
          <ActionIcon variant="subtle" size="sm" aria-label="Dismiss the checklist" onClick={dismiss}><X size={14} /></ActionIcon>
        </Tooltip>
      </Group>
    </div>
  );
}
