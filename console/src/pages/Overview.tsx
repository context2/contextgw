// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Badge, Text } from '@mantine/core';
import { ArrowRight } from '../icons';
import { type AuditRecord, session, useApi, useLive } from '../api';
import { ErrorBlock, Page, useGo } from '../ui';
import { GettingStarted } from '../ui/GettingStarted';
import { RailIcon } from '../ui/RailIcon';
import { type SkillList, SKILLS } from './skills/types';

const LIMIT = 200;  // the latest audit events are enough to tell whether this person has asked a question

const firstName = () => {
  const c = session.claims();
  const raw = (c.name ?? c.email?.split('@')[0] ?? c.sub ?? '').trim().split(/\s+/)[0];
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'there';
};

interface Quick { id: string; title: string; text: string; go: string; icon: string; show: boolean }

export default function Overview() {
  const audit = useApi<{ records: AuditRecord[] }>(`/admin/audit?limit=${LIMIT}`);
  const saas = session.saas() && !!session.claims().org;
  const skills = useApi<SkillList>(saas ? SKILLS : null);  // a plan without skills answers with an error
  const go = useGo();
  useLive(() => { audit.refresh(); });
  const records = audit.data?.records;
  const hosted = session.saas();
  const held = session.memberships();
  const current = held.find((m) => m.org_id === session.claims().org);  // none on a plain install without organizations
  const hasSkills = !!skills.data;
  const quick: Quick[] = [
    { id: 'spaces', title: 'Spaces', text: 'Documents your agents can search.', go: 'Open spaces', icon: 'spaces', show: session.can('spaces:view') },
    hasSkills
      ? { id: 'skills', title: 'Skills', text: 'Instructions your agents can load.', go: 'Open skills', icon: 'skills', show: true }
      : { id: 'connect', title: 'Connect', text: 'Give an agent access in minutes.', go: 'Connect an agent', icon: 'connect', show: session.can('tokens:issue') },
    { id: 'agents', title: 'Agents', text: 'Who connects and what they do.', go: 'Open agents', icon: 'agents', show: session.can('agents:own') },
    { id: 'guardrails', title: 'Guardrails', text: 'Checks every request, in order.', go: 'Open guardrails', icon: 'guardrails',
      show: session.can('guardrails:view') || hosted },
  ].filter((q) => q.show);

  return (
    <Page title="Overview" jump={false}
      heading={<span className="greet">Hello, <span className="greet-name">{firstName()}</span></span>}
      description={(
        <>
          What do you want to ask today?
          {current && (
            <span className="org-meta">
              <Text span size="sm" fw={600} c="var(--app-title)">{current.name}</Text>
              {current.plan && <Badge component="span" color="gray" variant="light">{current.plan}</Badge>}
              <Text span size="sm" c="dimmed">{current.relation === 'owner' ? 'Owner' : 'Member'}</Text>
              {held.length > 1 && (
                <Anchor component="button" type="button" size="sm" onClick={() => document.querySelector<HTMLElement>('.org-switch')?.click()}>Switch</Anchor>
              )}
            </span>
          )}
        </>
      )}>
      {audit.error && <ErrorBlock error={audit.error} />}
      <GettingStarted records={records} skills={skills.data ? skills.data.skills.length : null} />
      {quick.length > 0 && (
        <section aria-labelledby="quick-links">
          <h2 className="quick-title" id="quick-links">Quick links</h2>
          <div className="quick-grid">
            {quick.map((q) => (
              <button key={q.id} type="button" className="quick" onClick={() => go(q.id)}>
                <span className="quick-tile" aria-hidden="true"><RailIcon name={q.icon} size={20} /></span>
                <b>{q.title}</b>
                <span className="quick-text">{q.text}</span>
                <span className="quick-go">{q.go}<ArrowRight size={14} /></span>
              </button>
            ))}
          </div>
        </section>
      )}
    </Page>
  );
}

