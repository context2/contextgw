// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Badge, Button, Group, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { api } from '../../api';
import { Lock } from '../../icons';
import { notify } from '../../ui';
import { type Finding, skillPath } from './types';
import { SeverityBadge } from './Verdict';

// One finding: its rule, a plain reason, the line, and for an admin a way to accept it with a reason
function FindingRow({ finding, skill, version, locked, canSuppress, onDone, title, onOpen }: {
  finding: Finding; skill: string; version: number; locked: boolean; canSuppress: boolean; onDone: () => void; title: string;
  onOpen: (file: string, line: number) => void;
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
        <Text size="sm" fw={600}>{title}</Text>
        <Text size="xs" c="dimmed" className="mono">{finding.rule}</Text>
        <Anchor component="button" type="button" size="xs" className="mono" onClick={() => onOpen(finding.file, finding.line)}>
          {finding.file}{finding.line ? `:${finding.line}` : ''}
        </Anchor>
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

// Findings grouped by severity, the worst first, each with its rule, file and line, a plain reason and, where allowed, a way to accept it
export function ScanFindings({ findings, skill, version, locked, canSuppress, onDone, titles, onOpen }: {
  findings: Finding[]; skill: string; version: number; locked: Set<string>; canSuppress: boolean; onDone: () => void;
  titles: Record<string, string>; onOpen: (file: string, line: number) => void;
}) {
  const levels = (['critical', 'high', 'medium', 'low'] as const).filter((sev) => findings.some((f) => f.severity === sev));
  return (
    <>
      {levels.map((sev) => (
        <div key={sev}>
          <div className="finding-head"><SeverityBadge severity={sev} /></div>
          {findings.filter((f) => f.severity === sev).sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line).map((f) => (
            <FindingRow key={f.fingerprint} finding={f} skill={skill} version={version} locked={locked.has(f.rule)} canSuppress={canSuppress}
              onDone={onDone} title={titles[f.rule] ?? f.rule} onOpen={onOpen} />
          ))}
        </div>
      ))}
    </>
  );
}
