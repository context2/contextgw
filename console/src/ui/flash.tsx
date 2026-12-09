// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The result of an action, shown inside the page: one message at the top of the content. Nothing floats over the page.
import { useSyncExternalStore } from 'react';
import { CircleCheck, CircleX, Info, X } from '../icons';

type Kind = 'success' | 'error' | 'info';
interface Flash { kind: Kind; text: string; title?: string }

let current: Flash | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function dismiss() {
  clearTimeout(timer);
  if (current) { current = null; emit(); }
}

export function flash(kind: Kind, text: string, title?: string) {
  clearTimeout(timer);
  current = { kind, text, title };
  if (kind !== 'error') timer = setTimeout(dismiss, 6000);  // an error stays until it is closed
  emit();
}

const ICON = { success: <CircleCheck size={18} />, error: <CircleX size={18} />, info: <Info size={18} /> };

export function FlashBar() {
  const f = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => current);
  if (!f) return null;
  return (
    <div className="flash" data-kind={f.kind} role={f.kind === 'error' ? 'alert' : 'status'}>
      <span className="flash-icon">{ICON[f.kind]}</span>
      <span className="flash-text">{f.title && <strong>{f.title}</strong>}{f.text}</span>
      <button type="button" className="flash-close" aria-label="Dismiss" onClick={dismiss}><X size={14} /></button>
    </div>
  );
}
