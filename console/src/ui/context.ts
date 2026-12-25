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
export const routeHref = (page: string, id?: string) => `${BASE}/${page}${id ? `/${encodeURIComponent(id)}` : ''}`;
