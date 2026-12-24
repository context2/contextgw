// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Usage as plain figures: the amount used large, its limit quiet beside it, and no bar anywhere.
import { Badge, Tooltip } from '@mantine/core';
import type { CSSProperties, ReactNode } from 'react';
import { InfoMark } from '../icons';

// 1,234 stays whole; above that 1.2k, 3.4M, so every figure reads the same way
export function short(n: number): string {
  const abs = Math.abs(n);
  if (abs < 10_000) return n.toLocaleString();
  for (const [size, unit] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'k']] as const) {
    if (abs >= size) return `${(n / size).toFixed(abs >= size * 100 ? 0 : 1).replace(/\.0$/, '')}${unit}`;
  }
  return n.toLocaleString();
}

// A figure at 80 percent of its limit, or at it, gets a badge beside its label; the numbers keep their colour
export function LimitBadge({ used, cap }: { used: number | string; cap?: number | null }) {
  if (typeof used !== 'number' || !cap) return null;
  if (used >= cap) return <Badge color="red" variant="light">Limit reached</Badge>;
  return used >= cap * 0.8 ? <Badge color="yellow" variant="light">Near limit</Badge> : null;
}

function Figure({ used, cap, unlimited }: { used: number | string; cap?: number | null; unlimited?: boolean }) {
  return (
    <>
      <span className="stat-value tabular" title={typeof used === 'number' ? used.toLocaleString() : undefined}>
        {typeof used === 'number' ? short(used) : used}
      </span>
      {cap ? <span className="stat-of" title={cap.toLocaleString()}>of {short(cap)}</span> : unlimited ? <span className="stat-of">Unlimited</span> : null}
    </>
  );
}

// One figure: a small label, the amount large, and its limit when there is one
export function Stat({ label, used, cap, unlimited, extra, hint }: {
  label: ReactNode; used: number | string; cap?: number | null; unlimited?: boolean; extra?: ReactNode; hint?: string;
}) {
  return (
    <div className="stat">
      <span className="stat-label">
        {label}
        <LimitBadge used={used} cap={cap} />
        {hint && (
          <Tooltip label={hint} multiline maw={260} withArrow events={{ hover: true, focus: true, touch: true }}>
            <button type="button" className="stat-hint" aria-label={hint}><InfoMark size={14} /></button>
          </Tooltip>
        )}
      </span>
      <span className="stat-line"><Figure used={used} cap={cap} unlimited={unlimited} /></span>
      {extra}
    </div>
  );
}

// Figures side by side: two to four columns, equal heights, hairlines between them
export function StatGrid({ children, flat, columns }: { children: ReactNode; flat?: boolean; columns?: number }) {
  const cls = ['stat-grid', flat && 'flat', columns && 'cols'].filter(Boolean).join(' ');
  return <div className={cls} style={columns ? ({ '--cols': columns } as CSSProperties) : undefined}>{children}</div>;
}

// A list of limits: the label on the left, the figure on the right
export function StatRow({ label, used, cap, unlimited, hint }: {
  label: ReactNode; used: number | string; cap?: number | null; unlimited?: boolean; hint?: string;
}) {
  return (
    <div className="stat-row">
      <span className="stat-label">
        {label}
        <LimitBadge used={used} cap={cap} />
        {hint && (
          <Tooltip label={hint} multiline maw={260} withArrow events={{ hover: true, focus: true, touch: true }}>
            <button type="button" className="stat-hint" aria-label={hint}><InfoMark size={14} /></button>
          </Tooltip>
        )}
      </span>
      <span className="stat-line"><Figure used={used} cap={cap} unlimited={unlimited} /></span>
    </div>
  );
}
