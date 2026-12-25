// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The one settings row: the label block on the left, the control in a fixed column at the right, an optional chip after it,
// a hairline between rows. Used by every settings page; a row narrower than 680px stacks.
import { Box, Chip, Tooltip, Typography } from '@wso2/oxygen-ui';
import { type ReactNode, useId } from 'react';

// Stacks by the width of its card, not the window, so a row beside the sidebar stacks too
const NARROW = '@container (max-width: 679.95px)';

/** A run of rows with a hairline between them, under an optional small heading. */
export function SettingGroup({ title, children }: { title?: ReactNode; children: ReactNode }) {
  return (
    <Box sx={{ minWidth: 0 }}>
      {title && (
        <Typography component="h3" sx={{ m: 0, pt: 1, pb: 0.5, fontSize: '0.75rem', fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase',
          color: 'text.secondary' }}>{title}</Typography>
      )}
      <Box sx={{ '& > .setting-row + .setting-row': { borderTop: '1px solid', borderColor: 'divider' } }}>{children}</Box>
    </Box>
  );
}

/**
 * One setting: title and a one line description on the left (up to 520px), the control right aligned in a 200 to 280px
 * column, and `meta` (a chip) after it. `stacked` puts a wide control, such as a card grid, under the label at full width.
 * `metaWidth` keeps the controls of a group in one line when their chips differ in width.
 */
export function SettingRow({ title, description, children, meta, htmlFor, required, stacked, metaWidth, controlWidth = 'minmax(200px, 280px)' }: {
  title: ReactNode; description?: ReactNode; children?: ReactNode; meta?: ReactNode; htmlFor?: string; required?: boolean; stacked?: boolean;
  metaWidth?: number; controlWidth?: string;
}) {
  const id = useId();
  const label = (
    <Box sx={{ minWidth: 0, maxWidth: 520 }}>
      <Typography id={id} component={htmlFor ? 'label' : 'div'} {...(htmlFor ? { htmlFor } : {})}
        sx={{ display: 'block', fontSize: '0.9375rem', fontWeight: 500, lineHeight: 1.4, color: 'text.primary' }}>
        {title}{required && <Box component="span" aria-hidden="true" sx={{ color: 'error.main', ml: 0.5 }}>*</Box>}
      </Typography>
      {description && <Typography component="p" sx={{ m: 0, mt: 0.25, fontSize: '0.8125rem', lineHeight: 1.45, color: 'text.secondary' }}>{description}</Typography>}
    </Box>
  );
  if (stacked) {
    return (
      <Box className="setting-row" role="group" aria-labelledby={id} sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, py: 2.5, minWidth: 0 }}>
        {label}
        <Box sx={{ minWidth: 0 }}>{children}</Box>
      </Box>
    );
  }
  const trailing = meta !== undefined || metaWidth !== undefined;
  return (
    <Box className="setting-row" sx={{ containerType: 'inline-size', minWidth: 0 }}>
    <Box role="group" aria-labelledby={id} sx={{
      display: 'grid', alignItems: 'center', columnGap: 3, rowGap: 1, py: 2.5, minHeight: 76, minWidth: 0,
      gridTemplateColumns: `minmax(0, 1fr) ${controlWidth}${trailing ? ` ${metaWidth ? `${metaWidth}px` : 'auto'}` : ''}`,
      [NARROW]: { columnGap: 1.5, gridTemplateColumns: trailing ? 'minmax(0, 200px) minmax(0, 1fr)' : 'minmax(0, 280px)', '& > :first-of-type': { gridColumn: '1 / -1' } },
    }}>
      {label}
      <Box sx={{ minWidth: 0, display: 'flex', justifyContent: 'flex-end', '& > *': { width: '100%' }, '& > .setting-inline': { width: 'auto' },
        [NARROW]: { justifyContent: 'flex-start' } }}>{children}</Box>
      {trailing && <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, justifyContent: 'flex-start', alignItems: 'center', minWidth: 0 }}>{meta}</Box>}
    </Box>
    </Box>
  );
}

/** A control that keeps its own width in the control column, such as a button or a switch; it sits at the right edge. */
export function Inline({ children }: { children: ReactNode }) {
  return <Box className="setting-inline" sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end' }}>{children}</Box>;
}

/** A small neutral outlined chip for a row's trailing column, with a tooltip saying what it means. */
export function MetaChip({ label, tip }: { label: ReactNode; tip?: string }) {
  const chip = <Chip size="small" variant="outlined" label={label} tabIndex={tip ? 0 : undefined}
    sx={{ height: 24, fontSize: '0.75rem', fontWeight: 500, color: 'text.secondary', borderColor: 'divider', fontVariantNumeric: 'tabular-nums' }} />;
  return tip ? <Tooltip title={tip} arrow>{chip}</Tooltip> : chip;
}
