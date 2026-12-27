// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Badge, Button, Group, Text, TextInput } from '../../ui/kit';
import { useState } from 'react';
import { api } from '../../api';
import { type Column, DataTable, notify } from '../../ui';
import { type Finding, skillPath } from './types';
import { SeverityBadge } from './Verdict';

const ORDER = ['critical', 'high', 'medium', 'low'];

// The reason an admin gives to accept one finding, opened under its row
function Accept({ finding, skill, version, onDone, onClose }: { finding: Finding; skill: string; version: number; onDone: () => void; onClose: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const suppress = async () => {
    setBusy(true);
    const done = await notify(api(skillPath(skill, `/versions/${version}/suppress`), 'POST', { fingerprint: finding.fingerprint, reason }), 'Finding accepted');
    setBusy(false);
    if (done !== undefined) { onClose(); onDone(); }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (reason.trim()) void suppress(); }}>
      <Group gap={8} align="flex-end" wrap="wrap">
        <TextInput label="Why is this fine?" value={reason} onChange={(e) => setReason(e.currentTarget.value)} maxLength={200} w={360} maw="100%" />
        <Button type="submit" loading={busy} disabled={!reason.trim()}>Accept finding</Button>
        <Button variant="default" disabled={busy} onClick={onClose}>Cancel</Button>
      </Group>
    </form>
  );
}

// Findings in one table, the worst first: severity, what and why with the line it matched, where, and for an admin a way to accept it
export function ScanFindings({ findings, skill, version, locked, canSuppress, onDone, titles, onOpen }: {
  findings: Finding[]; skill: string; version: number; locked: Set<string>; canSuppress: boolean; onDone: () => void;
  titles: Record<string, string>; onOpen: (file: string, line: number) => void;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const rows = [...findings].sort((a, b) => ORDER.indexOf(a.severity) - ORDER.indexOf(b.severity) || a.file.localeCompare(b.file) || a.line - b.line);
  const columns: Column<Finding>[] = [
    { key: 'severity', title: 'Severity', width: 110, render: (f) => <SeverityBadge severity={f.severity} /> },
    { key: 'finding', title: 'Finding', width: '52%', render: (f) => (
      <div className="grid gap-1 py-1">
        <Group gap={8} wrap="wrap">
          <Text size="sm" fw={600}>{titles[f.rule] ?? f.rule}</Text>
          <Text size="xs" c="dimmed" className="mono">{f.rule}</Text>
          {f.source === 'review' && <Badge color="gray" variant="light">Review</Badge>}
          {f.suppressed && <Badge color="gray" variant="light">Accepted</Badge>}
          {locked.has(f.rule) && <Badge color="gray" variant="light">Locked</Badge>}
        </Group>
        <Text size="sm" c="dimmed">{f.why}</Text>
        {f.excerpt && <code className="finding-code">{f.excerpt}</code>}
      </div>
    ) },
    { key: 'where', title: 'Location', width: 200, render: (f) => (
      <Anchor component="button" type="button" size="xs" className="mono" onClick={() => onOpen(f.file, f.line)}>{f.file}{f.line ? `:${f.line}` : ''}</Anchor>
    ) },
    { key: 'accept', title: '', width: 110, render: (f) => (canSuppress && !locked.has(f.rule) && !f.suppressed
      ? <Button variant="default" size="sm" onClick={() => setAsking(asking === f.fingerprint ? null : f.fingerprint)}>Accept</Button> : null) },
  ];
  return (
    <DataTable label="Findings" columns={columns} rows={rows} rowKey={(f) => f.fingerprint}
      expanded={(f) => (asking === f.fingerprint
        ? <Accept finding={f} skill={skill} version={version} onDone={onDone} onClose={() => setAsking(null)} /> : null)} />
  );
}
