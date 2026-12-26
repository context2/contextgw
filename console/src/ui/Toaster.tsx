// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Toasts: each one a Snackbar holding an Alert with its close X, stacked bottom right, newest last, three at most.
// A toast waits while hovered or while the window is in the background, closes on Escape and leaves after its exit.
// Errors stay until closed. The Alert's look comes from the theme, the same as every notice on a page.
import { Alert, Box, CircularProgress, IconButton, Snackbar } from '@wso2/oxygen-ui';
import { X } from '../icons';
import { type SyntheticEvent, useState } from 'react';
import { Button } from './kit';
import { type Toast, closeToast, useToasts } from './notices';

const SHOWN = 3;
const SEVERITY = { success: 'success', error: 'error', warning: 'warning', info: 'info', loading: 'info' } as const;

function ToastItem({ t }: { t: Toast }) {
  const [open, setOpen] = useState(true);
  const close = (_e?: SyntheticEvent | Event | null, reason?: string) => { if (reason !== 'clickaway') setOpen(false); };
  const error = t.kind === 'error';
  // A title is the message; the text under it is a second, muted line only when both are given
  const message = t.title ?? t.text;
  const line = t.title ? t.text : '';
  return (
    <Snackbar key={t.bump} open={open} autoHideDuration={t.ms ?? null} onClose={close}
      slotProps={{ transition: { onExited: () => closeToast(t.id) } }} sx={{ position: 'static', transform: 'none', display: 'block', maxWidth: '100%' }}>
      <Alert onClose={t.kind === 'loading' ? undefined : close} severity={SEVERITY[t.kind]} role={error ? 'alert' : 'status'} aria-live={error ? 'assertive' : 'polite'}
        icon={t.kind === 'loading' ? <CircularProgress size={16} color="inherit" aria-label="Working" /> : undefined}
        action={t.action ? (
          <>
            <Button size="xs" variant="subtle" onClick={() => { t.action!.run(); close(); }}>{t.action.label}</Button>
            <IconButton aria-label="Close" onClick={() => close()}><X size={16} /></IconButton>
          </>
        ) : undefined}
        className="toast" sx={{ borderRadius: '16px', border: 'none', boxShadow: 'var(--surface-card-shadow)', minWidth: { xs: 0, sm: 340 }, maxWidth: { xs: 'none', sm: 760 }, width: { xs: '100%', sm: 'max-content' },
          '& .MuiAlert-message': { overflowWrap: 'anywhere' } }}>
        {message}
        {line && <Box component="span" sx={{ display: 'block', color: 'text.secondary', fontSize: '0.8125rem' }}>{line}</Box>}
      </Alert>
    </Snackbar>
  );
}

export function Toaster() {
  const toasts = useToasts();
  if (!toasts.length) return null;
  return (
    <Box role="region" aria-label="Notifications" className="toaster"
      sx={{ position: 'fixed', zIndex: 'snackbar', right: { xs: 16, sm: 24 }, left: { xs: 16, sm: 'auto' },
        bottom: { xs: 'calc(16px + env(safe-area-inset-bottom))', sm: 24 }, maxWidth: { sm: 'calc(100vw - 48px)' },
        display: 'flex', flexDirection: 'column', alignItems: { xs: 'stretch', sm: 'flex-end' }, gap: 1,
        '& .MuiSnackbarContent-root, & .MuiSnackbar-root': { animation: 'toast-in 150ms ease-out' },
        '@keyframes toast-in': { from: { opacity: 0, transform: 'translateY(8px)' }, to: { opacity: 1, transform: 'none' } },
        '@media (prefers-reduced-motion: reduce)': { '& .MuiSnackbar-root': { animation: 'none' } } }}>
      {toasts.slice(-SHOWN).map((t) => <ToastItem key={t.id} t={t} />)}
    </Box>
  );
}
