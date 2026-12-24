// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Group, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { api } from '../../api';
import { Lock } from '../../icons';
import { EmptyBlock, notify } from '../../ui';
import { type Finding, RANK, skillPath } from './types';
import { SeverityBadge } from './Verdict';

// One finding: its rule, a plain reason, the line, and for an admin a way to accept it with a reason
function FindingRow({ finding, skill, version, locked, canSuppress, onDone }: {
  finding: Finding; skill: string; version: number; locked: boolean; canSuppress: boolean; onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const suppress = async () => {
    setBusy(true);
    const done = await notify(api(skillPath(skill, `/versions/${version}/suppress`), 'POST', { fingerprint: finding.fingerprint, reason }),
      'Finding accepted');
    setBusy(false);
    if (done !== undefined) { setOpen(false); onDone(); }
  };
  return (
    <div className="finding">
      <Group gap={8} wrap="wrap">
        <SeverityBadge severity={finding.severity} />
        <Text size="sm" fw={600}>{finding.rule}</Text>
        <Text size="xs" c="dimmed" className="mono">{finding.file}{finding.line ? `, line ${finding.line}` : ''}</Text>
        {finding.source === 'review' && <Badge color="gray" variant="light">Review</Badge>}
        {finding.suppressed && <Badge color="gray" variant="light">Accepted</Badge>}
        {locked && <Badge color="gray" variant="light" leftSection={<Lock size={11} />}>Locked</Badge>}
      </Group>
      <Text size="sm">{finding.why}</Text>
      {finding.excerpt && <pre>{finding.excerpt}</pre>}
      {canSuppress && !locked && !finding.suppressed && (open ? (
        <form onSubmit={(e) => { e.preventDefault(); if (reason.trim()) void suppress(); }}>
          <Group gap={8} align="flex-end" wrap="wrap">
            <TextInput label="Why is this fine?" value={reason} onChange={(e) => setReason(e.currentTarget.value)} maxLength={200} w={320} maw="100%" />
            <Button type="submit" loading={busy} disabled={!reason.trim()}>Accept finding</Button>
            <Button variant="default" disabled={busy} onClick={() => setOpen(false)}>Cancel</Button>
          </Group>
        </form>
      ) : <div><Button variant="default" onClick={() => setOpen(true)}>Accept finding</Button></div>)}
    </div>
  );
}

// Findings grouped by file, the worst first, each with its line and reason
export function ScanFindings({ findings, skill, version, locked, canSuppress, onDone }: {
  findings: Finding[]; skill: string; version: number; locked: Set<string>; canSuppress: boolean; onDone: () => void;
}) {
  // copy-ok: nothing to do when a scan is clean
  if (!findings.length) return <EmptyBlock art="guardrails" title="No findings" description="This version scanned clean." />;
  const files = [...new Set(findings.map((f) => f.file))];
  const worst = (file: string) => Math.max(...findings.filter((f) => f.file === file).map((f) => RANK[f.severity]));
  return (
    <>
      {files.sort((a, b) => worst(b) - worst(a) || a.localeCompare(b)).map((file) => (
        <div key={file}>
          <Text size="sm" fw={600} className="mono" mb={4}>{file}</Text>
          {findings.filter((f) => f.file === file).sort((a, b) => RANK[b.severity] - RANK[a.severity] || a.line - b.line).map((f) => (
            <FindingRow key={f.fingerprint} finding={f} skill={skill} version={version} locked={locked.has(f.rule)}
              canSuppress={canSuppress} onDone={onDone} />
          ))}
        </div>
      ))}
    </>
  );
}
