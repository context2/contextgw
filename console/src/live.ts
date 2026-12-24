// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// One live connection per tab: change events from the gateway make the views that show that data refetch.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { session } from './api';
import { POLL_AFTER, POLL_MS, type Topic, backoff, createHub, parseEvents } from './liveCore';
import { remember } from './ui/notices';

export type { Topic } from './liveCore';
export type LiveState = 'off' | 'connecting' | 'live' | 'retrying' | 'polling' | 'paused';

const EVENTS = '/cx/v1/admin/console/events';
const DEMO = import.meta.env.VITE_DEMO === '1';
const CLAIMS: Topic[] = ['invites', 'members', 'orgs', 'plan'];  // what the session's own claims show

const hub = createHub();
const watchers = new Set<() => void>();
let state: LiveState = 'off';
let controller: AbortController | null = null;
let lastId: string | null = null;
let retryMs = 3000;
let failures = 0;
let attempt = 0;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
let claimsVersion = 0;
let started = false;

function setState(next: LiveState) {
  if (next === state) return;
  state = next;
  watchers.forEach((w) => w());
}

function received(topic: Topic, org: string | null) {
  hub.emit(topic);
  if (topic === 'plan' && org && org === session.claims().org) {
    remember({ kind: 'info', topic: 'Plan', title: 'Plan updated', text: 'The plan of this organization changed.', page: 'account' });
  }
}

function connect() {
  if (controller || document.hidden) return;
  const mine = new AbortController();
  controller = mine;
  if (state !== 'polling') setState(failures ? 'retrying' : 'connecting');
  const headers: Record<string, string> = { 'X-CX-Console': '1', Accept: 'text/event-stream' };
  if (lastId) headers['Last-Event-ID'] = lastId;
  fetch(EVENTS, { headers, signal: mine.signal, cache: 'no-store', credentials: 'same-origin' }).then(async (res) => {
    if (res.status === 401) { stop(); session.expired(); return; }
    if (!res.ok || !res.body) throw new Error(`live updates answered ${res.status}`);
    failures = 0;
    attempt = 0;
    stopPolling();
    setState('live');
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const { events, rest } = parseEvents(buffer + value);
      buffer = rest;
      for (const e of events) {
        if (e.retry) retryMs = e.retry;
        if (e.id) lastId = e.id;
        if (e.event !== 'change' || !e.data) continue;
        try {
          const body = JSON.parse(e.data) as { topic: Topic; org: string | null };
          received(body.topic, body.org);
        } catch { /* a line it cannot read is skipped */ }
      }
    }
    throw new Error('live updates ended');
  }).catch(() => {
    if (controller !== mine) return;  // stopped on purpose: hidden, signed out or unmounted
    controller = null;
    failures += 1;
    if (failures >= POLL_AFTER) startPolling();
    else setState('retrying');
    retryTimer = setTimeout(() => { retryTimer = null; connect(); }, backoff(attempt++, retryMs));
  });
}

function startPolling() {
  setState('polling');
  if (!pollTimer) pollTimer = setInterval(() => { if (!document.hidden) hub.emit('*'); }, POLL_MS);
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

function stop() {
  const was = controller;
  controller = null;
  was?.abort();
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  stopPolling();
}

function visibility() {
  if (document.hidden) {
    stop();
    setState('paused');
    return;
  }
  hub.emit('*');  // one refetch for whatever changed while the tab was hidden
  failures = 0;
  attempt = 0;
  connect();
}

async function reloadClaims() {
  const before = session.claims().invitations ?? 0;
  if (!(await session.load())) return;
  claimsVersion += 1;
  window.dispatchEvent(new Event('contextgw:claims'));
  if ((session.claims().invitations ?? 0) > before) {
    remember({ kind: 'info', topic: 'Invitations', title: 'New invitation', text: 'You were invited to an organization.', page: 'account' });
  }
}

/** Open the tab's live connection once the session is loaded; the returned function closes it. */
export function startLive(): () => void {
  if (DEMO || started) return () => {};
  started = true;
  const unsubscribe = hub.subscribe(CLAIMS, () => { void reloadClaims(); });
  document.addEventListener('visibilitychange', visibility);
  if (document.hidden) setState('paused');
  else connect();
  return () => {
    started = false;
    unsubscribe();
    document.removeEventListener('visibilitychange', visibility);
    stop();
    hub.cancel();
    setState('off');
  };
}

/** Refetch when any of these topics changes, at most once per 300 ms; the newest `refetch` is the one called. */
export function useLive(topics: Topic[], refetch: () => void) {
  const latest = useRef(refetch);
  latest.current = refetch;
  const key = topics.join(',');
  useEffect(() => {
    if (!key) return;
    return hub.subscribe(key.split(',') as Topic[], () => latest.current());
  }, [key]);
}

const subscribe = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };
/** The connection's state, for the status dot. */
export const useLiveState = () => useSyncExternalStore(subscribe, () => state);

const claimsSubscribe = (w: () => void) => { window.addEventListener('contextgw:claims', w); return () => window.removeEventListener('contextgw:claims', w); };
/** Rerenders when the session's claims were read again, e.g. after an invitation arrived. */
export const useClaims = () => useSyncExternalStore(claimsSubscribe, () => claimsVersion);
