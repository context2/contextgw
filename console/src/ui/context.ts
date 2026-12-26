// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { createContext } from 'react';

export const Navigation = createContext<(page: string, id?: string) => void>(() => undefined);
export const SectionContext = createContext('');

export const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

export const DOCS_URL = 'https://contextgw.cxt2.xyz/docs/';

// The gateway names the console's base in the page: /console/, or / when the console is at the root of the host
const named = document.querySelector<HTMLMetaElement>('meta[name="console-base"]')?.content ?? '/';
export const BASE = (named.startsWith('/') ? named : '/').replace(/\/$/, '');
export const consoleHref = (path = '') => `${BASE}/${path}`;
let orgSource: () => string | null = () => null;
export const setOrgSource = (read: () => string | null) => { orgSource = read; };
export const currentOrgSlug = () => orgSource();

const IDLESS = new Set(['models', 'intelligence', 'account', 'limits', 'skill-security']);

export interface Path { org: string | null; page: string; id?: string; tab?: string }

const plain = (text: string) => { try { return decodeURIComponent(text); } catch { return text; } };

export function parsePath(pathname: string = window.location.pathname): Path {
  const rest = BASE && pathname.startsWith(BASE) ? pathname.slice(BASE.length) : pathname;
  let parts = rest.split('/').filter(Boolean).map(plain);
  let org: string | null = null;
  if (parts[0] === 't' && parts.length >= 2) { org = parts[1]; parts = parts.slice(2); }
  const [page = '', ...more] = parts;
  if (page === 'invite') return { org, page: 'account', tab: 'organizations' };
  if (IDLESS.has(page)) return { org, page, tab: more[0] };
  if (page === 'skills' && more.length === 1 && more[0] === 'insights') return { org, page, tab: 'insights' };
  if (more[0]?.startsWith('doc:')) return { org, page, id: more.join('/') };
  return { org, page, id: more[0], tab: more[1] };
}

export const routeHref = (page: string, id?: string, tab?: string) => {
  const org = page === 'account' ? null : orgSource();
  const head = `${BASE}${org ? `/t/${encodeURIComponent(org)}` : ''}/${page}`;
  const part = (text: string) => `/${encodeURIComponent(text)}`;
  if (IDLESS.has(page) || (page === 'skills' && !id && tab === 'insights')) return tab ? `${head}${part(tab)}` : head;
  return `${head}${id ? part(id) : ''}${id && tab ? part(tab) : ''}`;
};

export const extras = (): Record<string, string> => window.history.state?.extras ?? {};

export function setExtras(patch: Record<string, string | undefined>, push = false) {
  const next: Record<string, string> = { ...extras() };
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined || value === '') delete next[key]; else next[key] = value;
  }
  window.history[push ? 'pushState' : 'replaceState']({ ...(window.history.state ?? {}), extras: next }, '', window.location.pathname);
}
