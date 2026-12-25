// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Settings rows: label and line on the left, the control on the right; with choice cards, a disclosure,
// a details list, the discard dialog and an autosave status, for the connect, limits, account, organization, group and user pages.
import {
  Accordion, AccordionDetails, AccordionSummary, Box, Button as MuiButton, Checkbox, Dialog, DialogActions, DialogContent,
  DialogContentText, DialogTitle, Radio, Typography,
} from '@wso2/oxygen-ui';
import { type ReactNode, useEffect, useId, useState } from 'react';
import { Check, ChevronDown } from '../icons';
import { SettingGroup, SettingRow } from './SettingRow';

export { Inline } from './SettingRow';

/** A group of rows with hairlines between them; see SettingRow. */
export function Rows({ children }: { children: ReactNode }) {
  return <SettingGroup>{children}</SettingGroup>;
}

/** One setting, drawn by the shared SettingRow: label and line on the left, the control right; `stacked` for wide controls. */
export function Row({ label, description, htmlFor, required, children, stacked, meta }: {
  label: ReactNode; description?: ReactNode; htmlFor?: string; required?: boolean; children: ReactNode; stacked?: boolean; meta?: ReactNode;
}) {
  return <SettingRow title={label} description={description} htmlFor={htmlFor} required={required} stacked={stacked} meta={meta}>{children}</SettingRow>;
}

const SR_ONLY = { position: 'absolute', width: 1, height: 1, p: 0, m: -1, overflow: 'hidden', clip: 'rect(0 0 0 0)', whiteSpace: 'nowrap', border: 0 };
/** Keeps a field's own label for screen readers only, where the row already shows it. */
export function Bare({ children }: { children: ReactNode }) {
  return <Box sx={{ minWidth: 0, '& .MuiFormLabel-root, & .MuiInputLabel-root': SR_ONLY }}>{children}</Box>;
}

/**
 * A choice card: radio, checkbox or icon top left, the title and a line, and when chosen a 2px
 * accent edge, a light tint and a check top right.
 */
export function ToggleCard({ title, text, icon, checked, onChange, disabled, type = 'radio', name, value, children, label }: {
  title: ReactNode; text?: ReactNode; icon?: ReactNode; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean;
  type?: 'radio' | 'checkbox'; name?: string; value?: string; children?: ReactNode; label?: string;
}) {
  const control = type === 'radio'
    ? <Radio checked={checked} disabled={disabled} name={name} value={value} onChange={() => onChange(true)} size="small"
      slotProps={{ input: { 'aria-label': label } as object }} sx={{ p: 0 }} />
    : <Checkbox checked={checked} disabled={disabled} name={name} value={value} onChange={(_e: unknown, on: boolean) => onChange(on)} size="small"
      slotProps={{ input: { 'aria-label': label } as object }} sx={{ p: 0 }} />;
  return (
    <Box component="label" data-on={checked || undefined} sx={{
      position: 'relative', display: 'flex', alignItems: 'flex-start', gap: 1.5, p: 2, pr: 5, minWidth: 0, borderRadius: '12px',
      cursor: disabled ? 'not-allowed' : 'pointer', border: '2px solid', borderColor: checked ? 'primary.main' : 'divider',
      bgcolor: checked ? 'var(--surface-selected)' : 'var(--surface-card)', opacity: disabled ? 0.55 : 1,
      transition: 'border-color 150ms ease, background-color 150ms ease',
      '&:hover': disabled ? {} : { borderColor: checked ? 'primary.main' : 'text.secondary' },
      '&:has(input:focus-visible)': { outline: '2px solid var(--oxygen-palette-primary-main)', outlineOffset: 2 },
    }}>
      {icon ? (
        <>
          <Box sx={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', clip: 'rect(0 0 0 0)' }}>{control}</Box>
          <Box aria-hidden="true" sx={{ flex: 'none', display: 'grid', placeItems: 'center', width: 36, height: 36, borderRadius: '10px',
            bgcolor: 'action.hover', color: 'text.primary', '& svg': { width: 20, height: 20 } }}>{icon}</Box>
        </>
      ) : <Box sx={{ flex: 'none', display: 'flex', pt: 0.125 }}>{control}</Box>}
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography component="span" sx={{ display: 'block', fontSize: '0.875rem', fontWeight: 600, lineHeight: 1.43, color: 'text.primary' }}>{title}</Typography>
        {text && <Typography component="span" sx={{ display: 'block', mt: 0.25, fontSize: '0.8125rem', lineHeight: 1.45, color: 'text.secondary' }}>{text}</Typography>}
        {children}
      </Box>
      {checked && (
        <Box aria-hidden="true" sx={{ position: 'absolute', top: 14, right: 14, width: 20, height: 20, borderRadius: '50%', display: 'grid',
          placeItems: 'center', bgcolor: 'primary.main', color: 'primary.contrastText' }}><Check size={12} /></Box>
      )}
    </Box>
  );
}

/** Cards side by side: two columns, one on a phone; `cols` 3 for the client picker. */
export function CardGrid({ children, cols = 2, label, role = 'radiogroup' }: { children: ReactNode; cols?: 2 | 3; label: string; role?: string }) {
  return (
    <Box role={role} aria-label={label} sx={{
      display: 'grid', gap: 1.5, minWidth: 0,
      gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: `repeat(${cols}, minmax(0, 1fr))` },
    }}>{children}</Box>
  );
}

