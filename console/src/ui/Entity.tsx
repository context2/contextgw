// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, Card, Drawer, Radio, Tooltip } from '@arco-design/web-react';
import { type ReactNode, useMemo, useState } from 'react';
import { Braces, Check, Copy } from '../icons';
import { useCopy } from './copy';
import { toYaml } from './yaml';

type Format = 'json' | 'yaml';

export function ConfigDrawer({ title, value, visible, onClose }: {
  title: string; value: unknown; visible: boolean; onClose: () => void;
}) {
  const [format, setFormat] = useState<Format>('json');
  const [copied, copy] = useCopy();
  const text = useMemo(() => (format === 'json' ? JSON.stringify(value, null, 2) : toYaml(value)), [value, format]);
  return (
    <Drawer visible={visible} onCancel={onClose} width={560} footer={null} title={title}>
      <div className="cx-toolbar" style={{ marginBottom: 16 }}>
        <Radio.Group type="button" size="small" value={format} aria-label="Format" onChange={setFormat}>
          <Radio value="json">JSON</Radio>
          <Radio value="yaml">YAML</Radio>
        </Radio.Group>
        <span className="cx-toolbar-grow" />
        <Button size="small" type="outline" icon={copied ? <Check size={14} /> : <Copy size={14} />} onClick={() => copy(text)}>
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre className="cx-code cx-config-pre" tabIndex={0} aria-label={`${title} as ${format.toUpperCase()}`}>{text}</pre>
    </Drawer>
  );
}

export function EntityHeader(props: {
  status?: ReactNode; facts: [string, ReactNode][]; config?: unknown; configTitle?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Card bordered>
      <div className="cx-entity">
        {(props.status || props.config !== undefined) && (
          <div className="cx-entity-top">
            {props.status}
            <span className="cx-toolbar-grow" />
            {props.config !== undefined && (
              <Tooltip content="See this entity as JSON or YAML">
                <Button size="small" type="outline" icon={<Braces size={14} />} onClick={() => setOpen(true)}>
                  View configuration
                </Button>
              </Tooltip>
            )}
          </div>
        )}
        <dl className="cx-facts">
          {props.facts.map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
      </div>
      {props.config !== undefined && (
        <ConfigDrawer title={props.configTitle ?? 'Configuration'} value={props.config} visible={open} onClose={() => setOpen(false)} />
      )}
    </Card>
  );
}
