// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Toasts, Kumo's: the console's notice bus feeds Kumo's toast manager, which stacks them bottom right, pauses them on hover and
// closes them on Escape. Errors stay until closed.
import { Toasty, useKumoToastManager } from '@cloudflare/kumo';
import { useEffect, useRef } from 'react';
import { type Toast as Notice, closeToast, useToasts } from './notices';

const VARIANT = { success: 'success', error: 'error', warning: 'warning', info: 'info', loading: 'default' } as const;

function Relay() {
  const manager = useKumoToastManager();
  const shown = useRef(new Map<string, { key: string; kumo: string }>());
  const toasts = useToasts();
  useEffect(() => {
    const live = new Set<string>();
    for (const t of toasts as Notice[]) {
      live.add(t.id);
      const key = `${t.id}:${t.bump}`;
      const known = shown.current.get(t.id);
      if (known?.key === key) continue;
      if (known) manager.close(known.kumo);
      const kumo = manager.add({
        title: t.title ?? t.text, description: t.title ? t.text : undefined, variant: VARIANT[t.kind], timeout: t.ms ?? 0,
        actionProps: t.action ? { children: t.action.label, onClick: t.action.run } : undefined,
        onClose: () => { if (shown.current.get(t.id)?.key === key) { shown.current.delete(t.id); closeToast(t.id); } },
      });
      shown.current.set(t.id, { key, kumo });
    }
    for (const [id, known] of shown.current) {
      if (!live.has(id)) { shown.current.delete(id); manager.close(known.kumo); }
    }
  }, [toasts, manager]);
  return null;
}

export function Toaster() {
  return <Toasty><Relay /></Toasty>;
}
