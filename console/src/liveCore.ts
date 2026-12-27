// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Live updates without the browser: which topics a call depends on, the event-stream parser, backoff and the debounced hub.

export type Topic = 'spaces' | 'documents' | 'sync' | 'agents' | 'tokens' | 'orgs' | 'members' | 'invites' | 'groups' | 'profiles' | 'jobs'
  | 'modules' | 'usage' | 'plan' | 'guardrails' | 'settings' | 'users' | 'skills' | '*';

const SPACES: Topic[] = ['spaces', 'documents', 'sync'];
// Whatever a write can be: the audit log lists every one
const ANY_WRITE: Topic[] = ['usage', 'spaces', 'documents', 'agents', 'tokens', 'orgs', 'members', 'invites', 'groups', 'profiles', 'guardrails', 'settings', 'users', 'skills'];

// The first match wins, so the narrower paths come first; a path that matches none never refetches by itself
const ROUTES: [RegExp, Topic[]][] = [
  [/^\/admin\/status\b/, SPACES],
  [/^\/admin\/audit\b/, ANY_WRITE],
  [/^\/admin\/console\/spaces/, SPACES],
  [/^\/admin\/console\/skills\/usage\b/, ['skills', 'usage']],
  [/^\/admin\/console\/skills\b/, ['skills']],
  [/^\/admin\/console\/guardrails\/org\/skills\b/, ['guardrails', 'skills']],
  [/^\/admin\/console\/orgs\/[^/]+\/members/, ['members', 'invites']],
  [/^\/admin\/console\/orgs/, ['orgs', 'plan', 'members', 'spaces', 'documents']],
  [/^\/admin\/console\/usage\b/, ['usage', 'plan']],
  [/^\/admin\/console\/invites\b/, ['invites', 'members']],
  [/^\/admin\/console\/groups\b/, ['groups']],
  [/^\/admin\/console\/profiles\b/, ['profiles']],
  [/^\/admin\/console\/(agents|tokens)\b/, ['agents', 'tokens', 'usage']],
  [/^\/admin\/console\/modules\b/, ['jobs', 'modules']],
  [/^\/admin\/console\/guardrails\b/, ['guardrails', 'modules']],
  [/^\/admin\/console\/(models|runtime|playground)\b/, ['settings', 'modules']],
  [/^\/admin\/console\/(connect|grants)\b/, ['groups', 'spaces', 'agents']],
  [/^\/admin\/console\/users\b/, ['users', 'members', 'invites']],
  [/^\/admin\/console\/traces\b/, ['usage']],
  [/^\/console\/invitations\b/, ['invites']],
  [/^\/graph\b/, ['spaces', 'documents']],
  [/^\/me\/tokens\b/, ['tokens']],
  [/^\/me\b/, ['spaces', 'groups', 'members']],
  [/^\/(capabilities|intelligence)\b/, ['settings', 'modules']],
];

/** The topics whose change makes a call's answer stale. */
export function topicsFor(path: string): Topic[] {
  return ROUTES.find(([pattern]) => pattern.test(path))?.[1] ?? [];
}

interface StreamEvent { id?: string; event?: string; data?: string; retry?: number }

/** Split what arrived so far into whole events; the unfinished tail waits for the next chunk. */
export function parseEvents(buffer: string): { events: StreamEvent[]; rest: string } {
  const blocks = buffer.replace(/\r\n?/g, '\n').split('\n\n');
  const rest = blocks.pop() ?? '';
  const events: StreamEvent[] = [];
  for (const block of blocks) {
    const e: StreamEvent = {};
    for (const line of block.split('\n')) {
      if (!line || line.startsWith(':')) continue;
      const cut = line.indexOf(':');
      const field = cut < 0 ? line : line.slice(0, cut);
      const value = cut < 0 ? '' : line.slice(cut + 1).replace(/^ /, '');
      if (field === 'data') e.data = e.data === undefined ? value : `${e.data}\n${value}`;
      else if (field === 'id') e.id = value;
      else if (field === 'event') e.event = value;
      else if (field === 'retry' && /^\d+$/.test(value)) e.retry = Number(value);
    }
    if (Object.keys(e).length) events.push(e);
  }
  return { events, rest };
}

/** How long to wait before reconnecting: doubling from the server's hint, at most 30 seconds, with some spread. */
export function backoff(attempt: number, base = 3000, spread = Math.random()): number {
  return Math.round(Math.min(30_000, base * 2 ** Math.max(0, attempt)) * (0.8 + 0.4 * spread));
}

/** After two failed connections in a row the console polls instead, until the stream comes back. */
export const POLL_AFTER = 2;
export const POLL_MS = 30_000;
export const DEBOUNCE_MS = 300;

type Timers = { set: (fn: () => void, ms: number) => unknown; clear: (handle: unknown) => void };

/** Who refetches on which topic; changes within 300 ms are gathered so each view refetches once. */
export function createHub(timers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as number) }, delay = DEBOUNCE_MS) {
  const subscribers = new Set<{ fn: () => void; topics: Set<Topic> }>();
  const pending = new Set<() => void>();
  let handle: unknown = null;
  const flush = () => {
    handle = null;
    const due = [...pending];
    pending.clear();
    due.forEach((fn) => { try { fn(); } catch { /* one view's failure never stops the others */ } });
  };
  return {
    subscribe(topics: Topic[], fn: () => void): () => void {
      const entry = { fn, topics: new Set(topics) };  // the same refetch may subscribe twice, each kept apart
      subscribers.add(entry);
      return () => { subscribers.delete(entry); if (![...subscribers].some((e) => e.fn === fn)) pending.delete(fn); };
    },
    emit(topic: Topic) {
      for (const { fn, topics } of subscribers) if (topic === '*' || topics.has(topic)) pending.add(fn);
      if (pending.size && handle === null) handle = timers.set(flush, delay);
    },
    size: () => subscribers.size,
    cancel() { if (handle !== null) timers.clear(handle); handle = null; pending.clear(); },
  };
}
