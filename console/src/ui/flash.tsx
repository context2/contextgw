// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// A failed action, as one quiet line under the page title; a success shows in the page itself, so it adds nothing.
import { useEffect, useSyncExternalStore } from 'react';
import { AlertCircle } from '../icons';

type Kind = 'success' | 'error' | 'info';

let current: string | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function dismiss() {
  if (current) { current = null; emit(); }
}

export function flash(kind: Kind, text: string, _title?: string) {
  if (kind !== 'error') return;
  current = text;
  emit();
}

export function FlashBar() {
  const text = useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, () => current);
  useEffect(() => dismiss, []);  // a new page starts without the last page's error
  if (!text) return null;
  return (
    <p className="page-error" role="alert">
      <AlertCircle size={16} />
      <span>{text}</span>
      <button type="button" onClick={dismiss}>Dismiss</button>
    </p>
  );
}
