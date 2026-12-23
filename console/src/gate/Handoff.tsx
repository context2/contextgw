// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A step these pages do not draw goes on at the stock sign-in page, with the same route and query.
import { Anchor, Loader, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { identity } from './flow';
import { handoffUrl } from './logic';

export function Handoff({ search }: { search?: string }) {
  const [target, setTarget] = useState('');
  useEffect(() => {
    void identity().then(({ url }) => {
      const to = handoffUrl(url, window.location.pathname, search ?? window.location.search);
      setTarget(to);
      window.location.replace(to);
    });
  }, [search]);
  return (
    <Stack align="center" gap="sm" py="lg" role="status" aria-live="polite">
      <Loader size="sm" />
      <Text size="sm" c="dimmed">Opening the next step…</Text>
      {target && <Anchor href={target} size="sm">Continue</Anchor>}
    </Stack>
  );
}
