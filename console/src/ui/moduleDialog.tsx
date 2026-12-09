// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The dialogs for installing, updating and removing a module, and the call behind them.
import { api, type Modules } from '../api';
import { type ConfirmState, announce } from '../ui';
import { PluginIcon } from './PluginIcon';

export type ModuleExtra = Modules['extras'][number];

const list = (items: string[], none: string) => (items.length ? items.join(', ') : none);

export function installState(x: ModuleExtra, update: boolean, run: () => Promise<unknown>): ConfirmState {
  const version = x.latest ?? x.version;
  return {
    icon: <PluginIcon name={x.name} kind="connector" size={44} />,
    title: `${update ? 'Update' : 'Install'} the ${x.title} module?`,
    subtitle: [version && `Version ${version}`, update && x.version && `from ${x.version}`].filter(Boolean).join(' · ') || undefined,
    body: 'The module is downloaded from the marketplace, checked against its published hash and installed on this server. '
      + 'This can take a minute, and it stays installed.',
    details: [
      ['Adds', list(x.enables, 'Nothing by itself')],
      ['Needs', list(x.packages, 'No extra packages')],
      ['Restart', update && x.version ? 'May be needed after an update' : 'Not needed'],
    ],
    label: update ? 'Update' : 'Install',
    run,
  };
}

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
