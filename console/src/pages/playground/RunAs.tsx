// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Group, Select, Text } from '@mantine/core';
import { Orb } from '../../ui/Orb';
import { UserPicker } from '../../ui/UserPicker';
import type { Persona, PlaygroundInfo } from './types';

const ME = '__me__';

// Who the playground runs as: yourself, or any agent with working tokens, optionally for one of its users
export function RunAs({ info, value, onChange }: { info?: PlaygroundInfo; value: Persona; onChange: (p: Persona) => void }) {
  const agent = info?.agents.find((a) => a.agent === value.agent);
  return (
    <div className="run-as">
      <Group gap="sm" align="flex-end" wrap="wrap">
        <Select label="Agent" w={{ base: '100%', sm: 220 }} searchable allowDeselect={false} value={value.agent || ME}
          data={[{ value: ME, label: 'Me, as signed in' }, ...(info?.agents ?? []).map((a) => ({ value: a.agent, label: a.agent }))]}
          onChange={(v) => { onChange({ agent: !v || v === ME ? '' : v, user: v === ME ? '' : value.user }); }} />
        {value.agent && (
          <>
            <div className="run-as-user">
              <UserPicker label="Acting for" value={value.user} onChange={(user) => onChange({ ...value, user })} />
            </div>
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
