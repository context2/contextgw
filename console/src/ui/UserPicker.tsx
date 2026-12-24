// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Picks the person an agent acts for, from the organization's people; a plain field when that list is out of reach.
import { Loader, Select, type SelectProps, TextInput } from '@mantine/core';
import { useMemo } from 'react';
import { Orb } from './Orb';
import { useChoices } from './principals';

const NONE = '__none__';
const BELOW = ['label', 'input', 'description', 'error'] as const;

interface Props {
  label?: string; value: string; onChange: (user: string) => void; description?: string; error?: string; placeholder?: string;
}

export function UserPicker({ label = 'Acts for user', value, onChange, description = 'Optional. Narrows what the agent sees.', error, placeholder = 'alice' }: Props) {
  const choices = useChoices();
  const people = useMemo(() => (choices?.users ?? []).map((u) => ({ id: u.subject, name: u.name || u.email || u.subject, email: u.name ? u.email : null })), [choices]);
  const byId = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  // No list to pick from: the person's identifier is typed, as before
  if (choices === null) {
    return <TextInput label={label} inputWrapperOrder={[...BELOW]} placeholder={placeholder} value={value} description={description} error={error}
      onChange={(e) => onChange(e.currentTarget.value.trim())} />;
  }
  const known = people.some((p) => p.id === value);
  const data = [{ value: NONE, label: 'No user' }, ...people.map((p) => ({ value: p.id, label: p.name })),
    ...(value && !known ? [{ value, label: value }] : [])];  // a user already named stays shown
  const current = byId.get(value);
  const render: SelectProps['renderOption'] = ({ option }) => {
    const p = byId.get(option.value);
    if (!p) return <span>{option.label}</span>;
    return (
      <span className="person-opt">
        <Orb name={p.id} size={22} />
        <span><b>{p.name}</b>{p.email && <small>{p.email}</small>}</span>
      </span>
    );
  };
  return (
    <Select label={label} inputWrapperOrder={[...BELOW]} description={description} error={error} searchable allowDeselect={false}
      disabled={choices === undefined} value={value || NONE} data={data} renderOption={render} nothingFoundMessage="No people found"
      leftSection={current ? <Orb name={current.id} size={18} /> : undefined}
      rightSection={choices === undefined ? <Loader size={14} aria-label="Loading people" /> : undefined}
      filter={({ options, search }) => {
        const q = search.trim().toLowerCase();
        return options.filter((o) => 'value' in o && (!q || `${o.label} ${byId.get(o.value)?.email ?? ''}`.toLowerCase().includes(q)));
      }}
      onChange={(v) => onChange(!v || v === NONE ? '' : v)} />
  );
}
