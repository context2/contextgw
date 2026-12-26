// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Anchor, Button, Group, Text, Tooltip } from '../../ui/kit';
import { Check, Copy } from '../../icons';
import { useCopy } from '../../ui/copy';
import { Chips, type DetailRow, DetailsCard, TextChip } from '../../ui/DetailParts';
import { Section, useGo } from '../../ui';
import { IdChip } from '../../ui/IdChip';
import { goToTab } from '../../ui/PageTabs';
import { plainName } from '../../ui/principals';
import { stamp } from '../../ui/stamp';
import { goConnect } from '../connect/link';
import { Markdown } from './Markdown';
import { type SkillDetailData } from './types';

const sourceText = (s?: { kind: string; repo?: string; ref?: string; path?: string } | null) =>
  (s?.repo ? `${s.repo}${s.path ? `/${s.path}` : ''} at ${s.ref ?? 'main'}` : 'Uploaded in the console');
const label = (g: string) => (g === '*' ? 'Everyone' : g);

// The latest version: its instructions beside a compact list of facts
export function SkillOverview({ data, findings }: { data: SkillDetailData; findings: number }) {
  const go = useGo();
  const { skill, latest } = data;
  if (!latest) return <Alert color="red" variant="light" title="Blocked">Every version is held back by a security check. Agents receive nothing.</Alert>;
  const h = latest.header;
  const kb = (n: number) => (n < 1024 ? `${n} B` : `${Math.round(n / 1024)} KB`);
  const tabLink = (tab: string, text: string, what: string) => (
    <Anchor component="button" type="button" size="sm" className="tabular" aria-label={`${text} ${what}, open the ${tab} tab`}
      onClick={() => goToTab(go, 'skills', tab, skill.name)}>{text}</Anchor>);
  const prompt = `Use the skill ${skill.name}.`;
  // Every figure is a row of the details list: no tiles on a detail page
  const rows: (DetailRow | false)[] = [
    ['Version', <Group key="v" gap={8} wrap="nowrap" component="span"><span className="mono">v{latest.version}</span><TextChip>Serving</TextChip></Group>],
    typeof latest.size === 'number' && ['Size', <span key="s" className="tabular">{kb(latest.size)}</span>],
    ['Files', tabLink('files', String(latest.files?.length ?? 0), 'files')],
    ['Loads, 7 days', <span key="l" className="tabular">{skill.loads_7d.toLocaleString()}</span>],
    ['Findings', tabLink('security', String(findings), 'findings')],
    ['Published', <span key="p" className="mono">{stamp(latest.published_at, 'local')}</span>],
    ['Published by', plainName(latest.published_by)],
    ['Source', sourceText(latest.source)],
    ['Who may use it', <Chips key="r" values={skill.read.map(label)} />],
    !!h.license && ['License', h.license],
    !!h.compatibility && ['Works with', h.compatibility],
    !!h.allowed_tools && ['Allowed tools', <Chips key="t" mono values={h.allowed_tools.split(/\s+/).filter(Boolean)} />],
    ['Digest', <IdChip key="d" value={latest.digest.slice(0, 19)} label="digest" />],
  ];
  return (
    <div className="detail-cols">
      <div className="detail-main">
        <Section title="Instructions" description="What the agent reads first."
          actions={<CopyLabelled value={prompt} />}>
          <Markdown source={latest.instructions} />
        </Section>
      </div>
      <div className="detail-side">
        <DetailsCard rows={rows} />
        {skill.loads_7d === 0 && (
          <Section title="Use this skill" description="Agents load it by name once connected.">
            <Text size="sm" c="dimmed">Ask a connected agent: <span className="mono">{prompt}</span></Text>
            <Group gap={8}>
              <Anchor component="button" type="button" size="sm" onClick={() => goConnect(go)}>Connect an agent</Anchor>
            </Group>
          </Section>
        )}
      </div>
    </div>
  );
}

// The prompt that loads the skill, copied with one labelled button
function CopyLabelled({ value }: { value: string }) {
  const [copied, copy] = useCopy();
  return (
    <Tooltip label={value}>
      <Button variant="default" leftSection={copied ? <Check size={16} /> : <Copy size={16} />} onClick={() => copy(value)}>
        {copied ? 'Copied' : 'Copy prompt'}
      </Button>
    </Tooltip>
  );
}
