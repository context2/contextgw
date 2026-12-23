// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The call behind installing, updating and removing a module: the gateway runs it in the background and the console polls the job.
import { api } from '../api';
import { notice, updateToast } from './notices';

export type Done = { restart_required?: boolean; shared?: Record<string, string> };
interface Job { job_id: string; state: 'queued' | 'running' | 'succeeded' | 'failed'; result: Done | null; error: { code: string; detail: string } | null }

const POLL_MS = 3000;
const VERB = { install: 'Installing', update: 'Updating', uninstall: 'Uninstalling' } as const;
const wait = (ms: number) => new Promise((resolve) => { window.setTimeout(resolve, ms); });
const newKey = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`).replace(/[^A-Za-z0-9._-]/g, '');

/** Calls the gateway and rejects with its message; a job is polled until it settles, and its loading toast becomes the result. */
export async function moduleCall(path: 'install' | 'update' | 'uninstall', body: { extra: string; version?: string },
  said: (done: Done) => { text: string; title?: string }) {
  const first = await api<Done & Partial<Job>>(`/admin/console/modules/${path}`, 'POST', body, { Prefer: 'respond-async', 'Idempotency-Key': newKey() });
  if (!first.job_id || !first.state) {  // an older gateway answered when it was done
    notice({ kind: 'success', ...said(first) });
    return first as Done;
  }
  const pending = notice({ kind: 'loading', text: `${VERB[path]} ${body.extra}. This can take a few minutes.`, quiet: true });
  try {
    let job = first as Job;
    while (job.state === 'queued' || job.state === 'running') {
      await wait(POLL_MS);
      job = await api<Job>(`/admin/console/modules/jobs/${encodeURIComponent(job.job_id)}`).catch((e: Error) => {
        if (e instanceof TypeError) return job;  // the gateway may be busy or restarting: ask again
        throw e;
      });
    }
    if (job.state === 'failed') throw new Error(job.error?.detail ?? 'The module job failed');
    const done = job.result ?? {};
    updateToast(pending, { kind: 'success', ...said(done) });
    return done;
  } catch (e) {
    updateToast(pending, { kind: 'error', text: (e as Error).message, quiet: true });
    throw e;
  }
}
