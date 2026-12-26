// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Text } from '../../ui/kit';
import { Pencil } from '../../icons';
import type { ReactNode } from 'react';
import { Page, Section, Summary } from '../../ui';
import { CheckList, CheckRow, StageTitle } from '../../ui/CheckRows';
import { PluginIcon } from '../../ui/PluginIcon';
import { ADMIN_ONLY, type OrgGuardrails } from './org';

// What always runs, whatever an organization chooses: who may read what, and secret masking
const ALWAYS = [
  { id: 'access', title: 'Space access', description: 'Each space opens only to whom it names.' },
  { id: 'documents', title: 'Document access', description: 'A document with its own readers stays private.' },
  { id: 'separation', title: 'Organization boundary', description: 'Nothing crosses to another organization.' },
];

// An organization's guardrails at a glance: what always runs, its limits beside the plan, and its chain
export function OrgOverview({ data, tabs, openChain }: { data: OrgGuardrails; tabs: ReactNode; openChain: () => void }) {
  const title = (id: string) => data.catalog.find((c) => c.id === id)?.title ?? id;
  const about = (id: string) => data.catalog.find((c) => c.id === id)?.description ?? '';
  const on = data.chain.filter((c) => c.on);
  const locked = data.catalog.filter((c) => c.locked);

  return (
    <Page title="Guardrails" description="Checks every request passes, in order." tabs={tabs}>
      <Summary items={[
        { label: 'Checks on', info: 'Checks that run on every answer.', value: on.length },
        { label: 'Always on', info: 'Checks no one can turn off.', value: ALWAYS.length + locked.length },
      ]} />
      {!data.can_edit && <Text size="sm" c="dimmed">{ADMIN_ONLY}</Text>}
      <Section title={<StageTitle step={1}>Always on</StageTitle>} description="Run for everyone. They cannot be turned off.">
        <CheckList label="Always on" ordered={false}>
          {[...ALWAYS, ...locked.map((c) => ({ id: c.id, title: c.title, description: c.description }))].map((g) => (
            <CheckRow key={g.id} icon={<PluginIcon name={g.id === 'secrets-redaction' ? g.id : 'grants'} size={36} />} title={g.title}
              description={g.description} end={<Badge color="gray">Always on</Badge>} />
          ))}
        </CheckList>
      </Section>
      <Section title={<StageTitle step={2}>Content chain</StageTitle>} description="Runs on every answer, in order."
        actions={data.can_edit && <Button leftSection={<Pencil size={14} />} onClick={openChain}>Edit Chain</Button>}>
        <CheckList label="Content chain">
          {on.map((c, index) => (
            <CheckRow key={c.id} step={index + 1} icon={<PluginIcon name={c.id} size={36} />} title={title(c.id)} description={about(c.id)}
              end={locked.some((l) => l.id === c.id) ? <Badge color="gray">Always on</Badge> : <Badge color="green">On</Badge>} />
          ))}
          {data.platform_checks && (
            <CheckRow step="+" icon={<PluginIcon name="chip" size={36} />} title="Platform checks" description="Further checks that always run last."
              end={<Badge color="gray">Always on</Badge>} />
          )}
        </CheckList>
      </Section>
    </Page>
  );
}
