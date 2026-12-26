// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { useCallback, useEffect, useRef, useState } from 'react';
import { consoleHref, parsePath, routeHref, setOrgSource } from './ui/context';
import { onTopic, useLive as useLiveTopics } from './live';
import { type Topic, topicsFor } from './liveCore';

const CLAIMS = 'contextgw.console.claims';

// A person's own account: whether they own it, how many organizations it has and may have, and whether it has none yet
interface Tenant { owner: boolean; onboarded: boolean; limit_orgs: number | null; orgs: number; needs_org: boolean }
// An organization a person may work in: one they created, or one they joined
export interface Membership { org_id: string; tenant: string; name: string; relation: 'owner' | 'member'; role: string; joined_at: string | null; plan?: string }
// created_at and invited_by_name are optional: shown when the gateway sends them
export interface Invitation { org_id: string; name: string; tenant: string | null; tenant_name: string | null; role: string; invited_by: string | null; expires_at: number;
  created_at?: number | null; invited_by_name?: string | null }
interface Claims {
  sub?: string; email?: string; name?: string; groups?: string[]; roles?: string[]; role?: string; admin?: boolean; permissions?: string[];
  act?: { sub?: string }; jti?: string; org?: string | null; tenant?: Tenant | null; home?: string | null; memberships?: Membership[];
  invitations?: number; default_org?: string | null; billing_url?: string | null; sso?: boolean; uid?: string | null;
}

/** An error from the gateway, with its HTTP status and stable code (quota_exceeded, not_found, ...). */
export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: string) { super(message); }
}

// What a person reads when the gateway gave no words of its own, by HTTP status
const PLAIN: Record<number, string> = {
  400: 'That request was not valid.', 403: 'You do not have access to this.', 404: 'This no longer exists.',
  409: 'That clashes with something that already exists.', 413: 'That is too large.',
  422: 'Some values are not valid.', 429: 'Too many requests. Try again in a moment.',
};
function reason(data: { detail?: unknown }, status: number): string {
  const said = data.detail;
  if (typeof said === 'string' && said.trim()) return said;
  const first = Array.isArray(said) ? said.find((x) => typeof x?.msg === 'string') : undefined;
  if (first) return String(first.msg).replace(/^Value error, /, '');
  return PLAIN[status] ?? (status >= 500 ? 'The service had a problem. Try again shortly.' : 'Something went wrong. Try again.');
}
// A fetch that never fails with the browser's own words when the network is down
const reach = (url: string, init?: RequestInit) => fetch(url, init).catch(() => {
  throw new ApiError('Could not reach the service. Check your connection and try again.', 0);
});

const MARKER = { 'X-CX-Console': '1' };
const ORG = 'contextgw.console.org';
// The organization a platform admin works inside; sent with every call, and ignored by the gateway for anyone else
export const chosenOrg = {
  get: () => { try { return sessionStorage.getItem(ORG); } catch { return null; } },
  set: (id: string | null) => {
    forgetAnswers();
    try { if (id) sessionStorage.setItem(ORG, id); else sessionStorage.removeItem(ORG); } catch { /* storage may be blocked */ }
  },
};
const marked = (): Record<string, string> => { const id = chosenOrg.get(); return id ? { ...MARKER, 'X-CX-Org': id } : MARKER; };
const DEMO = import.meta.env.VITE_DEMO === '1';  // built with sample data and no gateway behind it
// Demo persona, kept for the visit: ?persona=customer (or ?tenant, VITE_DEMO_TENANT=1), ?tenant=new, ?persona=operator
const DEMO_TENANT: '' | 'yes' | 'new' = !DEMO ? '' : (() => {
  const fallback = import.meta.env.VITE_DEMO_TENANT === '1' ? 'yes' : '';
  try {
    const query = new URLSearchParams(window.location.search);
    const persona = query.get('persona');
    const asked = query.get('tenant') ?? (persona === 'customer' ? 'yes' : persona === 'operator' ? 'no' : null);
    if (asked !== null) sessionStorage.setItem('contextgw.demo.tenant', asked === 'new' ? 'new' : asked === 'no' ? '' : 'yes');
    return (sessionStorage.getItem('contextgw.demo.tenant') ?? fallback) as '' | 'yes' | 'new';
  } catch { return fallback; }
})();
export const demoTenant = () => DEMO_TENANT;

