// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// How long a token lasts: a preset, never, or any length of hours, days or months up to the gateway's limit of a year.
import { Group, NumberInput, Select } from '@mantine/core';
import { useState } from 'react';
import { LIFETIMES, MAX_HOURS } from './lifetimes';

const UNITS = [{ value: '1', label: 'hours' }, { value: '24', label: 'days' }, { value: '720', label: 'months' }];
const CUSTOM = 'custom';

export function LifetimeField({ label, value, onChange, description, maw }: {
  label: string; value: string; onChange: (hours: string) => void; description?: string; maw?: number;
}) {
  const [custom, setCustom] = useState(() => !LIFETIMES.some((l) => l.value === value));
  const [amount, setAmount] = useState<number | ''>(Number(value) > 0 ? Number(value) : 1);
  const [unit, setUnit] = useState('24');
  const apply = (n: number | '', u: string) => { if (n !== '' && n > 0) onChange(String(Math.min(MAX_HOURS + 1, Math.round(n * Number(u))))); };
  const hours = amount === '' ? 0 : amount * Number(unit);
  return (
    <div>
      <Select label={label} inputWrapperOrder={['label', 'input', 'description', 'error']} description={description} maw={maw}
        value={custom ? CUSTOM : value} allowDeselect={false} data={[...LIFETIMES, { value: CUSTOM, label: 'Custom...' }]}
        onChange={(v) => {
          if (!v) return;
          setCustom(v === CUSTOM);
          if (v === CUSTOM) { setAmount(1); setUnit('24'); onChange('24'); } else onChange(v);
        }} />
      {custom && (
        <Group gap="xs" mt="xs" wrap="nowrap" align="flex-start" maw={maw}>
          <NumberInput aria-label={`${label}, length`} min={1} allowDecimal={false} value={amount} style={{ flex: 1 }}
            error={hours > MAX_HOURS ? 'Up to 12 months' : undefined}
            onChange={(v) => { const n = v === '' ? '' : Number(v); setAmount(n); apply(n, unit); }} />
          <Select aria-label={`${label}, unit`} data={UNITS} value={unit} allowDeselect={false} w={110}
            onChange={(v) => { if (v) { setUnit(v); apply(amount, v); } }} />
        </Group>
      )}
    </div>
  );
}
