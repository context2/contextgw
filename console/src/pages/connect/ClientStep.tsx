// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge } from '@mantine/core';
import { CLIENTS } from './clients';

// One card per way to connect; choosing one builds its setup at once
export function ClientStep({ value, onChoose }: { value: string; onChoose: (id: string) => void }) {
  return (
    <div className="client-grid">
      {CLIENTS.map((c) => (
        <button key={c.id} type="button" aria-label={`${c.name}. ${c.text}`} className="pick" data-on={value === c.id || undefined} aria-pressed={value === c.id} onClick={() => onChoose(c.id)}>
          <span className="pick-tile" aria-hidden="true"><c.icon size={22} /></span>
          <span className="pick-text">
            <b>{c.name}</b>
            <small>{c.text}</small>
            <Badge mt={8} color={c.keyless ? 'blue' : 'gray'} variant={c.keyless ? 'light' : 'outline'}>{c.keyless ? 'Sign in, no key' : 'Uses your key'}</Badge>
          </span>
        </button>
      ))}
    </div>
  );
}
