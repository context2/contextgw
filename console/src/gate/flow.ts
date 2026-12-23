// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The browser's calls to ThunderID's flow API; the console's own server never sees what is typed here.
import type { AppMeta, FlowResponse, FlowSession, Translations } from './logic';

export interface Identity { url: string; consoleAppId: string }
export interface Meta { application?: AppMeta; translations: Translations; registration: boolean; recovery: boolean }

declare global { interface Window { __CX_IDENTITY__?: string } }

export class FlowFailure extends Error {
  status: number;
  body: FlowResponse;
  constructor(message: string, status: number, body: FlowResponse) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

let found: Promise<Identity> | null = null;

// Where ThunderID answers: the gateway's public config, else a page-set value, else thunder.<parent domain>
export function identity(): Promise<Identity> {
  found ??= fetch('/cx/v1/console/config', { headers: { Accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : {}))
    .catch(() => ({}))
    .then((c: { identity_url?: string; console_app_id?: string }) => ({
      url: (c.identity_url || window.__CX_IDENTITY__ || guess()).replace(/\/$/, ''),
      consoleAppId: c.console_app_id ?? '',
    }));
  return found;
}

const guess = () => `${window.location.protocol}//${window.location.hostname.replace(/^[^.]+\./, 'thunder.')}`;

async function post(url: string, body: unknown): Promise<FlowResponse> {
  const res = await fetch(url, {
    method: 'POST', mode: 'cors', credentials: 'include',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as FlowResponse;
  if (!res.ok) throw new FlowFailure(data.message?.defaultValue ?? res.statusText, res.status, data);
  return data;
}

const SESSIONS = 'cx.gate.sessions';
const readSessions = (): FlowSession[] => {
  try { return JSON.parse(sessionStorage.getItem(SESSIONS) ?? '[]'); } catch { return []; }
};
const keepSessions = (r: FlowResponse) => {
  if (!r.sessionData?.length) return;
  const kept = readSessions().filter((s) => !r.sessionData!.some((n) => n.flowIdentifier === s.flowIdentifier));
  try {
    sessionStorage.setItem(SESSIONS, JSON.stringify([...kept, ...r.sessionData]));
  } catch { /* storage may be blocked */ }
};

// Resumes the step the authorize redirect or an emailed link points at
export async function start(executionId: string, inputs?: Record<string, string>): Promise<FlowResponse> {
  const { url } = await identity();
  const r = await post(`${url}/flow/execute`, { executionId, verbose: true, ...(inputs ? { inputs } : {}) });
  keepSessions(r);
  return r;
}

// Starts a flow for an application, such as a password reset from the console's account page
export type FlowType = 'AUTHENTICATION' | 'REGISTRATION' | 'RECOVERY';

export async function startFlow(applicationId: string, flowType: FlowType): Promise<FlowResponse> {
  const { url } = await identity();
  const r = await post(`${url}/flow/execute`, { applicationId, flowType, verbose: true });
  keepSessions(r);
  return r;
}

export async function submit(
  executionId: string, action: string, inputs: Record<string, string>, challengeToken?: string,
): Promise<FlowResponse> {
  const { url } = await identity();
  const r = await post(`${url}/flow/execute`, {
    executionId, action, inputs, verbose: true, ...(challengeToken ? { challengeToken } : {}),
  });
  keepSessions(r);
  return r;
}

// Hands the finished sign-in back to the authorize request; the answer names where the browser goes next
export async function callback(authId: string, assertion: string): Promise<string> {
  const { url } = await identity();
  const sessionData = readSessions();
  const body = { authId, assertion, ...(sessionData.length ? { sessionData } : {}) };
  const r = await post(`${url}/oauth2/auth/callback`, body) as { redirect_uri?: string };
  try { sessionStorage.removeItem(SESSIONS); } catch { /* storage may be blocked */ }
  if (!r.redirect_uri) throw new FlowFailure('no redirect after sign-in', 500, {});
  return r.redirect_uri;
}

const metas = new Map<string, Promise<Meta>>();

// The application a step belongs to and its texts; a failure only means plainer labels
export function meta(by: { ref?: string | null; applicationId?: string | null }): Promise<Meta> {
  const [type, id] = by.ref ? ['REF', by.ref] : by.applicationId ? ['APP', by.applicationId] : ['', ''];
  const key = `${type}:${id}`;
  if (!metas.has(key)) {
    metas.set(key, identity().then(async ({ url }) => {
      const q = new URLSearchParams({ language: 'en', ...(type ? { type, id } : {}) });
      const init: RequestInit = { mode: 'cors', credentials: 'include', headers: { Accept: 'application/json' } };
      const res = await fetch(`${url}/flow/meta?${q}`, init);
      const m = res.ok ? await res.json() : {};
      return {
        application: m.application, translations: m.i18n?.translations ?? {},
        registration: m.isRegistrationFlowEnabled !== false, recovery: m.isRecoveryFlowEnabled !== false,
      };
    }).catch(() => ({ translations: {}, registration: true, recovery: true })));
  }
  return metas.get(key)!;
}

// Translations only, for a page that has no application to ask about
export async function translations(lang = 'en'): Promise<Translations> {
  const { url } = await identity();
  const init: RequestInit = { mode: 'cors', headers: { Accept: 'application/json' } };
  const res = await fetch(`${url}/i18n/languages/${lang}/translations/resolve`, init)
    .catch(() => null);
  const body = res?.ok ? await res.json().catch(() => ({})) : {};
  return body.translations ?? {};
}
