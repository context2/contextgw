// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, Group, Text } from '@mantine/core';
import { LogOut } from '../icons';
import type { ReactNode } from 'react';
import { session } from '../api';
import { Page, Section } from '../ui';
import MyTokens from './me/MyTokens';

export default function Settings() {
  return (
    <Page title="Settings" description="Your tokens and your session.">
      <MyTokens />

      <Section title="Session"
        actions={<Button variant="default" leftSection={<LogOut size={13} />} onClick={session.signOut}>Sign out</Button>}>
        <div className="rows">
          <Row label="Signed in as">{session.claims().email ?? session.claims().sub ?? 'Administrator'}</Row>
          <Row label="Token storage" hint="Cleared when this tab closes">Session storage</Row>
        </div>
      </Section>
    </Page>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <Group justify="space-between" wrap="wrap" gap="xs" className="row">
      <div>
        <Text size="sm" fw={500}>{label}</Text>
        {hint && <Text size="xs" c="dimmed">{hint}</Text>}
      </div>
      <Text size="sm" component="div">{children}</Text>
    </Group>
  );
}
