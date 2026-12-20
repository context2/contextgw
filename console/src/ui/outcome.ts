// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import type { AuditRecord } from '../api';
import type { Tone } from './status';

type Outcome = 'Succeeded' | 'Denied' | 'Failed';

export const outcome = (r: AuditRecord): Outcome => (!r.error ? 'Succeeded' : r.error === 'forbidden' ? 'Denied' : 'Failed');
export const OUTCOME_TONE: Record<Outcome, Tone> = { Succeeded: 'success', Denied: 'warning', Failed: 'danger' };