/** A disclosure with a chevron, such as More options; closed until opened. */
export function Disclosure({ title, description, children, defaultOpen = false }: {
  title: ReactNode; description?: ReactNode; children: ReactNode; defaultOpen?: boolean;
}) {
  return (
    <Accordion defaultExpanded={defaultOpen} disableGutters elevation={0} sx={{
      border: '1px solid', borderColor: 'divider', borderRadius: '12px !important', bgcolor: 'transparent', '&::before': { display: 'none' },
      overflow: 'hidden',
    }}>
      <AccordionSummary expandIcon={<ChevronDown size={18} />} sx={{ px: 2.5, minHeight: 56, bgcolor: 'transparent', '&:hover': { bgcolor: 'action.hover' }, '&.Mui-expanded': { bgcolor: 'transparent' },
        '& .MuiAccordionSummary-content': { my: 1.5, flexDirection: 'column' } }}>
        <Typography component="span" sx={{ fontSize: '0.875rem', fontWeight: 600, color: 'text.primary' }}>{title}</Typography>
        {description && <Typography component="span" sx={{ fontSize: '0.8125rem', color: 'text.secondary' }}>{description}</Typography>}
      </AccordionSummary>
      <AccordionDetails sx={{ px: 2.5, pt: 1, pb: 3, borderTop: '1px solid', borderColor: 'divider' }}>
        <Box sx={{ pt: 2 }}>{children}</Box>
      </AccordionDetails>
    </Accordion>
  );
}

/** Figures and facts as rows: the label on the left, the value on the right; stacked on a phone. */
export function DetailsList({ items, label }: { items: [ReactNode, ReactNode][]; label?: string }) {
  return (
    <Box component="dl" aria-label={label} sx={{ m: 0, minWidth: 0 }}>
      {items.map(([k, v], i) => (
        <Box key={i} sx={{
          display: 'grid', gap: { xs: 0.25, sm: 3 }, py: 1.5, alignItems: 'center',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'minmax(0, 1fr) auto' },
          '& + &': { borderTop: '1px solid', borderColor: 'divider' }, '&:first-of-type': { pt: 0 }, '&:last-of-type': { pb: 0 },
        }}>
          <Typography component="dt" sx={{ m: 0, fontSize: '0.875rem', color: 'text.secondary' }}>{k}</Typography>
          <Typography component="dd" sx={{ m: 0, fontSize: '0.875rem', color: 'text.primary', minWidth: 0, overflowWrap: 'anywhere', textAlign: { sm: 'right' }, fontVariantNumeric: 'tabular-nums' }}>{v}</Typography>
        </Box>
      ))}
    </Box>
  );
}

/** Asks before discarding: stay, or leave and lose the changes. */
export function DiscardDialog({ open, onClose, onConfirm, title = 'Discard unsaved changes?', description = 'Your changes will be lost if you leave.',
  confirm = 'Discard changes', stay = 'Keep editing' }: {
  open: boolean; onClose: () => void; onConfirm: () => void; title?: string; description?: string; confirm?: string; stay?: string;
}) {
  const id = useId();
  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth aria-labelledby={`${id}-t`} aria-describedby={`${id}-d`}>
      <DialogTitle id={`${id}-t`}>{title}</DialogTitle>
      <DialogContent><DialogContentText id={`${id}-d`}>{description}</DialogContentText></DialogContent>
      <DialogActions sx={{ px: 3, pb: 2.5, gap: 1 }}>
        <MuiButton onClick={onClose} autoFocus>{stay}</MuiButton>
        <MuiButton onClick={onConfirm} color="error" variant="contained">{confirm}</MuiButton>
      </DialogActions>
    </Dialog>
  );
}

/** A plain browser warning when the tab closes or reloads with unsaved changes; no popup inside the page. */
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);
}

/** Saving, then Saved with a check that fades after two seconds; for the header of a card that saves by itself. */
export function AutosaveStatus({ saving, savedAt, error }: { saving: boolean; savedAt: number; error?: boolean }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!savedAt) return;
    setShown(true);
    const t = window.setTimeout(() => setShown(false), 2000);
    return () => window.clearTimeout(t);
  }, [savedAt]);
  const text = saving ? 'Saving...' : error ? 'Not saved' : shown ? 'Saved' : '';
  return (
    <Typography role="status" aria-live="polite" component="span" sx={{
      display: text ? 'inline-flex' : 'none', alignItems: 'center', gap: 0.75, minHeight: 36, fontSize: '0.8125rem',
      color: error && !saving ? 'error.main' : 'text.secondary', opacity: text ? 1 : 0, transition: 'opacity 300ms ease',
    }}>
      {!saving && !error && shown && <Check size={14} />}{text}
    </Typography>
  );
}
