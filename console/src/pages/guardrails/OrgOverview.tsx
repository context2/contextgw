// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { Lock, Pencil } from '../../icons';
import { Page, Summary, useGo } from '../../ui';
import { PluginIcon } from '../../ui/PluginIcon';
import { Stat, StatGrid, short } from '../../ui/Stat';
import { ADMIN_ONLY, LIMITS, type OrgGuardrails } from './org';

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
  const own = LIMITS.filter((l) => data.limits[l.key] != null).length + Object.keys(data.agents).length;

  return (
    <Page title="Guardrails" description="Checks every request passes, in order.">
      <Summary items={[
        { label: 'Checks on', info: 'Checks that run on every answer.', value: on.length },
        { label: 'Your limits', info: 'Limits your organization set itself.', value: own },
        { label: 'Plan', info: 'Your limits stay at or under it.', value: data.plan ?? 'Current' },
      ]} />
      {!data.can_edit && <Text size="sm" c="dimmed">{ADMIN_ONLY}</Text>}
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
        <Stage n={2}>
          <section className="gr-card beam" aria-label="Request limits">
            <header className="gr-head">
              <div>
                <h2>Request limits</h2>
                <p>How much your agents may ask for.</p>
              </div>
              {data.can_edit && <Button variant="default" leftSection={<Pencil size={13} />} onClick={() => go('guardrails', 'limits')}>Edit limits</Button>}
            </header>
            <div className="gr-body">
              <StatGrid>
                {LIMITS.map((l) => (
                  <Stat key={l.key} label={l.label} used={data.limits[l.key] != null ? short(data.limits[l.key]!) : 'Plan limit'}
                    cap={data.ceilings[l.key]} unlimited={data.ceilings[l.key] == null} />
                ))}
              </StatGrid>
              {Object.keys(data.agents).length > 0 && (
                <Text size="sm" c="dimmed" mt="md">{Object.keys(data.agents).length} agents have their own limits.</Text>
              )}
            </div>
          </section>
        </Stage>
        <Stage n={3} last>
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
