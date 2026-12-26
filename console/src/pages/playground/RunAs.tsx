// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Select } from '../../ui/kit';
import { Section } from '../../ui';
import { UserPicker } from '../../ui/UserPicker';
import type { Persona, PlaygroundInfo } from './types';

const ME = '__me__';

// Who the playground runs as: yourself, or any agent with working tokens, optionally for one of its users; one row
export function RunAs({ info, value, onChange }: { info?: PlaygroundInfo; value: Persona; onChange: (p: Persona) => void }) {
  const agent = info?.agents.find((a) => a.agent === value.agent);
  return (
    <Section title="Run As" description="The identity the search runs with.">
      <div className="flex flex-wrap items-end gap-4">
        <div className="w-full sm:w-64">
          <Select label="Agent" value={value.agent || ME}
            data={[{ value: ME, label: 'Me, as signed in' }, ...(info?.agents ?? []).map((a) => ({ value: a.agent, label: a.agent }))]}
            onChange={(v) => { onChange({ agent: !v || v === ME ? '' : v, user: v === ME ? '' : value.user }); }} />
        </div>
        {value.agent && (
          <div className="w-full sm:w-64">
            <UserPicker label="Acting For" description="" value={value.user} onChange={(user) => onChange({ ...value, user })} />
          </div>
        )}
        {value.agent && (
          <div className="flex flex-wrap items-center gap-2 pb-2 text-[0.8125rem] text-kumo-subtle sm:ml-auto">
            Reads as
            {(agent?.groups.length ? agent.groups : ['no groups']).map((g) => <Badge key={g} variant="outline">{g}</Badge>)}
          </div>
        )}
      </div>
    </Section>
  );
}
