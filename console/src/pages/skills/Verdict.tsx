// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Tooltip } from '@mantine/core';
import { AlertCircle, CircleCheck, Lock } from '../../icons';
import { type Severity, SEVERITY_LABEL, VERDICT_LABEL, type Verdict, type VersionState } from './types';

const COLOR = { pass: 'green', warn: 'yellow', block: 'red', quarantined: 'red' } as const;
const ABOUT = {
  pass: 'No problems found. Agents may load it.',
  warn: 'Open warnings. Agents may still load it.',
  block: 'Blocked by a security check. Never served.',
  quarantined: 'Held back by a security check. Never served.',
};

// The scan result as a badge; a held back version reads Quarantined whatever its verdict says
export function VerdictBadge({ verdict, state }: { verdict: Verdict; state?: VersionState }) {
  const kind = state === 'quarantined' ? 'quarantined' : verdict;
  const icon = kind === 'pass' ? <CircleCheck size={12} /> : kind === 'warn' ? <AlertCircle size={12} /> : <Lock size={11} />;
  return (
    <Tooltip label={ABOUT[kind]} withArrow>
      <Badge component="span" color={COLOR[kind]} variant="light" leftSection={icon}>{VERDICT_LABEL[kind]}</Badge>
    </Tooltip>
  );
}

export function SeverityBadge({ severity }: { severity: Severity }) {
  const color = severity === 'critical' || severity === 'high' ? 'red' : severity === 'medium' ? 'yellow' : 'gray';
  return <Badge color={color} variant="light">{SEVERITY_LABEL[severity]}</Badge>;
}

const STATE = { served: 'Served', quarantined: 'Quarantined', superseded: 'Older', withdrawn: 'Withdrawn' } as const;
export function StateBadge({ state }: { state: VersionState }) {
  return <Badge color={state === 'served' ? 'green' : state === 'quarantined' ? 'red' : 'gray'} variant="light">{STATE[state]}</Badge>;
}
