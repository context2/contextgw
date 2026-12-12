// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, Code, Stack, Text, Title } from '@mantine/core';
import { AlertCircle, CircleCheck, CircleX, Lock } from '../icons';
import { AsciiField } from '../ui/Ascii';
import { Logo } from '../ui/Logo';
import { ThemeToggle } from '../ui/Shell';
import { session } from '../api';
import { useTitle } from '../ui';

export type Kind = 'denied' | 'pending' | 'signed-out' | 'unavailable' | 'noaccess';
const KINDS: Kind[] = ['denied', 'pending', 'signed-out', 'unavailable'];

// The console path that is a status screen, if it is one: these are shown without a session
export const statusKind = (path: string): Kind | null => KINDS.find((k) => new RegExp(`^/console/${k}/?$`).test(path)) ?? null;

const DENIED: Record<string, string> = {
  domain: 'Your email address is not from a domain this gateway allows, or the provider has not verified it.',
  group: 'Your account is not in a group that may sign in here.',
  disabled: 'Your account has been disabled by an administrator.',
  'not-allowed': 'Your account has not been added to this gateway yet. Ask an administrator.',
  'sign-in': 'The sign-in could not be completed. Start again.',
  token: 'The identity provider answered, but its answer could not be verified. Start again, and tell an administrator if it keeps happening.',
  provider: 'The identity provider refused the sign-in.',
  link: 'This sign-in link was already used, or it has expired. Ask for a new one.',
};
const UNAVAILABLE: Record<string, string> = {
  'not-set-up': 'Single sign-on is not set up for this gateway.',
  provider: 'The identity provider cannot be reached right now. Try again in a moment.',
  'link-off': 'Sign-in links are switched off while single sign-on is set up.',
};

export default function Status({ kind, name }: { kind: Kind; name?: string }) {
  const reason = new URLSearchParams(window.location.search).get('reason') ?? '';
  useTitle(kind === 'signed-out' ? 'Signed out' : 'Sign in');
  const text: Record<Kind, [string, string]> = {
    denied: ['You cannot sign in', DENIED[reason] ?? 'Your sign-in was refused.'],
    pending: ['Waiting for approval', 'Your account is created. An administrator has to approve it before you can use the console. Sign in again after that.'],
    'signed-out': ['You are signed out', 'Your console session has ended on this device. Sign in again whenever you are ready.'],
    unavailable: ['Sign in is unavailable', UNAVAILABLE[reason] ?? 'Sign in is not available right now.'],
    noaccess: ['This console is for administrators', `${name ?? 'You'} signed in, but the account has no admin access. Ask an administrator for it.`],
  };
  const [title, body] = text[kind];
  const Icon = { denied: CircleX, pending: Lock, 'signed-out': CircleCheck, unavailable: AlertCircle, noaccess: Lock }[kind];
  return (
    <div className="signin">
      <div className="signin-top">
        <Logo size={24} />
        <ThemeToggle />
      </div>
      <AsciiField className="signin-ascii" cols={180} rows={48} variant="rain" fps={12} />
      <main className="signin-main">
        <Stack gap="lg" className="signin-form">
          <div>
            <Icon size={32} aria-hidden style={{ marginBottom: 14, color: kind === 'signed-out' ? 'rgb(var(--contextgw-success))' : undefined }} />
            <Title order={1} fz={24} fw={600} lts={-0.3}>{title}</Title>
            <Text size="sm" c="dimmed" mt={6}>{body}</Text>
          </div>
          {reason === 'not-set-up' && (
            <Text size="sm">On the gateway host, run <Code>cx console-link</Code> to sign in once, then set <Code>identity.sso</Code> in values.yaml.</Text>
          )}
          {kind === 'noaccess' && <Button size="md" fullWidth onClick={() => void session.signOut()}>Sign out</Button>}
          {kind !== 'noaccess' && (kind !== 'pending' && kind !== 'unavailable' || reason === 'provider') && (
            <Button component="a" href="/console/login" size="md" fullWidth>{kind === 'signed-out' ? 'Sign in' : 'Sign in again'}</Button>
          )}
        </Stack>
      </main>
    </div>
  );
}
