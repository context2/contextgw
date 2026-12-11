// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The page loading picture: one animation in characters for every page and panel, small inside a panel
import { AsciiLoader } from './Ascii';

export function Loading({ compact = false, label }: { compact?: boolean; label?: string }) {
  return <AsciiLoader compact={compact} label={label} />;
}
