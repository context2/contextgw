// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, Card, Drawer, Group, SegmentedControl } from '@mantine/core';
import { type ReactNode, useMemo, useState } from 'react';
import { CopyButton, Facts } from '../ui';
import { Braces } from '../icons';
import { toYaml } from './yaml';

type Format = 'json' | 'yaml';

export function ConfigDrawer({ title, value, visible, onClose }: {
  title: string; value: unknown; visible: boolean; onClose: () => void;
}) {
  const [format, setFormat] = useState<Format>('yaml');
  const text = useMemo(() => (format === 'json' ? JSON.stringify(value, null, 2) : toYaml(value)), [value, format]);
  return (
    <Drawer opened={visible} onClose={onClose} title={title}>
      <Group justify="space-between" mb="md">
        <SegmentedControl value={format} onChange={(v) => setFormat(v as Format)} aria-label="Format"
          data={[{ value: 'yaml', label: 'YAML' }, { value: 'json', label: 'JSON' }]} />
        <CopyButton value={text} />
      </Group>
      <pre className="code" tabIndex={0} aria-label={`${title} as ${format.toUpperCase()}`}>{text}</pre>
    </Drawer>
  );
}

export function EntityHeader(props: { status?: ReactNode; facts: [string, ReactNode][]; config?: unknown; configTitle?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Card>
      {(props.status || props.config !== undefined) && (
        <Group justify="space-between" mb="lg">
          <div>{props.status}</div>
          {props.config !== undefined && (
            <Button variant="default" size="xs" leftSection={<Braces size={14} />} onClick={() => setOpen(true)}>
              Configuration
            </Button>
          )}
        </Group>
      )}
      <Facts items={props.facts} />
      {props.config !== undefined && (
        <ConfigDrawer title={props.configTitle ?? 'Configuration'} value={props.config} visible={open} onClose={() => setOpen(false)} />
      )}
    </Card>
  );
}
