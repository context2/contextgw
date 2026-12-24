// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Tabs } from '@mantine/core';
import { Check } from '../../icons';

export const STEPS = ['Create a key', 'Choose a client', 'Connect'];

// The steps as the page's own tabs: a passed one shows a check, one not reachable yet stays muted
export function StepTabs({ step, reach, onGo }: { step: number; reach: (n: number) => boolean; onGo: (n: number) => void }) {
  return (
    <Tabs className="step-tabs" value={String(step)} onChange={(v) => v && onGo(Number(v))} aria-label="Steps">
      <Tabs.List>
        {STEPS.map((label, i) => {
          const n = i + 1;
          return (
            <Tabs.Tab key={label} value={String(n)} disabled={n !== step && !reach(n)} aria-current={n === step ? 'step' : undefined}
              leftSection={<span className="tab-num" aria-hidden="true">{n < step ? <Check size={12} /> : n}</span>}>
              {label}<span className="sr-only">, step {n} of 3</span>
            </Tabs.Tab>
          );
        })}
      </Tabs.List>
    </Tabs>
  );
}
