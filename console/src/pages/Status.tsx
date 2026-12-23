// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button, Code, Stack, Text, Title } from '@mantine/core';
import { AlertCircle, CircleX, Lock } from '../icons';
import { Logo } from '../ui/Logo';
import { ThemeToggle } from '../ui/Shell';
import { useTitle } from '../ui';
import { BASE, consoleHref } from '../ui/context';

export type Kind = 'denied' | 'pending' | 'unavailable';
const KINDS: Kind[] = ['denied', 'pending', 'unavailable'];

// The console path that is a status screen, if it is one: these are shown without a session
export const statusKind = (path: string): Kind | null => KINDS.find((k) => new RegExp(`^${BASE}/${k}/?$`).test(path)) ?? null;

const DENIED: Record<string, string> = {
  'oauth-client': 'The app that sent you here is not registered with this gateway, or its return address is not one it registered.',
};
const UNAVAILABLE: Record<string, string> = {
  'not-set-up': 'Single sign-on is not set up for this gateway.',
  provider: 'The identity provider cannot be reached right now. Try again in a moment.',
};

export default function Status({ kind }: { kind: Kind }) {
  const reason = new URLSearchParams(window.location.search).get('reason') ?? '';
  useTitle('Sign in');
  const text: Record<Kind, [string, string]> = {
    denied: ['This app cannot sign you in', DENIED[reason] ?? 'The request was refused.'],
    pending: ['Waiting for approval', 'Your account is created. An administrator has to approve it before you can use the console. You do not need to do anything else: sign in again once you have been approved.'],
    unavailable: ['Sign in is unavailable', UNAVAILABLE[reason] ?? 'Sign in is not available right now.'],
  };
  const [title, body] = text[kind];
  const Icon = { denied: CircleX, pending: Lock, unavailable: AlertCircle }[kind];
  return (
    <div className="signin">
      <div className="signin-top">
        <Logo size={24} />
        <ThemeToggle />
      </div>
      <main className="signin-main">
        <Stack gap="lg" className="signin-form">
          <div>
            <Icon size={32} aria-hidden style={{ marginBottom: 14 }} />
            <Title order={1} fz={24} fw={600} lts={-0.3}>{title}</Title>
            <Text size="sm" c="dimmed" mt={6}>{body}</Text>
            {kind === 'pending' && (
              <Text size="xs" c="dimmed" mt={10}>
                Not what you expected? Ask the person who runs this gateway, and tell them the email address you signed in with.
              </Text>
            )}
          </div>
          {reason === 'not-set-up' && (
            <Text size="sm">On the gateway host, run <Code>cx link</Code> to sign in once, then set <Code>identity.sso</Code> in values.yaml.</Text>
          )}
          {kind === 'unavailable' && reason === 'provider' && (
            <Button component="a" href={consoleHref('login')} size="md" fullWidth>Sign in again</Button>
          )}
        </Stack>
      </main>
    </div>
  );
}
