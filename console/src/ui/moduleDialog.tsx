// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Installing and updating run at once; removing a module asks first. The call behind them.
import { api, type Modules } from '../api';
import { type ConfirmState, announce, toast } from '../ui';
import { PluginIcon } from './PluginIcon';

export type ModuleExtra = Modules['extras'][number];

export function uninstallState(x: ModuleExtra, run: () => Promise<unknown>): ConfirmState {
  return {
    icon: <PluginIcon name={x.name} kind="connector" size={44} />,
    title: `Uninstall the ${x.title} module?`,
    subtitle: x.version ? `Version ${x.version}` : undefined,
    body: 'Its code and the packages only it needed are removed from this server. You can install it again later.',
    label: 'Uninstall',
    danger: true,
    run,
  };
}

/** Calls the gateway and rejects with its message, so the open dialog can show it. */
export async function moduleCall(path: 'install' | 'update' | 'uninstall', body: object, success: string) {
  const done = await api<{ restart_required?: boolean }>(`/admin/console/modules/${path}`, 'POST', body);
  announce(success);
  return done;
}

/** The same call without a dialog behind it: a failure is reported as a notification. */
export async function moduleNow(path: 'install' | 'update', body: object, success: string, failure: string) {
  try {
    return await moduleCall(path, body, success);
  } catch (e) {
    toast('error', (e as Error).message, failure);
  }
}
