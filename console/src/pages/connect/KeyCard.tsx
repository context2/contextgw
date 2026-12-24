// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ActionIcon, Alert, Group, TextInput, Tooltip, VisuallyHidden } from '@mantine/core';
import { useState } from 'react';
import { Check, Copy, Eye, EyeOff } from '../../icons';
import { useCopy } from '../../ui/copy';

// A fixed-length mask that keeps the last four characters, so the key can still be told apart
const mask = (token: string) => '\u2022'.repeat(16) + token.slice(-4);

// The key in a read-only field, with Show and Copy inside it
export function KeyField({ token, shown: start = false, onCopied }: { token: string; shown?: boolean; onCopied: () => void }) {
  const [shown, setShown] = useState(start);
  const [copied, copy] = useCopy();
  return (
    <>
      <TextInput label="Key" readOnly className="mono" value={shown ? token : mask(token)} rightSectionWidth={76} rightSectionPointerEvents="all"
        onFocus={(e) => { if (shown) e.currentTarget.select(); }}
        rightSection={(
          <Group gap={2} wrap="nowrap">
            <Tooltip label={shown ? 'Hide key' : 'Show key'}>
              <ActionIcon aria-label={shown ? 'Hide key' : 'Show key'} aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? <EyeOff size={14} /> : <Eye size={14} />}</ActionIcon>
            </Tooltip>
            <Tooltip label={copied ? 'Copied' : 'Copy key'}>
              <ActionIcon aria-label="Copy key" onClick={() => { copy(token); onCopied(); }}>{copied ? <Check size={14} /> : <Copy size={14} />}</ActionIcon>
            </Tooltip>
          </Group>
        )} />
      <VisuallyHidden role="status" aria-live="polite">{copied ? 'Key copied to the clipboard.' : ''}</VisuallyHidden>
    </>
  );
}

// The moment a key exists: a neutral notice with the key, shown once
export function KeyNotice({ token, name, onCopied }: { token: string; name: string; onCopied: () => void }) {
  return (
    <Alert variant="light" color="gray" icon={<Check size={18} />} title="Your key is ready. Copy it now. It is shown once." role="note">
      <KeyField token={token} shown onCopied={onCopied} />
      <span className="key-hint">For {name}. Anyone with it can use its access.</span>
    </Alert>
  );
}
