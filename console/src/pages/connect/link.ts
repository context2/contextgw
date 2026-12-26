// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { setExtras } from '../../ui/context';

// Opens Connect with the skills introduction, also when Connect is already showing
export function goConnect(go: (page: string, id?: string) => void) {
  go('connect');
  setExtras({ for: 'skills' });
  window.dispatchEvent(new PopStateEvent('popstate'));
}
