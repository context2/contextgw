// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { ArrowRight } from '../icons';
import { session } from '../api';
import { Page, useGo } from '../ui';
import { GettingStarted } from '../ui/GettingStarted';
import { RailIcon } from '../ui/RailIcon';

const firstName = () => {
  const c = session.claims();
  const raw = (c.name ?? c.email?.split('@')[0] ?? c.sub ?? '').trim().split(/\s+/)[0];
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'there';
};

interface Quick { id: string; title: string; text: string; go: string; icon: string; show: boolean }

export default function Overview() {
  const go = useGo();
  const hosted = session.saas();
  const quick: Quick[] = [
    { id: 'spaces', title: 'Spaces', text: 'Documents your agents can search.', go: 'Open spaces', icon: 'spaces', show: session.can('spaces:view') },
    { id: 'skills', title: 'Skills', text: 'Instructions your agents can load.', go: 'Open skills', icon: 'skills', show: true },
    { id: 'agents', title: 'Agents', text: 'Who connects and what they do.', go: 'Open agents', icon: 'agents', show: session.can('agents:own') },
    { id: 'guardrails', title: 'Guardrails', text: 'Checks every request, in order.', go: 'Open guardrails', icon: 'guardrails',
      show: session.can('guardrails:view') || hosted },
  ].filter((q) => q.show);

  return (
    <Page title="Overview" jump={false}
      heading={<span className="greet">Hello, <span className="greet-name">{firstName()}</span></span>}
      description="What do you want to ask today?">
      <GettingStarted />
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

