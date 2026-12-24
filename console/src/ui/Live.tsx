// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A small dot in the top bar: whether the console is updating by itself, with the reason in its tooltip.
import { Tooltip } from '@mantine/core';
import { useEffect } from 'react';
import { type LiveState, startLive, useLiveState } from '../live';

const SAID: Record<Exclude<LiveState, 'off'>, { label: string; color: string }> = {
  live: { label: 'Connected', color: 'var(--mantine-color-green-6)' },
  connecting: { label: 'Connecting', color: 'var(--mantine-color-gray-5)' },
  retrying: { label: 'Reconnecting', color: 'var(--mantine-color-yellow-6)' },
  polling: { label: 'Reconnecting, refreshing every 30 seconds', color: 'var(--mantine-color-yellow-6)' },
  paused: { label: 'Paused while this tab is hidden', color: 'var(--mantine-color-gray-5)' },
};

export function LiveStatus() {
  useEffect(() => startLive(), []);
  const state = useLiveState();
  if (state === 'off') return null;
  const { label, color } = SAID[state];
  return (
    <Tooltip label={`Live updates: ${label}`}>
      <span className="live-dot" role="img" aria-label={`Live updates: ${label}`}
        style={{ display: 'inline-block', width: 8, height: 8, margin: '0 6px', borderRadius: '50%', background: color, flex: 'none' }} />
    </Tooltip>
  );
}
