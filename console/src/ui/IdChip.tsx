// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ButtonBase } from '@wso2/oxygen-ui';
import { Tooltip } from './kit';
import { Check, Copy } from '../icons';
import { useCopy } from './copy';

export function IdChip({ value, label }: { value: string; label?: string }) {
  const [copied, copy] = useCopy();
  return (
    <Tooltip label={copied ? 'Copied' : `Copy ${label ?? 'ID'}`}>
      <ButtonBase disableRipple className="id-chip" aria-label={`Copy ${label ?? 'ID'} ${value}`}
        onClick={(e) => { e.stopPropagation(); copy(value); }} onKeyDown={(e) => e.stopPropagation()}>
        <span>{value}</span>
        {copied ? <Check size={12} /> : <Copy size={12} />}
      </ButtonBase>
    </Tooltip>
  );
}
