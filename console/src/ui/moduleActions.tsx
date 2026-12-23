// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Installing, updating and removing a module, with the result shown on the module's own card or row: no popups, no dialogs.
import { Button, Group, Loader } from '@mantine/core';
import { type ReactNode, useCallback, useState } from 'react';
import { type Modules } from '../api';
import { Check, X } from '../icons';
import { type Done, moduleCall } from './moduleDialog';

export type Extra = Modules['extras'][number];
type Path = 'install' | 'update' | 'uninstall';
type Phase =
  | { kind: 'working'; path: Path }
  | { kind: 'done'; text: string }
  | { kind: 'error'; text: string; path: Path }
  | { kind: 'confirm' };

const VERB = { install: 'Installing', update: 'Updating', uninstall: 'Uninstalling' } as const;
export const outdated = (x: Extra) => !!x.latest && !!x.version && x.latest !== x.version;

export function useModuleActions(reload: () => void) {
  const [phases, setPhases] = useState<Record<string, Phase>>({});
  const [restart, setRestart] = useState(false);
  const set = useCallback((name: string, phase?: Phase) => setPhases((all) => {
    const next = { ...all };
    if (phase) next[name] = phase; else delete next[name];
    return next;
  }), []);
  const working = Object.values(phases).some((p) => p.kind === 'working');

  const run = useCallback(async (x: Extra, path: Path) => {
    set(x.name, { kind: 'working', path });
    try {
      const body = path === 'install' ? { extra: x.name, version: x.latest ?? undefined } : { extra: x.name };
      const version = path === 'uninstall' ? '' : ` ${x.latest ?? ''}`.trimEnd();
      const said = (done: Done) => {
        const shared = Object.entries(done.shared ?? {}).map(([pkg, mod]) => `${pkg} (with ${mod})`);
        return { title: x.title, text: path === 'uninstall' ? 'Uninstalled'
          : `${path === 'update' ? 'Updated' : 'Installed'}${version}${shared.length ? `, sharing ${shared.join(', ')}` : ''}${done.restart_required ? '. Restart the gateway to finish.' : ''}` };
      };
      const done = await moduleCall(path, body, said);
      if (done.restart_required) setRestart(true);
      set(x.name);  // the result is a toast, so the card goes back to what it was
    } catch (e) {
      const text = e instanceof TypeError ? 'The gateway did not answer. It may be restarting: try again in a moment.' : (e as Error).message;
      set(x.name, { kind: 'error', text, path });
    } finally {
      reload();
    }
  }, [reload, set]);

  return {
    phases, working, restart, run,
    ask: (x: Extra) => set(x.name, { kind: 'confirm' }),
    cancel: (x: Extra) => set(x.name),
    clear: (x: Extra) => set(x.name),
  };
}
export type ModuleActions = ReturnType<typeof useModuleActions>;

/** What is happening to this module, as one line on its card. The line is always there, so nothing moves when it fills. */
export function ModuleNote({ x, actions }: { x: Extra; actions: ModuleActions }) {
  const phase = actions.phases[x.name];
  let text = '';
  let body: ReactNode = null;
  if (phase?.kind === 'working') { text = `${VERB[phase.path]} ${x.title}. This can take a few minutes.`; body = <><Loader size={12} /> {text}</>; }
  else if (phase?.kind === 'done') { text = phase.text; body = <><Check size={13} /> {text}</>; }
  else if (phase?.kind === 'error') { text = phase.text; body = <><X size={13} /> {text}</>; }
  else if (phase?.kind === 'confirm') { text = `Uninstall ${x.title}? Its code and packages only it needs are removed.`; body = text; }
  else if (x.blocked) { text = `It ${x.blocked}.`; body = text; }
  else if (x.installed && x.uses.length) { text = `In use: ${x.uses.join(', ')}`; body = text; }
  const kind = phase?.kind ?? (x.blocked ? 'error' : 'info');
  return (
    <div className="module-note" data-kind={kind} role={phase?.kind === 'error' ? 'alert' : 'status'} title={text || undefined}>
      <span>{body}</span>
    </div>
  );
}

/** The buttons for one module: Install, Update and Uninstall, with a confirmation that opens in place. */
export function ModuleButtons({ x, actions, canInstall }: { x: Extra; actions: ModuleActions; canInstall: boolean }) {
  const phase = actions.phases[x.name];
  const working = phase?.kind === 'working';
  const other = actions.working && !working;
  const needsUpdate = !!x.version && (outdated(x) || !!x.blocked);
  if (!canInstall) return null;

  if (phase?.kind === 'confirm') {
    return (
      <Group gap={6} wrap="nowrap">
        <Button variant="default" onClick={() => actions.cancel(x)}>Cancel</Button>
        <Button color="red" onClick={() => actions.run(x, 'uninstall')}>Uninstall</Button>
      </Group>
    );
  }
  const buttons: ReactNode[] = [];
  if (!x.version) {
    buttons.push(
      <Button key="i" loading={working} disabled={other || (!x.latest)}
        onClick={() => actions.run(x, 'install')}>
        {phase?.kind === 'error' ? 'Retry' : 'Install'}
      </Button>,
    );
  } else {
    if (needsUpdate) {
      buttons.push(
        <Button key="u" loading={working && phase.path === 'update'} disabled={other}
          onClick={() => actions.run(x, 'update')}>
          Update
        </Button>,
      );
    }
    if (x.uses.length === 0) {
      buttons.push(
        <Button key="x" variant="default" className="btn-danger"
          loading={working && phase.path === 'uninstall'} disabled={other} onClick={() => actions.ask(x)}>
          Uninstall
        </Button>,
      );
    }
  }
  return <Group gap={6} wrap="nowrap">{buttons}</Group>;
}
