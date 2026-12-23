// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Inviting a person into one of the tenant's organizations: they join it once they accept.
import { Button, Group, Modal, Select, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { api } from '../api';
import { CopyButton, notify } from '../ui';
import { consoleHref } from './context';

export interface Invite { email: string; org: string; role: 'admin' | 'developer' | 'member'; invited_by: string; created_at: number; expires_at: number }

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const ROLES = [{ value: 'member', label: 'Member: search and ask' }, { value: 'developer', label: 'Developer: also spaces and agents' },
  { value: 'admin', label: 'Admin: also people and settings' }];

export function InviteDialog({ opened, orgs, onClose, onSent }: {
  opened: boolean; orgs: { value: string; label: string }[]; onClose: () => void; onSent?: () => void;
}) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<string>('member');
  const [org, setOrg] = useState<string | null>(null);
  const chosen = org ?? orgs[0]?.value ?? null;
  const link = `${window.location.origin}${consoleHref('login')}`;
  const send = async () => {
    if (!chosen) return;
    const done = await notify(api('/admin/console/invites', 'POST', { email: email.trim(), org_id: chosen, role }), `Invited ${email.trim()}`);
    if (done) { setEmail(''); onSent?.(); onClose(); }
  };
  return (
    <Modal opened={opened} onClose={onClose} title="Invite a teammate">
      <Stack gap="sm">
        <TextInput label="Email" type="email" value={email} data-autofocus placeholder="name@example.com"
          onChange={(e) => setEmail(e.currentTarget.value)} error={email && !EMAIL.test(email.trim()) ? 'Not an email address' : undefined} />
        <Select label="Organization" data={orgs} value={chosen} allowDeselect={false} onChange={setOrg} />
        <Select label="Role" data={ROLES} value={role} allowDeselect={false} onChange={(v) => v && setRole(v)} />
        <Text size="xs" c="dimmed">They accept within 14 days after signing in with this email. Share the sign-in link:</Text>
        <Group gap={8} wrap="nowrap"><Text size="xs" className="mono" truncate style={{ flex: 1 }}>{link}</Text><CopyButton value={link} label="Copy link" /></Group>
        <Group justify="flex-end" gap={8}>
          <Button variant="default" onClick={onClose}>Cancel</Button>
          <Button disabled={!EMAIL.test(email.trim()) || !chosen} onClick={send}>Invite</Button>
        </Group>
      </Stack>
    </Modal>
  );
}
