// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Anchor, Badge, Button, Group, Stack, Text, TextInput } from '@mantine/core';
import { useState } from 'react';
import { api } from '../../api';
import { EmptyBlock, Section, Summary, notify, useGo } from '../../ui';
import { type Insights, type QualityReport, type Recommendation, SKILLS, issueText } from './types';
import { Teaser } from './Teaser';

// The organization-wide Ultimate features: suggestions for a task, and a health check of every skill
export function SkillInsights({ on, admin }: { on?: Insights; admin: boolean }) {
  const go = useGo();
  const [task, setTask] = useState('');
  const [found, setFound] = useState<Recommendation | null>(null);
  const [report, setReport] = useState<QualityReport | null>(null);
  const [busy, setBusy] = useState('');
  if (!on || !(on.recommend || on.quality)) return <Teaser ultimate />;

  const suggest = async () => {
    setBusy('task');
    const result = await notify(api<Recommendation>(`${SKILLS}/recommend`, 'POST', { task, top_k: 3 }), 'Suggestions ready');
    setBusy('');
    if (result) setFound(result);
  };
  const check = async () => {
    setBusy('health');
    const result = await notify(api<QualityReport>(`${SKILLS}/quality`, 'POST', {}), 'Health check finished');
    setBusy('');
    if (result) setReport(result);
  };
  return (
    <>
      {on.recommend && (
        <Section title="Try a task" description="See which skills an agent would pick.">
          <form onSubmit={(e) => { e.preventDefault(); if (task.trim()) void suggest(); }}>
            <Group align="flex-end" gap={8} wrap="wrap">
              <TextInput label="Task" placeholder="Fill in a tax form from a spreadsheet" value={task} w={460} maw="100%"
                onChange={(e) => setTask(e.currentTarget.value)} />
              <Button type="submit" loading={busy === 'task'} disabled={!task.trim()}>Find skills</Button>
            </Group>
          </form>
          {found && (
            <Stack gap={6} mt="md">
              {found.skills.length === 0 && <Text size="sm" c="dimmed">No skill fits this task.</Text>}
              {found.skills.map((s) => (
                <Group key={s.name} gap={8}>
                  <Anchor component="button" type="button" size="sm" fw={600} onClick={() => go('skills', s.name)}>{s.name}</Anchor>
                  <Badge color="gray" variant="light">{Math.round(s.confidence * 100)}% sure</Badge>
                </Group>
              ))}
              {found.outcome === 'low_confidence' && <Text size="sm" c="dimmed">These are weak matches.</Text>}
            </Stack>
          )}
        </Section>
      )}
      {on.quality && report && (
        <Summary items={[
          { label: 'Skills checked', info: 'Skills in the last check.', value: report.checked },
          { label: 'Issues', info: 'Problems the check found.', value: report.items.length },
        ]} />
      )}
      {on.quality && (
        <Section title="Skill health" description="Finds copies, clashes and stale skills."
          actions={admin ? <Button variant="default" loading={busy === 'health'} onClick={check}>Run health check</Button> : undefined}>
          {!report ? (
            // copy-ok: the run button sits in the section header
            <EmptyBlock art="skills" title="No check yet" description="Run one to see issues." />
          ) : (
            <Stack gap="md">

              {report.items.length === 0 && <Text size="sm" c="dimmed">Every skill looks healthy.</Text>}
              {report.items.map((item, i) => (
                <Group key={`${item.name}-${i}`} gap={8} wrap="nowrap" align="flex-start">
                  <Anchor component="button" type="button" size="sm" fw={600} onClick={() => go('skills', item.name)}>{item.name}</Anchor>
                  <Text size="sm">{issueText(item)}</Text>
                </Group>
              ))}
            </Stack>
          )}
        </Section>
      )}
    </>
  );
}
