// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Group, Text } from '@mantine/core';
import type { ReactNode } from 'react';
import { session } from '../api';
import { Page, Section } from '../ui';
import MyApps from './me/MyApps';
import MyTokens from './me/MyTokens';

export default function Settings() {
  return (
    <Page title="Settings" description="Your tokens and your session.">
      <MyTokens />
      <MyApps />

      <Section title="Session">
        <div className="rows">
          <Row label="Signed in as">{session.claims().name || session.claims().email || session.claims().sub || 'Administrator'}</Row>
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
