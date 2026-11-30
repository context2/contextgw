// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Tooltip } from '@arco-design/web-react';
import { Check, Copy } from '../icons';
import { useCopy } from './copy';

export function IdChip({ value, label }: { value: string; label?: string }) {
  const [copied, copy] = useCopy();
  return (
    <Tooltip content={copied ? 'Copied' : `Copy ${label ?? 'ID'}: ${value}`}>
      <button type="button" className="cx-id" aria-label={`Copy ${label ?? 'ID'} ${value}`}
        onClick={(e) => { e.stopPropagation(); copy(value); }} onKeyDown={(e) => e.stopPropagation()}>
        <span>{value}</span>
        {copied ? <Check size={12} /> : <Copy size={12} />}
      </button>
    </Tooltip>
  );
}
