// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Group, Select, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { Orb } from '../../ui/Orb';
import type { Persona, PlaygroundInfo } from './types';

const ME = '__me__';

// Who the playground runs as: yourself, or any agent with working tokens, optionally for one of its users
export function RunAs({ info, value, onChange }: { info?: PlaygroundInfo; value: Persona; onChange: (p: Persona) => void }) {
  const agent = info?.agents.find((a) => a.agent === value.agent);
  const [specific, setSpecific] = useState(!!value.user);  // the text field shows only when a user is chosen
  const named = specific || !!value.user;
  return (
    <div className="run-as">
      <Group gap="sm" align="flex-end" wrap="wrap">
        <Select label="Agent" w={{ base: '100%', sm: 220 }} searchable allowDeselect={false} value={value.agent || ME}
          data={[{ value: ME, label: 'Me, as signed in' }, ...(info?.agents ?? []).map((a) => ({ value: a.agent, label: a.agent }))]}
          onChange={(v) => { if (v === ME) setSpecific(false); onChange({ agent: !v || v === ME ? '' : v, user: v === ME ? '' : value.user }); }} />
        {value.agent && (
          <>
            <Select label="Acting for" description="Optional. Narrows what the agent sees." w={{ base: '100%', sm: 240 }} allowDeselect={false}
              value={named ? 'user' : 'none'} data={[{ value: 'none', label: 'No user' }, { value: 'user', label: 'A specific user' }]}
              onChange={(v) => { setSpecific(v === 'user'); if (v !== 'user') onChange({ ...value, user: '' }); }} />
            {named && (
              <TextInput label="User" aria-label="User to act for" placeholder="alice" w={{ base: '100%', sm: 200 }} value={value.user} data-autofocus autoFocus
                onChange={(e) => onChange({ ...value, user: e.currentTarget.value.trim() })} />
            )}
          </>
        )}
        {value.agent && (
          <Group gap={6} pb={6} wrap="wrap">
            <Orb name={value.agent} size={20} />
            <Text size="xs" c="dimmed">Sees what its groups may read:</Text>
            {(agent?.groups.length ? agent.groups : ['no groups']).map((g) => <Badge key={g} color="gray">{g}</Badge>)}
          </Group>
        )}
      </Group>
    </div>
  );
}
