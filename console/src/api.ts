// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Every call to cx goes through here: the admin token from the session, and problem details turned into errors.
import { useEffect, useRef, useState } from 'react';

const TOKEN = 'cx.console.token';

export const session = {
  token: () => sessionStorage.getItem(TOKEN) ?? '',
  signIn: (token: string) => sessionStorage.setItem(TOKEN, token.trim()),
  signOut: () => {
    sessionStorage.removeItem(TOKEN);
    window.dispatchEvent(new Event('cx:signout'));
  },
  /** With `console.demo` set, the gateway hands out an admin token, so no sign-in is needed. True if it did. */
  demo: async () => {
    const res = await fetch('/cx/v1/console/demo-token').catch(() => null);
    if (!res?.ok) return false;
    const { token } = await res.json();
    sessionStorage.setItem(TOKEN, token);
    return true;
  },
};

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(`/cx/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.token()}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) session.signOut(); // expired or revoked: back to sign-in
  if (!res.ok) throw new Error(data.detail ?? res.statusText);
  return data as T;
}

/** Load `path` and keep it in state; `reload` fetches it again, and `refresh` does too without showing a loading
 * state (for live updates). A null path loads nothing. */
export function useApi<T>(path: string | null) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [version, setVersion] = useState(0);
  const quiet = useRef(false);
  useEffect(() => {
    let current = true;
    if (path === null) {
      setState({ loading: false });
      return;
    }
    if (!quiet.current) setState((s) => ({ ...s, loading: true }));
    quiet.current = false;
    api<T>(path).then(
      (data) => current && setState({ data, loading: false }),
      (e: Error) => current && setState({ error: e.message, loading: false }),
    );
    return () => {
      current = false;
    };
  }, [path, version]);
  return {
    ...state,
    reload: () => setVersion((v) => v + 1),
    refresh: () => {
      quiet.current = true;
      setVersion((v) => v + 1);
    },
  };
}

// Live updates

type Listener = () => void;
const listeners = new Set<Listener>();
let stream: AbortController | null = null;

/** One server-sent event stream for the whole console, opened while anything listens. EventSource cannot send the
 * bearer token, so this reads the stream with fetch, and reconnects after a drop. */
function connect() {
  const controller = new AbortController();
  stream = controller;
  const retry = () => {
    if (stream === controller && listeners.size) setTimeout(() => stream === controller && connect(), 3000);
  };
  fetch('/cx/v1/admin/console/events', {
    headers: { Authorization: `Bearer ${session.token()}`, Accept: 'text/event-stream' },
    signal: controller.signal,
  }).then(async (res) => {
    if (res.status === 401) return session.signOut();
    if (!res.ok || !res.body) return retry();
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value;
      const events = buffer.split('\n\n');
      buffer = events.pop() ?? '';
      if (events.some((e) => e.split('\n').includes('event: changed'))) listeners.forEach((l) => l());
    }
    retry();
  }).catch(() => retry()); // a drop, or an abort on leaving: retry only reconnects a stream still wanted
}

/** Calls `onChange` whenever cx reports a write or a finished sync, so a page stays current without a button. */
export function useLive(onChange: () => void) {
  useEffect(() => {
    const listener = () => onChange();
    listeners.add(listener);
    if (!stream) connect();
    return () => {
      listeners.delete(listener);
      if (!listeners.size && stream) {
        stream.abort();
        stream = null;
      }
    };
  }, []); // subscribes once; `refresh` from useApi only bumps a counter, so the first one stays valid
}

// Response shapes

export interface SpaceStatus {
  space_id: string;
  name?: string;
  description?: string;
  version?: string | null;
  pinned?: boolean;
  document_count: number;
  last_updated: string | null;
  last_sync: { synced_at: string; version?: string | null; failed_connectors?: string[]; pinned?: boolean } | null;
}
export interface Status {
  spaces: SpaceStatus[];
  memories: { owner: [string, string | null]; count: number }[];
}
export interface Health {
  status: string;
  version: string;
  components: Record<string, string>;
}
export interface Versions {
  active: string | null;
  pinned: boolean;
  versions: { version: string; label: string | null; documents: number; created: string }[];
}
export interface Result {
  chunk_id: string;
  document_id: string;
  space_id: string;
  content: string;
  score: number;
  metadata: { title?: string; source_url?: string };
  flags: string[];
}
export interface GuardrailLayer {
  id: string;
  title: string;
  description: string;
  guardrails: {
    name: string; title: string; description: string; on: boolean; always: boolean; setting: string;
    settings: Record<string, string>;
  }[];
}
export interface Guardrails {
  active: string[];
  available: { name: string; extra: string | null; installed: boolean }[];
  layers: GuardrailLayer[]; // identity, authorization and request limits; content is `active`
  settings: SecuritySettings;
}
/** The guardrails before content, as the console edits them. Secrets appear only as env:NAME references. */
export interface SecuritySettings {
  issuer: string;
  audience: string;
  jwks: string;
  policy: 'grants' | 'opa';
  opa_url: string | null;
  admin: string[];
  rate_per_minute: number;
  tokens_per_day: number;
  rate_store: string | null;
  webhook_secret: string | null; // its env reference, when the console set it
  webhook_secret_set: boolean;
}
export interface Modules {
  modules: {
    module: string; kind: string; name: string; description: string; extra: string | null; installed: boolean;
    active: boolean;
  }[];
  extras: {
    name: string; title: string; description: string; packages: string[]; enables: string[]; installed: boolean;
    active: boolean;
  }[];
  install_enabled: boolean;
}
export interface AuditRecord {
  ts: string;
  request_id: string;
  agent: string;
  user: string | null;
  op: string;
  spaces: string[];
  document_ids: string[];
  policy?: { allow: string[]; deny: string[] };
  error?: string;
  trace_id?: string; // the OpenTelemetry trace the request ran in; every record has one since tracing is always on
  span_id?: string;
  [field: string]: unknown; // anything else the gateway records
}
export type SourceConfig =
  | { type: 'upload' }
  | { type: 'files'; path: string }
  | { type: 'github'; repo: string; path?: string; ref?: string; token?: string | null }
  | { type: 'confluence'; base_url: string; space_key: string; user?: string | null; token?: string | null }
  | { type: 'json'; name: string; url: string; items?: string; fields?: Record<string, string>; headers?: Record<string, string> };

export interface SpaceConfig {
  space_id: string;
  name: string;
  description: string;
  read: string[];
  write: string[];
  chunker: 'headings' | 'whole' | 'code';
  chunk_size?: number | null; // characters per chunk; none keeps the chunker's own
  chunk_overlap?: number | null; // characters repeated between neighbouring chunks
  sources: SourceConfig[];
  inherited?: number[]; // a starting space's original sources to keep, by position
}

/** One document as an admin reads it in the console; content has passed through the guardrails. */
export interface DocumentDetail {
  space_id: string;
  space_name: string;
  document_id: string;
  title: string;
  source: string | null;
  source_url: string | null;
  last_updated: string | null;
  path: string | null; // an uploaded document's file, within the space's uploads
  read: string[];
  content: string;
  flags: string[];
  chunks: { chunk_id: string; heading_path: string[]; characters: number }[];
  removable: boolean; // uploaded or pushed; a connector's document would come back on the next sync
}
export interface SpaceDetail extends Versions {
  managed: 'console' | 'config'; // created in the console, or one the gateway started with
  overridden: boolean; // a starting space that has been changed since
  editable_sources: SourceConfig[]; // the sources the console added
  inherited_sources: { index: number; type: string; target: string | null; kept: boolean }[]; // a starting space's original sources
  space_id: string;
  name: string;
  description: string;
  read: string[];
  write: string[];
  chunker: string;
  chunk_size: number | null; // set in the console; none means the chunker's own
  chunk_overlap: number | null;
  chunk_effective: { size: number | null; overlap: number | null }; // the sizes in use
  sources: { type: string; target: string | null }[];
  last_sync: SpaceStatus['last_sync'];
  documents: {
    document_id: string; title: string; source: string | null; source_url: string | null; last_updated: string | null;
    read: string[]; chunks: number;
  }[];
}
