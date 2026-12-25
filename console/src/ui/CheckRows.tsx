// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Ordered check rows, as the Guardrails pages draw a chain: a step, an icon, the title and line, and what it is; and a stage title.
import { Box, Typography } from '@wso2/oxygen-ui';
import type { ReactNode } from 'react';

const LABEL = { fontSize: '0.875rem', fontWeight: 500, lineHeight: 1.43, color: 'text.primary' } as const;  // a check row's title
const LINE = { fontSize: '0.8125rem', lineHeight: 1.45, color: 'text.secondary', fontStyle: 'normal' } as const;

/** An ordered list of checks, one row each, with a hairline between rows; flush in its section. */
export function CheckList({ children, label, ordered = true }: { children: ReactNode; label: string; ordered?: boolean }) {
  return (
    <Box component={ordered ? 'ol' : 'ul'} aria-label={label} sx={{ m: 0, p: 0, listStyle: 'none', '& > li + li': { borderTop: 1, borderColor: 'divider' },
      '& > li:first-of-type': { pt: 0.5 }, '& > li:last-of-type': { pb: 0 } }}>
      {children}
    </Box>
  );
}

/** One check in a CheckList: its step, an icon, the title with its line, and what it is (a chip, a switch, actions). */
export function CheckRow({ step, icon, title, chip, description, end, children, dim, rowProps }: {
  step?: number | string; icon?: ReactNode; title: ReactNode; chip?: ReactNode; description?: ReactNode; end?: ReactNode;
  children?: ReactNode; dim?: boolean; rowProps?: Record<string, unknown>;
}) {
  const indent = { xs: step !== undefined ? 5 : 0, sm: (step !== undefined ? 5 : 0) + (icon ? 6.5 : 0) };
  return (
    <Box component="li" className="check-row" {...rowProps} sx={{ py: 2 }}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2 }}>
        {step !== undefined && (
          <Box aria-hidden={typeof step === 'string' || undefined} sx={{ flex: 'none', width: 24, height: 24, borderRadius: '50%', display: 'grid', placeItems: 'center',
            border: 1, borderColor: 'divider', fontSize: '0.75rem', fontVariantNumeric: 'tabular-nums', color: 'text.secondary' }}>{step}</Box>
        )}
        {icon && <Box aria-hidden="true" sx={{ flex: 'none', display: { xs: 'none', sm: 'flex' }, opacity: dim ? 0.55 : 1 }}>{icon}</Box>}
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, minHeight: 24 }}>
            <Typography component="span" sx={LABEL}>{title}</Typography>
            {chip}
          </Box>
          {description && <Typography component="div" sx={{ ...LINE, mt: 0.25 }}>{description}</Typography>}
        </Box>
        {end && <Box sx={{ flex: 'none', display: 'flex', alignItems: 'center', gap: { xs: 0, sm: 0.5 }, minHeight: 24, mt: -0.5 }}>{end}</Box>}
      </Box>
      {children && <Box sx={{ pl: indent, maxWidth: { sm: 560 } }}>{children}</Box>}
    </Box>
  );
}

// A stage's title, led by its place in the order
export function StageTitle({ step, children }: { step: number; children: ReactNode }) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'baseline', gap: 1 }}>
      <Box component="span" sx={{ color: 'text.secondary', fontWeight: 500, fontVariantNumeric: 'tabular-nums' }}>{step}.</Box>{' '}{children}
    </Box>
  );
}
