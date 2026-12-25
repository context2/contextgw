// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The console's one key cap and its row of hints: symbols as symbols, named keys in capitals, labels in sentence case.
import type { ReactNode } from 'react';
import { IS_MAC } from './context';

// A shortcut with the system's modifier, written as one cap: ⌘K on a Mac, CTRL K elsewhere
export const withMod = (key: string) => (IS_MAC ? `⌘${key}` : `CTRL ${key}`);

export function KeyCap({ children, className }: { children: ReactNode; className?: string }) {
  return <kbd className={className ? `keycap ${className}` : 'keycap'}>{children}</kbd>;
}

// keys: one cap each, a combination already joined in one; or: the caps are alternatives; end: pushed to the right
export interface Hint { keys: string[]; label: string; or?: boolean; end?: boolean }

export function KeyHints({ hints, className }: { hints: Hint[]; className: string }) {
  return (
    <div className={`key-hints ${className}`} aria-hidden="true">
      {hints.map((h) => (
        <span key={h.label} className={h.end ? 'key-hint key-hint-end' : 'key-hint'}>
          <span className="key-hint-keys">
            {h.keys.map((k, i) => <span key={k} className="key-hint-key">{i > 0 && ' '}{h.or && i > 0 && <>or </>}<KeyCap>{k}</KeyCap></span>)}
          </span>
          {' '}<span className="key-hint-label">{h.label}</span>{' '}
        </span>
      ))}
    </div>
  );
}
