// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Anchor, Badge, Group, Text } from '@mantine/core';
import { CopyButton, Section, useGo } from '../../ui';
import { IdChip } from '../../ui/IdChip';
import { goToTab } from '../../ui/PageTabs';
import { stamp } from '../../ui/stamp';
import { goConnect } from '../connect/link';
import { Markdown } from './Markdown';
import { type SkillDetailData } from './types';

const sourceText = (s?: { kind: string; repo?: string; ref?: string; path?: string } | null) =>
  (s?.repo ? `${s.repo}${s.path ? `/${s.path}` : ''} at ${s.ref ?? 'main'}` : 'Uploaded in the console');
const label = (g: string) => (g === '*' ? 'Everyone' : g);

// The latest version: its instructions beside a compact list of facts
export function SkillOverview({ data }: { data: SkillDetailData }) {
  const go = useGo();
  const { skill, latest } = data;
  if (!latest) return <Alert color="red" variant="light" title="Blocked">Every version is held back by a security check. Agents receive nothing.</Alert>;
  const h = latest.header;
  const chips = (list: string[]) => <span className="skill-chips">{list.map((x) => <Badge key={x} component="span" color="gray" variant="light" className="mono">{x}</Badge>)}</span>;
  const facts: { k: string; v: React.ReactNode }[] = [
    { k: 'Who may use it', v: (
      <span className="skill-chips">
        {skill.read.map((g) => (
          <Badge key={g} component="button" type="button" color="gray" variant="light" style={{ cursor: 'pointer' }} aria-label={`${label(g)}, open access`}
            onClick={() => goToTab(go, 'skills', 'access', skill.name)}>{label(g)}</Badge>
        ))}
      </span>
    ) },
    { k: 'Source', v: sourceText(latest.source) },
    { k: 'Published by', v: latest.published_by },
    { k: 'Published', v: <span className="mono">{stamp(latest.published_at, 'local')}</span> },
    ...(h.license ? [{ k: 'License', v: h.license }] : []),
    ...(h.compatibility ? [{ k: 'Works with', v: h.compatibility }] : []),
    ...(h.allowed_tools ? [{ k: 'Allowed tools', v: chips(h.allowed_tools.split(/\s+/).filter(Boolean)) }] : []),
    { k: 'Digest', v: <IdChip value={latest.digest.slice(0, 19)} label="digest" /> },
  ];
  return (
    <div className="skill-cols">
      <div>
        <Section title="Instructions" description="What the agent reads first." actions={<CopyButton value={latest.instructions} label="Copy" />}>
          <Markdown source={latest.instructions} />
        </Section>
      </div>
      <div>
        <Section title="Details" description={`Version ${latest.version}, the one agents receive.`}>
          <dl className="skill-facts">
            {facts.map((f) => <div key={f.k}><dt>{f.k}</dt><dd>{f.v}</dd></div>)}
          </dl>
        </Section>
        <Section title="Use this skill" description="Agents load it over MCP.">
          <Group gap="xs" wrap="nowrap" justify="space-between" className="prompt-row">
            <Text size="sm" className="mono">Use the skill {skill.name}.</Text>
            <CopyButton value={`Use the skill ${skill.name}.`} label="Copy prompt" />
          </Group>
          <Text size="sm" c="dimmed" mt="xs">
            Ask a connected agent to use {skill.name}.{skill.loads_7d > 0 ? '' : <> No agent has loaded it yet. <Anchor component="button" type="button" size="sm" onClick={() => goConnect(go)}>Connect an agent</Anchor></>}
          </Text>
        </Section>
      </div>
    </div>
  );
}