// What a signed-in person's role allows; the gateway checks every call again, so this only decides what to show
const DEMO_PERMISSIONS = ['me:view', 'overview:view', 'spaces:view', 'spaces:create', 'spaces:manage', 'spaces:delete', 'spaces:content', 'spaces:people', 'agents:own', 'agents:view', 'agents:manage', 'agents:impersonate',
  'tokens:issue', 'tokens:manage', 'guardrails:view', 'guardrails:edit', 'access:view', 'users:view', 'users:manage', 'audit:read', 'traces:view', 'quality:view',
  'models:edit', 'runtime:edit', 'modules:manage', 'settings:view', 'memories:manage', 'events:view', 'skills:publish'];

const PLATFORM_ONLY = ['models:edit', 'runtime:edit', 'modules:manage', 'settings:view', 'guardrails:edit', 'users:view', 'users:manage', 'quality:view', 'events:view'];
const DEMO_NEW = DEMO_TENANT === 'new';
// The demo's invitations, one expiring soon and one expired, and the answers given to them this visit
const DEMO_ANSWERS = 'contextgw.demo.invitations';
const DAY = 86400;
export const demoInvitations = (): Invitation[] => {
  const t = Math.floor(Date.now() / 1000);
  const answered = demoAnswers();
  return ([
    { org_id: 'acme-ops', name: 'Acme Ops', tenant: null, tenant_name: null, role: 'developer', invited_by: 'grace@acme.example', invited_by_name: 'Grace Hopper', created_at: t - 3 * 3600, expires_at: t + 6 * DAY + 3600 },
    { org_id: 'globex', name: 'Globex', tenant: null, tenant_name: null, role: 'member', invited_by: 'katherine@globex.example', invited_by_name: 'Katherine Johnson', created_at: t - 12 * DAY, expires_at: t + DAY + 9 * 3600 },
    { org_id: 'initech', name: 'Initech', tenant: null, tenant_name: null, role: 'admin', invited_by: 'alan@initech.example', invited_by_name: 'Alan Turing', created_at: t - 16 * DAY, expires_at: t - 2 * DAY },
  ] as Invitation[]).filter((i) => !answered[i.org_id]);
};
function demoAnswers(): Record<string, 'accept' | 'decline'> {
  try { return JSON.parse(sessionStorage.getItem(DEMO_ANSWERS) ?? '{}'); } catch { return {}; }
}
function demoAnswer(path: string, body: { org_id?: string }) {
  const verb = path.split('/')[1] as 'accept' | 'decline';
  const found = demoInvitations().find((i) => i.org_id === body.org_id);
  if (!found) throw new ApiError('No invite to this organization is waiting for you.', 404, 'not_found');
  if (verb === 'accept' && found.expires_at * 1000 < Date.now()) throw new ApiError('This invitation expired.', 410, 'expired');
  try { sessionStorage.setItem(DEMO_ANSWERS, JSON.stringify({ ...demoAnswers(), [found.org_id]: verb })); } catch { /* storage may be blocked */ }
}
const demoJoined = (): Membership[] => {
  const answered = demoAnswers();
  return [['acme-ops', 'Acme Ops', 'developer'], ['globex', 'Globex', 'member']].filter(([id]) => answered[id] === 'accept')
    .map(([org_id, name, role]) => ({ org_id, tenant: '', name, relation: 'member' as const, role, joined_at: new Date().toISOString(), plan: 'Standard' }));
};
const demoClaims = (): Claims => (DEMO_TENANT ? {
  sub: 'ada@example.com', name: 'Ada Lovelace', email: 'ada@example.com', role: 'admin', jti: 'demo-session', admin: true, org: DEMO_NEW ? null : 'ada-labs',
  tenant: { owner: true, onboarded: !DEMO_NEW, limit_orgs: 3, orgs: DEMO_NEW ? 0 : 2, needs_org: DEMO_NEW },
  home: DEMO_NEW ? null : 'ada-labs', default_org: DEMO_NEW ? null : (sessionStorage.getItem('contextgw.demo.default') ?? 'ada-labs'), invitations: demoInvitations().length, billing_url: 'https://control.example.com/account?org=main%3Aada-labs',
  memberships: DEMO_NEW ? [] : [
    { org_id: 'ada-labs', tenant: '', name: 'Ada Labs', relation: 'owner', role: 'admin', joined_at: null, plan: 'Standard' },
    { org_id: 'ada-research', tenant: '', name: 'Research', relation: 'owner', role: 'admin', joined_at: null, plan: 'Basic' },
    { org_id: 'northwind', tenant: '', name: 'Northwind', relation: 'member', role: 'developer', joined_at: '2026-12-20T10:00:00+00:00', plan: 'Ultimate' },
    ...demoJoined(),
  ],
  permissions: DEMO_PERMISSIONS.filter((x) => !PLATFORM_ONLY.includes(x)),
} : { sub: 'admin', role: 'admin', jti: 'demo-session', admin: true, permissions: DEMO_PERMISSIONS });

