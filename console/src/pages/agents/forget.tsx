// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { useState } from 'react';
import { api } from '../../api';
import { Confirm, type ConfirmState, notify } from '../../ui';
import { Forget } from './types';

export function useForget(refresh: () => void) {
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const forget = async (body: Forget) => {
    await notify(api('/admin/console/memories/forget', 'POST', body), 'Forgotten');
    refresh();
  };
  const ask = (body: Forget, label: string) => setConfirm({
    title: 'Forget memories?', label: 'Forget', danger: true, run: () => forget(body),
    body: `This permanently forgets ${label}.`,
  });
  return { ask, dialog: <Confirm state={confirm} onClose={() => setConfirm(null)} /> };
}
