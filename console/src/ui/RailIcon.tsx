// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The rail's and header's icons: Auth0's identicons (identicons.dev) for pages and sections, Phosphor for the theme toggle.
import { Moon, Sun } from '@phosphor-icons/react';
import { Identicon } from './Identicon';

// A page or section id to the identicon that stands for it
const ART: Record<string, string> = {
  overview: 'dashboard', spaces: 'database', graph: 'pipeline-a', connect: 'api', agents: 'bot-detection', search: 'cli-script',
  guardrails: 'security', access: 'credential-user', audit: 'logs', traces: 'activity', quality: 'efficiency',
  marketplace: 'integrations-marketplace', models: 'extensions', settings: 'settings', docs: 'getting-started',
  users: 'users', apps: 'applications', mine: 'user', memories: 'attributes', runtime: 'advanced-options',
  'section-knowledge': 'enterprise-directory', 'section-agents': 'api-related', 'section-security': 'multifactor', 'section-observe': 'monitoring', 'section-system': 'server',
};

export function RailIcon({ name, size = 20 }: { name: string; size?: number }) {
  if (name === 'moon' || name === 'sun') {
    const Glyph = name === 'moon' ? Moon : Sun;
    return <Glyph className="rail-icon" size={size} weight="regular" aria-hidden="true" />;
  }
  return <Identicon className="rail-icon" name={ART[name] ?? 'dashboard'} size={size} />;
}

// The gradient other drawings in the console (the dependency map) paint their lines with
export function RailGradient() {
  return (
    <svg width="0" height="0" aria-hidden="true" style={{ position: 'absolute' }}>
      <linearGradient id="rail-gradient" x1="0" y1="1" x2="1" y2="0">
        <stop offset="0" style={{ stopColor: 'var(--pi-from)' }} /><stop offset="0.5" style={{ stopColor: 'var(--pi-mid)' }} />
        <stop offset="1" style={{ stopColor: 'var(--pi-to)' }} />
      </linearGradient>
    </svg>
  );
}