export const session = {
  can: (permission: string) => (session.claims().permissions ?? []).includes(permission),
  tenant: (): Tenant | null => session.claims().tenant ?? null,
  memberships: (): Membership[] => session.claims().memberships ?? [],
  // A customer of a hosted gateway: they see product wording, never setup steps, modules or models
  saas: () => { const c = session.claims(); return !!c.tenant || (c.memberships ?? []).length > 0 || (!!c.org && c.org !== 'root'); },
  // Whether the person owns the organization they work in now, so they also manage its billing
  owns: () => (session.claims().memberships ?? []).some((m) => m.org_id === session.claims().org && m.relation === 'owner'),
  active: () => DEMO || sessionStorage.getItem(CLAIMS) !== null,
  claims: (): Claims => (DEMO ? demoClaims() : JSON.parse(sessionStorage.getItem(CLAIMS) ?? '{}')),
  // Asks the gateway who the session cookie belongs to; the cookie itself is out of reach of scripts
  load: async (): Promise<boolean> => {
    if (DEMO) return true;
    const res = await fetch('/cx/v1/console/me', { headers: MARKER }).catch(() => null);
    if (!res?.ok) {
      sessionStorage.removeItem(CLAIMS);
      return false;
    }
    sessionStorage.setItem(CLAIMS, JSON.stringify(await res.json()));
    return true;
  },
  // Ends the session here and at the provider, which sends the person on to its own sign-out page
  signOut: async () => {
    forgetAnswers();
    sessionStorage.removeItem(CLAIMS);
    const res = await fetch('/cx/v1/console/logout', { method: 'POST', headers: MARKER }).catch(() => null);
    const out = res?.ok ? await res.json().catch(() => ({})) : {};
    window.location.assign(out.redirect ?? consoleHref());
  },
  // The gateway answered 401: the session ended, so the person signs in again
  expired: () => {
    forgetAnswers();
    sessionStorage.removeItem(CLAIMS);
    window.dispatchEvent(new Event('contextgw:signout'));
  },
};

