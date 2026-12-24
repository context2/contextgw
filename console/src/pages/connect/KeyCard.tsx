// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, VisuallyHidden } from '@mantine/core';
import { useState } from 'react';
import { Check, Copy, Eye } from '../../icons';
import { CodeBlock } from '../../ui';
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

// The moment a key exists: a neutral notice with the key, shown once
export function KeyNotice({ token, name, onCopied }: { token: string; name: string; onCopied: () => void }) {
  const [shown, setShown] = useState(true);
  return (
    <Alert variant="light" color="gray" icon={<Check size={18} />} title="Your key is ready. Copy it now. It is shown once." role="note">
      <div className="key-row">
        <div className="key-code"><CodeBlock code={shown ? token : hide(token)} copy={token} onCopy={onCopied} /></div>
        <Button variant="default" leftSection={<Eye size={16} />} aria-pressed={!shown} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</Button>
        <CopyBig value={token} label="Copy key" onCopied={onCopied} />
      </div>
      <span className="key-hint">For {name}. Anyone with it can use its access.</span>
    </Alert>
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
