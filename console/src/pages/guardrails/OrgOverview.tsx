// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Badge, Button, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { Lock, Pencil } from '../../icons';
import { Page, Summary, useGo } from '../../ui';
import { PluginIcon } from '../../ui/PluginIcon';
import { ADMIN_ONLY, type OrgGuardrails } from './org';

// What always runs, whatever an organization chooses: who may read what, and secret masking
const ALWAYS = [
  { id: 'access', title: 'Space access', description: 'Each space opens only to whom it names.' },
  { id: 'documents', title: 'Document access', description: 'A document with its own readers stays private.' },
  { id: 'separation', title: 'Organization boundary', description: 'Nothing crosses to another organization.' },
];

// An organization's guardrails at a glance: what always runs, its limits beside the plan, and its chain
export function OrgOverview({ data }: { data: OrgGuardrails }) {
  const go = useGo();
  const title = (id: string) => data.catalog.find((c) => c.id === id)?.title ?? id;
  const about = (id: string) => data.catalog.find((c) => c.id === id)?.description ?? '';
  const on = data.chain.filter((c) => c.on);
  const locked = data.catalog.filter((c) => c.locked);

  return (
    <Page title="Guardrails" description="Checks every request passes, in order.">
      <Summary items={[
        { label: 'Checks on', info: 'Checks that run on every answer.', value: on.length },
        { label: 'Always on', info: 'Checks no one can turn off.', value: ALWAYS.length + locked.length },
              ]} />
      <Text size="sm" c="dimmed">
        {!data.can_edit && `${ADMIN_ONLY} `}Request limits are on <Anchor component="button" type="button" size="sm" onClick={() => go('limits')}>their own page</Anchor>.
        {' '}<Anchor component="button" type="button" size="sm" onClick={() => go('guardrails', 'skills')}>Skill scanning</Anchor> has its own page too.
      </Text>
      <ol className="stages">
        <Stage n={1}>
          <section className="gr-card beam" aria-label="Always on">
            <header className="gr-head">
              <div>
                <h2>Always on</h2>
                <p>Run for everyone. They cannot be turned off.</p>
              </div>
            </header>
            <ul className="gr-list">
              {[...ALWAYS, ...locked.map((c) => ({ id: c.id, title: c.title, description: c.description }))].map((g) => (
                <li key={g.id} className="gr-row">
                  <PluginIcon name={g.id === 'secrets-redaction' ? g.id : 'grants'} size={36} />
                  <div style={{ minWidth: 0 }}>
                    <b>{g.title}</b>
                    <p>{g.description}</p>
                  </div>
                  <Badge color="gray" variant="light" leftSection={<Lock size={11} />}>Always on</Badge>
                </li>
              ))}
            </ul>
          </section>
        </Stage>
        <Stage n={2} last>
          <section className="gr-card beam" aria-label="Content chain">
            <header className="gr-head">
              <div>
                <h2>Content chain<span>{on.length}</span></h2>
                <p>Runs on every answer, in order.</p>
              </div>
              {data.can_edit && <Button leftSection={<Pencil size={13} />} onClick={() => go('guardrails', 'chain')}>Edit chain</Button>}
            </header>
            <ol className="gr-steps">
              {on.map((c, index) => (
                <li key={c.id} className="gr-step">
                  <span className="gr-n" aria-label={`Step ${index + 1}`}>{index + 1}</span>
                  <PluginIcon name={c.id} size={40} />
                  <div className="gr-step-text">
                    <b>{title(c.id)}</b>
                    <p>{about(c.id)}</p>
                  </div>
                  {locked.some((l) => l.id === c.id) && <Badge color="gray" variant="light" leftSection={<Lock size={11} />}>Always on</Badge>}
                </li>
              ))}
              {data.platform_checks && (
                <li className="gr-step">
                  <span className="gr-n" aria-hidden="true">+</span>
                  <PluginIcon name="chip" size={40} />
                  <div className="gr-step-text">
                    <b>Platform checks</b>
                    <p>Further checks that always run last.</p>
                  </div>
                  <Badge color="gray" variant="light" leftSection={<Lock size={11} />}>Always on</Badge>
                </li>
              )}
            </ol>
          </section>
        </Stage>
      </ol>
    </Page>
  );
}

function Stage({ n, last, children }: { n: number; last?: boolean; children: ReactNode }) {
  return (
    <li className="stage" data-last={last || undefined}>
      <span className="stage-rail" aria-hidden="true"><i>{String(n).padStart(2, '0')}</i></span>
      <div className="stage-body">{children}</div>
    </li>
  );
}