export async function api<T>(path: string, method = 'GET', body?: unknown, headers?: Record<string, string>): Promise<T> {
  if (DEMO) return (await import('./demo')).demoApi<T>(path, method, body);
  const res = await reach(`/cx/v1${path}`, {
    method,
    headers: { ...marked(), 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) session.expired();
  if (!res.ok) throw new ApiError(reason(data, res.status), res.status, data.code);
  if (method !== 'GET') forgetAnswers();  // a change: the next visit to any page asks the gateway again
  return data as T;
}

// Answers this tab already read, by organization and path: a page shows its last answer at once, then asks again
const kept = new Map<string, unknown>();
const flying = new Map<string, { epoch: number; answer: Promise<unknown> }>();
let epoch = 0;  // moves on with every change, so an answer asked for before it is neither shared nor kept
let watching = false;
const keyOf = (path: string) => `${chosenOrg.get() ?? ''} ${path}`;

/** Drop every kept answer: after a change, on signing out, and when the organization changes. */
function forgetAnswers() {
  epoch += 1;
  kept.clear();
  flying.clear();
}

// A live change drops the kept answers that depend on it; the views showing them refetch on their own
function dropTopic(topic: Topic) {
  epoch += 1;
  flying.clear();
  for (const key of [...kept.keys()]) if (topic === '*' || topicsFor(key.slice(key.indexOf(' ') + 1)).includes(topic)) kept.delete(key);
}

/** One request per path at a time: views asking for the same answer together share it. */
function load<T>(path: string): Promise<T> {
  if (!watching) { watching = true; onTopic(dropTopic); }
  const key = keyOf(path);
  const shared = flying.get(key);
  if (shared && shared.epoch === epoch) return shared.answer as Promise<T>;
  const asked = epoch;
  const answer = api<T>(path).then((data) => { if (asked === epoch) kept.set(key, data); return data; })
    .finally(() => { if (flying.get(key)?.answer === answer) flying.delete(key); });
  flying.set(key, { epoch: asked, answer });
  return answer;
}

/** How many spaces a key reads: asks the gateway with the key alone, so a refused key never ends the session. */
export async function readableSpaces(token: string): Promise<number> {
  if (DEMO) return ((await import('./demo')).demoApi<{ spaces: unknown[] }>('/spaces', 'GET')).then((r) => r.spaces.length);
  const res = await fetch('/cx/v1/spaces', { headers: { Authorization: `Bearer ${token}` }, credentials: 'omit' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(reason(data, res.status), res.status, data.code);
  return (data.spaces ?? []).length;
}

/** The signed-in person's own console calls, outside /cx/v1/admin: onboarding, invitations and switching. */
export async function consoleCall<T>(path: string, body: unknown): Promise<T> {
  if (DEMO && path.startsWith('invitations/')) demoAnswer(path, body as { org_id?: string });
  if (DEMO) return (path === 'switch' ? { ...(body as object), role: 'admin' } : body) as T;
  const res = await reach(`/cx/v1/console/${path}`, { method: 'POST', headers: { ...MARKER, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) session.expired();
  if (!res.ok) throw new ApiError(reason(data, res.status), res.status, data.code);
  return data as T;
}

/** Fetch a file from the API and save it under its name; the console's marker header rides along, as with api(). */
export async function download(path: string, name: string): Promise<void> {
  const res = await reach(`/cx/v1${path}`, { headers: marked() });
  if (res.status === 401) session.expired();
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(reason(data, res.status), res.status, data.code);
  }
  const url = URL.createObjectURL(await res.blob());
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useApi<T>(path: string | null) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>(() => {
    const held = path === null ? undefined : kept.get(keyOf(path));
    return held === undefined ? { loading: true } : { data: held as T, loading: false };
  });
  const [version, setVersion] = useState(0);
  const quiet = useRef(false);
  useEffect(() => {
    let current = true;
    if (path === null) {
      setState({ loading: false });
      return;
    }
    const held = kept.get(keyOf(path));
    if (held !== undefined) setState({ data: held as T, loading: false });  // the last answer now, the new one below
    else if (!quiet.current) setState((s) => ({ ...s, loading: true }));
    quiet.current = false;
    load<T>(path).then(
      (data) => current && setState({ data, loading: false }),
      (e: Error) => current && setState({ error: e.message, loading: false }),
    );
    return () => {
      current = false;
    };
  }, [path, version]);
  // Stable across renders, so effects and callbacks that depend on them do not rerun each time
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const refresh = useCallback(() => {
    quiet.current = true;
    setVersion((v) => v + 1);
  }, []);
  useLiveTopics(path === null ? [] : topicsFor(path), refresh);  // refetched when the data behind it changes
  return { ...state, reload, refresh };
}

/** Refetch when the store or a sync moves on; pages name their own topics with `useLive` from live.ts. */
export function useLive(onChange: () => void) {
  useLiveTopics(['spaces', 'documents', 'sync'], onChange);
}

interface SpaceStatus {
  space_id: string;
  name?: string;
  description?: string;
  version?: string | null;
  pinned?: boolean;
  document_count: number;
  last_updated: string | null;
  last_sync: {
    synced_at: string; version?: string | null; failed_connectors?: string[]; pinned?: boolean;
    not_installed?: Record<string, string>;  // source -> the marketplace module it needs
  } | null;
}
export interface Status {
  spaces: SpaceStatus[];
  memories: { owner: [string, string | null]; count: number }[];
}
interface Versions {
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
  available: { name: string; description: string; extra: string | null; installed: boolean; requires?: string[] }[];
  layers: GuardrailLayer[];
  settings: SecuritySettings;
  templates: GuardrailTemplate[];
}
export interface GuardrailTemplate { id: string; title: string; best_for: string; description: string; guardrails: string[]; missing: string[]; custom?: boolean }
export interface SecuritySettings {
  issuer: string;
  audience: string;
  jwks: string;
  policy: 'grants' | 'opa';
  opa_url: string | null;
  rate_per_minute: number;
  tokens_per_day: number;
  rate_store: string | null;
  webhook_secret: string | null;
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
    version: string | null;  // the marketplace version installed here
    latest: string | null;  // the newest marketplace version for this gateway
    versions: string[];  // every published version, newest first
    code: boolean;  // carries its own code (a connector module), so it installs only from the marketplace
    uses: string[];  // where this gateway uses it, e.g. "space finance"; uninstalling is refused while any
    blocked: string | null;  // why its code may not load here, e.g. it needs a newer gateway
  }[];
  install_enabled: boolean;
  marketplace: string | null;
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
  trace_id?: string;
  span_id?: string;
  [field: string]: unknown;
}
export interface ConnectorField { key: string; label: string; kind: 'text' | 'secret' | 'list' | 'number' | 'flag'; placeholder: string; optional: boolean }
export interface ConnectorType { type: string; label: string; description: string; category: string; fields: ConnectorField[] }

export type SourceConfig =
  | { type: 'upload' }
  | { type: 'files'; path: string }
  | { type: 'github'; repo: string; path?: string; ref?: string; token?: string | null }
  | { type: 'confluence'; base_url: string; space_key: string; user?: string | null; token?: string | null }
  | { type: 'gitlab'; project: string; path?: string; ref?: string; base_url?: string; token?: string | null }
  | { type: 'jira'; base_url: string; project: string; user: string; token: string }
  | { type: 'notion'; token: string }
  | { type: 'slack'; channels: string[]; token: string; days?: number }
  | { type: 'sitemap'; url: string; include?: string }
  | { type: 'json'; name: string; url: string; items?: string; fields?: Record<string, string>; headers?: Record<string, string> };

export interface SpaceConfig {
  space_id: string;
  name: string;
  description: string;
  read: string[];
  write: string[];
  chunker: 'headings' | 'whole' | 'code';
  chunk_size?: number | null;
  chunk_overlap?: number | null;
  sources: SourceConfig[];
  inherited?: number[];
  guardrails?: string[];
  guardrails_off?: string[];
}

export interface DocumentDetail {
  space_id: string;
  space_name: string;
  document_id: string;
  title: string;
  source: string | null;
  source_url: string | null;
  last_updated: string | null;
  path: string | null;
  read: string[];
  content: string;
  flags: string[];
  chunks: { chunk_id: string; heading_path: string[]; characters: number; text: string }[];
  removable: boolean;
}
export interface SpaceDetail extends Versions {
  managed: 'console' | 'config';
  overridden: boolean;
  editable_sources: SourceConfig[];
  inherited_sources: { index: number; type: string; target: string | null; kept: boolean }[];
  space_id: string;
  name: string;
  description: string;
  read: string[];
  write: string[];
  chunker: string;
  chunk_size: number | null;
  chunk_overlap: number | null;
  guardrails: string[];
  guardrails_off?: string[];
  chunk_effective: { size: number | null; overlap: number | null };
  sources: { type: string; target: string | null }[];
  last_sync: SpaceStatus['last_sync'];
  documents: {
    document_id: string; title: string; source: string | null; source_url: string | null; last_updated: string | null;
    read: string[]; chunks: number;
  }[];
}

/** Work inside another organization of one's own: the session is issued again for it, then the console starts over. */
/** The organization the console opens at sign-in, for this person; the gateway keeps it with their record. */
export async function makeDefault(org: string, name: string) {
  const { notify } = await import('./ui');
  if (await notify(consoleCall('default-org', { org_id: org }), `${name} opens at sign-in`)) {
    if (DEMO) sessionStorage.setItem('contextgw.demo.default', org);
    else await session.load();
    window.dispatchEvent(new Event('contextgw:default'));
  }
}

setOrgSource(() => (session.saas() ? chosenOrg.get() ?? session.claims().org ?? null : null));

const TRIED = 'contextgw.console.org.tried';

export async function switchTo(org: string, keepPath = false) {
  const here = parsePath();
  try {
    await consoleCall('switch', { org_id: org });
  } catch (e) {
    const { toast } = await import('./ui');
    toast('error', (e as Error).message);
    return;
  }
  chosenOrg.set(null);
  await session.load();
  window.location.assign(keepPath ? routeHref(here.page, here.id, here.tab) : routeHref(here.page === 'invite' ? 'account' : here.page));
}

export async function alignOrg(): Promise<void> {
  const asked = parsePath();
  const here = chosenOrg.get() ?? session.claims().org ?? null;
  if (!asked.org || !here || asked.page === 'account' || !session.saas()) return;
  if (asked.org === here) { sessionStorage.removeItem(TRIED); return; }
  if (sessionStorage.getItem(TRIED) === asked.org) return;
  const held = session.memberships();
  if (held.length > 0 && !held.some((m) => m.org_id === asked.org)) return;
  sessionStorage.setItem(TRIED, asked.org);
  if (held.length > 0) await switchTo(asked.org, true);
  else { chosenOrg.set(asked.org); window.location.reload(); }
  await new Promise<void>(() => undefined);
}
