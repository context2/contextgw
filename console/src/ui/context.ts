// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { createContext } from 'react';

export interface Section { group: string; label: string }

export const Navigation = createContext<(page: string, id?: string) => void>(() => undefined);
export const SectionContext = createContext<Section>({ group: '', label: '' });
