// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, VisuallyHidden } from '@mantine/core';
import { useState } from 'react';
import { Check, Copy, Eye, Info } from '../../icons';
import { useCopy } from '../../ui/copy';

// The big copy button: says Copied with a check, and tells screen readers
export function CopyBig({ value, label = 'Copy', onCopied, size = 'md' }: { value: string; label?: string; onCopied: () => void; size?: 'sm' | 'md' }) {
  const [copied, copy] = useCopy();
  return (
    <>
      <Button size={size} variant={copied ? 'default' : 'filled'} leftSection={copied ? <Check size={16} /> : <Copy size={16} />}
        onClick={() => { copy(value); onCopied(); }}>{copied ? 'Copied' : label}</Button>
      <VisuallyHidden role="status" aria-live="polite">{copied ? `${label} done. Copied to the clipboard.` : ''}</VisuallyHidden>
    </>
  );
}

const hide = (token: string) => '•'.repeat(Math.min(token.length, 36));

// The moment a key exists: shown once, large, and easy to copy
export function KeyCard({ token, name, onCopied }: { token: string; name: string; onCopied: () => void }) {
  const [shown, setShown] = useState(true);
  return (
    <>
      <div className="ready">
        <span className="ready-mark" aria-hidden="true"><Check size={20} /></span>
        <div>
          <h2 tabIndex={-1} id="step-title">Your key is ready</h2>
          <p>For {name}. Now pick where to use it.</p>
        </div>
      </div>
      <Alert variant="light" color="blue" icon={<Info size={18} />} title="Copy it now. It is shown once." role="note">
        Keep it somewhere safe. You can make a new one at any time.
      </Alert>
      <div className="key-card">
        <label htmlFor="new-key" className="key-label">Key</label>
        <div className="key-row">
          <input id="new-key" className="key-field mono" readOnly value={shown ? token : hide(token)} onFocus={(e) => { if (shown) e.currentTarget.select(); }} />
          <Button size="md" variant="default" leftSection={<Eye size={16} />} aria-pressed={!shown} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</Button>
          <CopyBig value={token} label="Copy key" onCopied={onCopied} />
        </div>
      </div>
    </>
  );
}

// A compact reminder of the key, with Copy and Show
export function KeyStrip({ token, onCopied }: { token: string; onCopied: () => void }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="key-strip">
      <b>Your key</b>
      <span className="mono key-strip-value">{shown ? token : hide(token)}</span>
      <Button size="compact-sm" variant="default" leftSection={<Eye size={14} />} aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</Button>
      <CopyBig size="sm" value={token} label="Copy" onCopied={onCopied} />
    </div>
  );
}
