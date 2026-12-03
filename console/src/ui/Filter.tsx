// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// A compact multi-choice filter: a button that names what is chosen, opening a checklist.
import { Anchor, Button, Checkbox, Group, Popover, ScrollArea, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { useState } from 'react';
import { ChevronDown, Search } from '../icons';

export interface FilterOption { value: string; label?: string }

export function Filter({ label, options, value, onChange, all }: {
  label: string; options: (string | FilterOption)[]; value: string[]; onChange: (v: string[]) => void; all?: string;
}) {
  const [query, setQuery] = useState('');
  const items = options.map((o) => (typeof o === 'string' ? { value: o, label: o } : { value: o.value, label: o.label ?? o.value }));
  const name = (v: string) => items.find((i) => i.value === v)?.label ?? v;
  const shown = items.filter((i) => i.label.toLowerCase().includes(query.trim().toLowerCase()));
  const text = value.length === 0 ? (all ?? label) : value.length === 1 ? `${label}: ${name(value[0])}` : `${label} · ${value.length}`;
  const toggle = (v: string) => onChange(value.includes(v) ? value.filter((x) => x !== v) : [...value, v]);
  return (
    <Popover position="bottom-start" width={240} trapFocus>
      <Popover.Target>
        <Button variant="default" fw={400} rightSection={<ChevronDown size={14} />} aria-label={`Filter by ${label}`}
          className="filter-button" data-active={value.length > 0 || undefined}>
          <span className="filter-text">{text}</span>
        </Button>
      </Popover.Target>
      <Popover.Dropdown p={0}>
        {items.length > 8 && (
          <div style={{ padding: 8, borderBottom: '1px solid var(--app-border)' }}>
            <TextInput size="xs" leftSection={<Search size={12} />} placeholder={`Find ${label.toLowerCase()}`} value={query}
              onChange={(e) => setQuery(e.currentTarget.value)} />
          </div>
        )}
        <ScrollArea.Autosize mah={280}>
          <Stack gap={0} p={4}>
            {shown.length === 0 && <Text size="sm" c="dimmed" p="sm">Nothing to filter yet</Text>}
            {shown.map((i) => (
              <UnstyledButton key={i.value} className="filter-option" role="menuitemcheckbox" aria-checked={value.includes(i.value)}
                onClick={() => toggle(i.value)}>
                <Checkbox checked={value.includes(i.value)} readOnly tabIndex={-1} size="xs" aria-hidden style={{ pointerEvents: 'none' }} />
                <Text size="sm" truncate>{i.label}</Text>
              </UnstyledButton>
            ))}
          </Stack>
        </ScrollArea.Autosize>
        {value.length > 0 && (
          <Group justify="flex-end" px="sm" py={6} style={{ borderTop: '1px solid var(--app-border)' }}>
            <Anchor size="xs" component="button" type="button" onClick={() => onChange([])}>Clear</Anchor>
          </Group>
        )}
      </Popover.Dropdown>
    </Popover>
  );
}
