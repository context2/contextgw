// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Button } from '../ui/kit';
import { Screen } from '../ui/Screen';
import { useTitle } from '../ui';
import { BASE, consoleHref } from '../ui/context';

type Kind = 'pending' | 'unavailable';
const KINDS: Kind[] = ['pending', 'unavailable'];

// The console path that is a status screen, if it is one: these are shown without a session
export const statusKind = (path: string): Kind | null => KINDS.find((k) => new RegExp(`^${BASE}/${k}/?$`).test(path)) ?? null;

const again = <Button component="a" href={consoleHref('login')} size="sm">Sign In Again</Button>;
const retry = <Button size="sm" onClick={() => window.location.reload()}>Try Again</Button>;

/** Approved admins only: the account exists, an administrator has not opened it yet. */
export function WaitingForApproval() {
  return (
    <Screen art="clock" title="Waiting for approval"
      text="An administrator will approve your account soon."
      actions={again} />
  );
}

export function IdentityUnreachable() {
  return (
    <Screen art="alert" title="Sign in is unavailable"
      text="Try again in a moment."
      actions={again} />
  );
}

export function NotSetUp() {
  return (
    <Screen art="key" title="Single sign-on is not set up"
      text="Run this on the gateway host, then set identity.sso."
      command="cx link" />
  );
}

export function SignInUnavailable() {
  return (
    <Screen art="alert" title="Sign in is unavailable"
      text="Try again in a moment." actions={retry} />
  );
}

export default function Status({ kind }: { kind: Kind }) {
  const reason = new URLSearchParams(window.location.search).get('reason') ?? '';
  useTitle('Sign in');
  if (kind === 'pending') return <WaitingForApproval />;
  if (reason === 'provider') return <IdentityUnreachable />;
  if (reason === 'not-set-up') return <NotSetUp />;
  return <SignInUnavailable />;
}
