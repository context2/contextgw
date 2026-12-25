// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Overview: a greeting, the Get started slider and four quick links.
// It reads nothing from the gateway, so it shows at once, and fits one screen on a laptop.
import { Box, Typography } from '@wso2/oxygen-ui';
import type { ReactNode } from 'react';
import { session, useApi } from '../api';
import { ArrowRight } from '../icons';
import { useGo, useTitle } from '../ui';
import { GettingStarted } from '../ui/GettingStarted';
import { NameAvatar } from '../ui/NameAvatar';
import { type Orgs, ORGS_PATH } from '../ui/OrgDialog';
import { PlanBadge } from '../ui/PlanBadge';
import { RailIcon } from '../ui/RailIcon';

const firstName = () => {
  const c = session.claims();
  const raw = (c.name ?? c.email?.split('@')[0] ?? c.sub ?? '').trim().split(/\s+/)[0];
  return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'there';
};

interface Quick { id: string; title: string; text: string; label: string; icon: ReactNode; show: boolean }

// A quick link: the icon tile on the left; the title, one line and the action on the right; the whole card opens it
function QuickLink({ q, onOpen }: { q: Quick; onOpen: () => void }) {
  return (
    <Box component="button" type="button" onClick={onOpen} className="quick-card"
      sx={{
        display: 'flex', alignItems: 'stretch', gap: 2, width: '100%', minHeight: 112, p: 2.5, boxSizing: 'border-box', textAlign: 'left', cursor: 'pointer',
        font: 'inherit', color: 'text.primary', bgcolor: 'var(--surface-card)', border: '1px solid', borderColor: 'var(--surface-card-border)', borderRadius: 'var(--radius-card)', boxShadow: 'var(--surface-card-shadow)',
        transition: 'transform 160ms ease, border-color 160ms ease, box-shadow 160ms ease',
        '&:hover': { transform: 'translateY(-2px)', borderColor: 'rgb(var(--oxygen-palette-primary-mainChannel) / 0.5)', boxShadow: '0 8px 24px rgb(0 0 0 / 8%)' },
        '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
        '@media (prefers-reduced-motion: reduce)': { transition: 'none', '&:hover': { transform: 'none' } },
      }}>
      <Box sx={{ width: 44, height: 44, flexShrink: 0, borderRadius: '12px', display: 'grid', placeItems: 'center', color: 'primary.main',
        bgcolor: 'rgb(var(--oxygen-palette-primary-mainChannel) / 0.1)' }}>{q.icon}</Box>
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <Typography component="span" sx={{ fontWeight: 600, fontSize: '1rem', lineHeight: 1.4 }}>{q.title}</Typography>
        <Typography component="span" sx={{ color: 'text.secondary', fontSize: '0.875rem', lineHeight: 1.45, mt: 0.25 }}>{q.text}</Typography>
        <Box component="span" sx={{ mt: 'auto', pt: 1, display: 'inline-flex', alignItems: 'center', gap: 0.75, color: 'primary.main', fontWeight: 500, fontSize: '0.875rem' }}>
          {q.label}<ArrowRight size={14} />
        </Box>
      </Box>
    </Box>
  );
}

export default function Overview() {
  useTitle('Overview');
  const go = useGo();
  const hosted = session.saas();
  const held = session.memberships();
  const member = held.find((m) => m.org_id === session.claims().org) ?? held[0];
  // An admin who belongs to no organization still works in one: the gateway names it
  const listed = useApi<Orgs>(!member && session.can('tokens:manage') ? ORGS_PATH : null).data;
  const named = listed && (listed.orgs.find((o) => o.org_id === listed.current) ?? listed.orgs[0]);
  const org = member ? { org_id: member.org_id, name: member.name, plan: member.plan } : named ? { org_id: named.org_id, name: named.name, plan: named.plan?.name } : undefined;
  // Four cards, two by two: the four most useful places this person can open, the next ones filling any gap
  const quick: Quick[] = [
    { id: 'spaces', title: 'Spaces', text: 'Add the knowledge your agents search.', label: 'Open spaces', icon: <RailIcon name="spaces" size={22} />, show: session.can('spaces:view') },
    { id: 'skills', title: 'Skills', text: 'Instructions your agents can load.', label: 'Open skills', icon: <RailIcon name="skills" size={22} />, show: session.can('me:view') },
    { id: 'connect', title: 'Connect', text: 'Give an agent a key and address.', label: 'Connect an agent', icon: <RailIcon name="connect" size={22} />, show: session.can('tokens:issue') },
    { id: 'guardrails', title: 'Guardrails', text: 'Checks on every request.', label: 'Open guardrails', icon: <RailIcon name="guardrails" size={22} />, show: session.can('guardrails:view') || hosted },
    { id: 'agents', title: 'Agents', text: 'Who connects and what they do.', label: 'Open agents', icon: <RailIcon name="agents" size={22} />, show: session.can('agents:own') },
    { id: 'traces', title: 'Traces', text: 'Follow each request step by step.', label: 'Open traces', icon: <RailIcon name="traces" size={22} />, show: session.can('traces:view') },
    { id: 'audit', title: 'Audit log', text: 'Every change, who made it, when.', label: 'Open audit log', icon: <RailIcon name="audit" size={22} />, show: session.can('audit:read') },
    { id: 'limits', title: 'Request limits', text: 'How much each agent may ask.', label: 'Open request limits', icon: <RailIcon name="limits" size={22} />, show: session.can('org:limits') || hosted },
  ].filter((q) => q.show).slice(0, 4);

  return (
    <Box className="page ox-page overview">
      <Box component="header" sx={{ display: 'flex', alignItems: { xs: 'flex-start', sm: 'flex-end' }, flexWrap: 'wrap', gap: 2, mb: 3 }}>
        <Box sx={{ flex: 1, minWidth: 240 }}>
          <Typography variant="h1" sx={{ fontSize: '2rem', fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.25 }}>
            Hello, <Box component="span" sx={{ background: 'var(--name-gradient)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' }}>{firstName()}</Box>
          </Typography>
          <Typography sx={{ color: 'text.secondary', fontSize: '1rem', mt: 0.5 }}>What do you want to ask today?</Typography>
        </Box>
        {org && (
          <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 1, px: 1.5, height: 36, borderRadius: '10px', border: '1px solid', borderColor: 'divider',
            bgcolor: 'var(--surface-card)', fontSize: '0.875rem' }}>
            <NameAvatar name={org.org_id} kind="org" size={20} />
            <Box component="span" sx={{ fontWeight: 500 }}>{org.name}</Box>
            {org.plan && <PlanBadge name={org.plan} />}
          </Box>
        )}
      </Box>
      <GettingStarted />
      {quick.length > 0 && (
        <Box component="section" aria-labelledby="quick-links" sx={{ mt: 3 }}>
          <Typography variant="h6" component="h2" id="quick-links" sx={{ mb: 1.5, fontWeight: 600, fontSize: '1rem', lineHeight: '24px' }}>Quick links</Typography>
          <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' },
            '@media (min-width: 1500px)': { gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' } }}>
            {quick.map((q) => <QuickLink key={q.id} q={q} onOpen={() => go(q.id)} />)}
          </Box>
        </Box>
      )}
    </Box>
  );
}
