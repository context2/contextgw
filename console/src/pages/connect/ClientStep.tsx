// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge } from '../../ui/kit';
import { CardGrid, ToggleCard } from '../../ui/FormRows';
import { CLIENTS } from './clients';

// One card per way to connect; choosing one builds its setup at once
export function ClientStep({ value, onChoose }: { value: string; onChoose: (id: string) => void }) {
  return (
    <CardGrid label="Client" cols={3}>
      {CLIENTS.map((c) => (
        <ToggleCard key={c.id} name="client" value={c.id} label={`${c.name}. ${c.text}`} checked={value === c.id} onChange={() => onChoose(c.id)}
          icon={<c.icon size={20} />} title={c.name} text={c.text}>
          <Badge mt={8} color={c.keyless ? 'blue' : 'gray'} variant="light">{c.keyless ? 'Sign in, no key' : 'Uses your key'}</Badge>
        </ToggleCard>
      ))}
    </CardGrid>
  );
}
