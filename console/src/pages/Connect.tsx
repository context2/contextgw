// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Button, Code, Group, Menu, Stack, Text } from '@mantine/core';
import { useEffect, useRef, useState } from 'react';
import { api, session, useApi } from '../api';
import { Braces, ChevronDown, ExternalLink, Globe, Info } from '../icons';
import { ErrorBlock, Page, Section, notify, useGo } from '../ui';
import { DEFAULT_LIFETIME, MAX_HOURS } from '../ui/lifetimes';
import { Loading } from '../ui/Loading';
import { SKILLS } from './skills/types';
import { ClientStep } from './connect/ClientStep';
import { SIGN_IN, PRESETS, clientById, presetFor } from './connect/clients';
import { ConnectStep, type Issued, type Made } from './connect/ConnectStep';
import { KeyNotice } from './connect/KeyCard';
import { type Access, KeyStep, problems } from './connect/KeyStep';
import { StepTabs } from './connect/Stepper';

const FIRST = PRESETS[0];
const fresh = (name = 'my-agent'): Access => ({ name, scopes: FIRST.scopes, groups: [], act: '', hours: DEFAULT_LIFETIME, tokenRate: '', tokens: '', rate: '', discover: false });

// The flow lives in the address: ?step=3&client=cursor, so a reload or a shared link lands in the same place
const read = () => {
  const q = new URLSearchParams(window.location.search);
  return { step: Number(q.get('step')) || 1, client: q.get('client') ?? '' };
};
type Where = ReturnType<typeof read>;

