// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { createContext } from 'react';

export const Navigation = createContext<(page: string, id?: string) => void>(() => undefined);
export const SectionContext = createContext('');

export const DOCS_URL = 'https://github.com/thev1ndu/cx/blob/main/docs/reference.md';
export const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

export const BASE = import.meta.env.BASE_URL.replace(/\/$/, '');
export const routeHref = (page: string, id?: string) => `${BASE}/${page}${id ? `/${encodeURIComponent(id)}` : ''}`;
