// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Every call to cx goes through here: the admin token from the session, and problem details turned into errors.
import { useEffect, useState } from 'react';

const TOKEN = 'cx.console.token';

export const session = {
  token: () => sessionStorage.getItem(TOKEN) ?? '',
  signIn: (token: string) => sessionStorage.setItem(TOKEN, token.trim()),
  signOut: () => {
    sessionStorage.removeItem(TOKEN);
    window.dispatchEvent(new Event('cx:signout'));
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

/** Load `path` and keep it in state; `reload` fetches it again. */
export function useApi<T>(path: string) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let current = true;
    setState((s) => ({ ...s, loading: true }));
    api<T>(path).then(
      (data) => current && setState({ data, loading: false }),
      (e: Error) => current && setState({ error: e.message, loading: false }),
    );
    return () => {
      current = false;
    };
  }, [path, version]);
  return { ...state, reload: () => setVersion((v) => v + 1) };
}

// Response shapes

export interface SpaceStatus {
  space_id: string;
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
export interface Guardrails {
  active: string[];
  available: { name: string; extra: string | null; installed: boolean }[];
}
export interface Modules {
  modules: { module: string; kind: string; name: string; extra: string | null; installed: boolean; active: boolean }[];
  extras: { name: string; packages: string[]; installed: boolean }[];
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
}
