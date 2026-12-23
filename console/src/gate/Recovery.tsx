// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The password reset screens: the email to send the link to, then the new password, typed twice.
import { PasswordInput } from '@mantine/core';
import type { Hints } from './FlowRenderer';

export const recoveryHints: Hints = { labels: { username: 'Email' } };
export const newPasswordHints: Hints = {
  labels: { password: 'New password' }, descriptions: { password: '8+ characters' },
};

// The second password field, checked in the browser only: the flow asks for the password once
export function ConfirmPassword({ value, error, busy, onChange }: {
  value: string; error?: string; busy: boolean; onChange: (value: string) => void;
}) {
  return (
    <PasswordInput label="Confirm password" required value={value} error={error} disabled={busy}
      autoComplete="new-password"
      onChange={(e) => onChange(e.currentTarget.value)} />
  );
}
