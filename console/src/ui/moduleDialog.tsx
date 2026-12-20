// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The call behind installing, updating and removing a module.
import { api } from '../api';

/** Calls the gateway and rejects with its message. */
export async function moduleCall(path: 'install' | 'update' | 'uninstall', body: object) {
  return api<{ restart_required?: boolean; shared?: Record<string, string> }>(`/admin/console/modules/${path}`, 'POST', body);
}
