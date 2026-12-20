// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Tooltip } from '@mantine/core';
import { Check, Copy } from '../icons';
import { useCopy } from './copy';

export function IdChip({ value, label }: { value: string; label?: string }) {
  const [copied, copy] = useCopy();
  return (
    <Tooltip label={copied ? 'Copied' : `Copy ${label ?? 'ID'}`}>
      <button type="button" className="id-chip" aria-label={`Copy ${label ?? 'ID'} ${value}`}
        onClick={(e) => { e.stopPropagation(); copy(value); }} onKeyDown={(e) => e.stopPropagation()}>
        <span>{value}</span>
        {copied ? <Check size={12} /> : <Copy size={12} />}
      </button>
    </Tooltip>
  );
}