function useWhere(): [Where, (next: Where, replace?: boolean) => void] {
  const [where, setWhere] = useState(read);
  useEffect(() => {
    const sync = () => setWhere(read());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const move = (next: Where, replace = false) => {
    const q = new URLSearchParams(window.location.search);
    q.set('step', String(next.step));
    if (next.client) q.set('client', next.client); else q.delete('client');
    window.history[replace ? 'replaceState' : 'pushState'](window.history.state, '', `${window.location.pathname}?${q}`);
    setWhere(next);
  };
  return [where, move];
}

export default function Connect() {
  const info = useApi<{ mint: boolean; issuer: string; audience: string }>('/admin/console/connect');
  const skills = useApi<unknown>(`${SKILLS}?state=active`);  // the list loads only where the plan has skills
  const go = useGo();
  const forSkills = new URLSearchParams(window.location.search).get('for') === 'skills';
  const origin = window.location.origin;
  const [where, move] = useWhere();
  const [access, setAccess] = useState<Access>(fresh());
  const [named, setNamed] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState<Made | null>(null);
  const [copied, setCopied] = useState(false);
  const [leaving, setLeaving] = useState<(() => void) | null>(null);
  const body = useRef<HTMLDivElement>(null);

  const client = clientById(where.client);
  const ready = !!client && (client.id === SIGN_IN || !!made);  // a setup needs a key, unless the app signs in
  // A step that cannot be shown yet falls back to the one before it
  const step = where.step >= 3 ? (!client ? 2 : ready ? 3 : 1) : where.step === 2 ? 2 : 1;
  const unsaved = !!made && !copied;

  useEffect(() => {  // a new step starts at its card title, for keyboard and screen reader users
    const title = body.current?.querySelector<HTMLElement>('.section-head h2');
    title?.setAttribute('tabindex', '-1');
    title?.focus({ preventScroll: true });
  }, [step]);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved]);

  // Leaving with the key uncopied asks first
  const leave = (action: () => void) => { if (unsaved) setLeaving(() => action); else action(); };
  const to = (n: number) => { if (n !== step) leave(() => move({ ...where, step: n })); };
  const choose = (id: string) => {
    const c = clientById(id)!;
    if (!named && !made) setAccess((a) => ({ ...a, name: c.suggest === 'agent' ? a.name : c.suggest }));
    if (id === SIGN_IN || made) move({ step: 3, client: id });
    else move({ step: 1, client: id });  // this setup needs a key first
  };

  const bad = problems(access);
  const issue = async () => {
    setTried(true);
    if (bad.name || bad.groups || bad.act) return;
    setBusy(true);
    const out = await notify(api<Issued>('/admin/console/tokens', 'POST', {
      subject: access.name, groups: access.groups, act: access.act || null, ttl_hours: Number(access.hours), scopes: access.scopes,
      rate_per_minute: access.tokenRate === '' ? null : access.tokenRate,
    }), `Created a key for ${access.name}`);
    if (out && (access.tokens !== '' || access.rate !== '')) {
      await api('/admin/console/agents/limit', 'PUT', { agent: access.name, tokens_per_day: access.tokens === '' ? null : access.tokens, rate_per_minute: access.rate === '' ? null : access.rate }).catch(() => undefined);
    }
    if (out && access.discover) await api('/admin/console/agents/discovery', 'PUT', { agent: access.name, mode: 'auto' }).catch(() => undefined);
    setBusy(false);
    if (!out) return;
    setMade({ issued: out, access: presetFor(access.scopes)?.label ?? 'Custom' });
    setCopied(false);
    move({ client: where.client, step: client && client.id !== SIGN_IN ? 3 : 2 });
  };
  const another = () => leave(() => {
    setMade(null); setCopied(false); setTried(false); setNamed(false);
    setAccess(fresh());
    move({ step: 1, client: where.client === SIGN_IN ? '' : where.client });
  });

  const gate = info.error ? <ErrorBlock error={info.error} onRetry={info.reload} /> : !info.data ? <Loading compact /> : null;
  const blocked = !gate && step === 1 && (!session.can('tokens:issue') ? (
    <Text size="sm">Your role cannot create keys. Ask an admin.</Text>
  ) : info.data && !info.data.mint ? (session.saas() ? (
    <Text size="sm">Tokens cannot be issued here yet. Contact support to turn this on.</Text>
  ) : (
    <Text size="sm">
      This gateway has no key set of its own to sign tokens with, so it cannot issue them here. Point <Code>identity.jwks</Code> at a
      key set made by this gateway, or run <Code>cx token</Code> on the host.
    </Text>
  )) : null);

  const links = (
    <Menu position="bottom-end" withinPortal>
      <Menu.Target>
        <Button variant="default" rightSection={<ChevronDown size={14} />}>Developer links</Button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item component="a" href={`${origin}/cx/v1/docs`} target="_blank" rel="noreferrer" leftSection={<ExternalLink size={14} />}>API docs</Menu.Item>
        <Menu.Item component="a" href={`${origin}/cx/v1/openapi.json`} target="_blank" rel="noreferrer" leftSection={<Braces size={14} />}>OpenAPI</Menu.Item>
        <Menu.Item component="a" href={`${origin}/.well-known/context-provider`} target="_blank" rel="noreferrer" leftSection={<Globe size={14} />}>Discovery</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );

  // Each card ends with its own actions: the secondary on the left, the main one on the right
  const back = <Button variant="default" onClick={() => to(step - 1)}>Back</Button>;
  const done = (
    <Group gap="sm">
      {made && <Button variant="default" onClick={another}>Make another key</Button>}
      <Button onClick={() => leave(() => go('agents'))}>Done</Button>
    </Group>
  );
  const reach = (n: number) => n === 1 || (n === 2 && (!!made || client?.id === SIGN_IN)) || (n === 3 && ready);
  const tabs = <StepTabs step={step} reach={reach} onGo={to} />;
  const intro = forSkills && step === 1 && (
    <Alert variant="light" color="gray" icon={<Info size={18} />} title="Connect an agent to use your skills">
      Skills load through the same connection.
    </Alert>
  );

  return (
    <Page title="Connect" description="Make a key, then connect an app." actions={links} tabs={tabs} jump={false}>
      <div ref={body} className="connect">
        {intro}
        {step === 1 && (gate ?? blocked ?? (
          <Section title="Create a key" description="Name it and choose its access." footer={(
            <>
              <Button variant="subtle" onClick={() => leave(() => move({ step: 2, client: SIGN_IN }))}>Skip the key, connect an app that signs in</Button>
              <Button loading={busy} disabled={Number(access.hours) > MAX_HOURS} onClick={() => void issue()}>{made ? 'Create another key' : 'Create key'}</Button>
            </>
          )}>
            <Stack gap="lg">
              <Text size="sm" c="dimmed">One address gives your agent your spaces and skills.</Text>
              <KeyStep value={access} onChange={setAccess} tried={tried} onName={() => setNamed(true)} />
            </Stack>
          </Section>
        ))}
        {step === 1 && (gate || blocked) && <Section title="Create a key" description="Name it and choose its access.">{gate ?? blocked}</Section>}
        {step === 2 && (
          <Section title="Choose a client" description="Pick where it will connect." footer={<>{back}<Button disabled={!ready} onClick={() => to(3)}>Next</Button></>}>
            <Stack gap="lg">
              {made ? <KeyNotice token={made.issued.token} name={made.issued.subject} onCopied={() => setCopied(true)} />
                : <Text size="sm" c="dimmed">No key yet. Apps that sign in need none.</Text>}
              <ClientStep value={client?.id ?? ''} onChoose={choose} />
            </Stack>
          </Section>
        )}
        {step === 3 && (
          <ConnectStep choice={client?.id ?? ''} onChoice={(id) => move({ ...where, client: id }, true)} made={made} origin={origin}
            onCopied={() => setCopied(true)} hints={{ skills: !!skills.data, forSkills }}
            footer={<>{back}{done}</>} />
        )}
        {leaving && (
          <Alert className="leave" variant="light" color="gray" role="alert" title="You have not copied the key. Leave anyway?">
            <Group gap="sm" mt="xs">
              <Button size="sm" onClick={() => setLeaving(null)} data-autofocus autoFocus>Stay</Button>
              <Button size="sm" variant="default" onClick={() => { const run = leaving; setLeaving(null); setCopied(true); run(); }}>Leave</Button>
            </Group>
          </Alert>
        )}
      </div>
    </Page>
  );
}
