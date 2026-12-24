// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Anchor, Button, Group, Tooltip } from '@mantine/core';
import { useState } from 'react';
import { type AuditRecord, type Status, session, useApi } from '../api';
import { CircleCheck, X } from '../icons';
import { useGo } from '../ui';

const ASKED = ['console_playground_ask', 'console_playground_search', 'my_ask', 'search', 'ask'];
const dismissKey = (org: string) => `contextgw.console.started.${org}`;
const readDismissed = (org: string) => {
  try { return localStorage.getItem(dismissKey(org)) === '1'; } catch { return false; }
};

interface Row { id: string; label: string; title: string; text: string; done: boolean; action: string; go: () => void }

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
      id: 'space', label: 'Create a space', title: 'Create your first space', text: 'Spaces hold the documents your agents search.', done: spaces.length > 0, action: 'New space',
      go: () => go('spaces', 'new'),
    },
    {
      id: 'document', label: 'Add a document', title: 'Add your first document', text: 'Upload files so agents have something to read.', done: spaces.some((x) => x.document_count > 0), action: 'Upload files',
      go: () => (withDocs ? go('spaces', withDocs.space_id) : go('spaces', 'new')),
    },
    {
      id: 'agent', label: 'Connect an agent', title: 'Connect an agent', text: 'Give an agent a token to reach your spaces.', done: (tokens.data?.tokens.length ?? 0) > 0, action: 'Connect',
      go: () => go('connect'),
    },
    {
      id: 'ask', label: 'Ask a question', title: 'Ask a question', text: 'Try the Playground to see answers with sources.', done: !!records?.some((r) => r.agent === me && ASKED.includes(r.op)),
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
    <section className="hero" aria-label="Get started">
      <div className="hero-main">
        <span className="hero-label">Get started</span>
        <h2>{next.title}</h2>
        <p>{next.text}</p>
        <Group gap={16}>
          <Button onClick={next.go}>{next.action}</Button>
          <Anchor component="button" type="button" size="sm" onClick={dismiss}>Not now</Anchor>
        </Group>
      </div>
      <div className="hero-side">
        <span className="hero-label" aria-live="polite">{done} of {rows.length} done</span>
        <ol className="hero-steps">
          {rows.map((x) => (
            <li key={x.id} data-done={x.done || undefined}>
              {x.done ? <CircleCheck size={18} className="tone-success" aria-hidden="true" /> : <span className="started-dot" aria-hidden="true" />}
              <span>{x.label}<span className="sr-only">{x.done ? ', done' : ', to do'}</span></span>
            </li>
          ))}
        </ol>
      </div>
      <Tooltip label="Dismiss">
        <ActionIcon className="hero-close" variant="subtle" size="sm" aria-label="Dismiss the checklist" onClick={dismiss}><X size={14} /></ActionIcon>
      </Tooltip>
    </section>
  );
}
