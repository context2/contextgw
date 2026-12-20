// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Anchor, Badge, Button, Card, Group, RingProgress, Select, SimpleGrid, Stack, Switch, Text } from '@mantine/core';
import { CircleCheck, CircleX, Play } from '../icons';
import { useState } from 'react';
import { api, useApi } from '../api';
import { ErrorBlock, Page, Section, useGo } from '../ui';

interface Report {
  cases: number; k: number; mode: string; mrr: number; 'hit@1': number; golden: string;
  leaks: { query: string; document_id: string }[]; misses: string[];
  [metric: string]: unknown;
}
interface Conformance {
  url: string; passed: boolean; isolation: boolean;
  checks: { name: string; level: string; passed: boolean; detail: string }[];
}
interface RuntimeView { golden: string | null; golden_exists: boolean; installed: { quality: boolean; conformance: boolean } }

export default function QualityPage() {
  const runtime = useApi<RuntimeView>('/admin/console/runtime');
  const caps = useApi<{ search: { modes: string[] } }>('/capabilities');
  const go = useGo();
  const [k, setK] = useState('5');
  const [mode, setMode] = useState('auto');
  const [report, setReport] = useState<Report | null>(null);
  const [failedOnly, setFailedOnly] = useState(false);
  const [kit, setKit] = useState<Conformance | null>(null);
  const [running, setRunning] = useState<'eval' | 'kit' | null>(null);
  const [error, setError] = useState<{ eval?: string; kit?: string }>({});

  const evaluate = async () => {
    setRunning('eval');
    setError({});
    try {
      setReport(await api<Report>('/admin/console/evaluate', 'POST', { k: Number(k), mode: mode === 'auto' ? null : mode }));
    } catch (e) {
      setError({ eval: (e as Error).message });
    } finally {
      setRunning(null);
    }
  };
  const conform = async () => {
    setRunning('kit');
    setError({});
    try {
      setKit(await api<Conformance>('/admin/console/conformance', 'POST'));
    } catch (e) {
      setError({ kit: (e as Error).message });
    } finally {
      setRunning(null);
    }
  };
  const r = runtime.data;
  const needs = (text: string, page: string, label: string, id?: string) => (
    <Alert color="gray" variant="light">{text} <Anchor size="sm" onClick={() => go(page, id)}>{label}</Anchor></Alert>
  );

  return (
    <Page title="Quality" description="Check that retrieval finds the right documents and leaks none, and that the gateway meets the CXI standard.">
      <Section title="Retrieval evaluation"
        description="Runs every golden question as its own principal: recall, MRR, hit@1, and any document it must never see."
        actions={
          <Group gap={8}>
            <Select aria-label="Results checked" value={k} onChange={(v) => v && setK(v)} w={110}
              data={['1', '3', '5', '10', '20'].map((n) => ({ value: n, label: `Top ${n}` }))} />
            <Select aria-label="Mode" value={mode} onChange={(v) => v && setMode(v)} w={140}
              data={[{ value: 'auto', label: 'Best mode' }, ...(caps.data?.search.modes ?? []).map((m) => ({ value: m, label: m }))]} />
            <Button onClick={evaluate} loading={running === 'eval'} leftSection={<Play size={13} />}
              disabled={(!!running && running !== 'eval') || !r?.installed.quality || !r?.golden_exists}>Run</Button>
          </Group>
        }>
        <Stack gap="md">
          {r && !r.installed.quality && needs('Install the Retrieval Evaluation module first.', 'marketplace', 'Open Modules', 'modules')}
          {r && (!r.golden || !r.golden_exists) && <Alert color="gray" variant="light">Set <code>pipeline.golden</code> to a golden question set in values.yaml first.</Alert>}
          {error.eval && <ErrorBlock error={error.eval} />}
          {!report && !error.eval && r?.installed.quality && r.golden_exists && <Text size="sm" c="dimmed">No run yet.</Text>}
          {report && (
            <>
              <SimpleGrid cols={{ base: 2, md: 4 }} spacing="md">
                {([[`Recall@${report.k}`, Number(report[`recall@${report.k}`])], ['MRR', report.mrr], ['Hit@1', report['hit@1']]] as const).map(([label, value]) => (
                  <Card key={label} padding="md">
                    <Stack gap={4} align="center">
                      <RingProgress size={96} thickness={9} roundCaps sections={[{ value: value * 100, color: value >= 0.8 ? 'green' : value >= 0.5 ? 'yellow' : 'red' }]}
                        label={<Text ta="center" fw={600}>{value.toFixed(2)}</Text>} />
                      <Text size="xs" c="dimmed">{label}</Text>
                    </Stack>
                  </Card>
                ))}
                <Card padding="md">
                  <Stack gap={4} align="center">
                    <Text fz={32} fw={600} lh="96px" c={report.leaks.length ? 'red' : undefined}>{report.leaks.length}</Text>
                    <Text size="xs" c="dimmed">{report.leaks.length ? 'Leaks, must be zero' : 'Leaks, none found'}</Text>
                  </Stack>
                </Card>
              </SimpleGrid>
              <Text size="xs" c="dimmed">{report.cases} questions from {report.golden}, {report.mode} search.</Text>
              {report.leaks.length > 0 && (
                <Alert color="red" variant="light" title="A principal saw a document it must not">
                  {report.leaks.map((l) => <div key={l.query + l.document_id}>“{l.query}” → {l.document_id}</div>)}
                </Alert>
              )}
              {report.misses.length > 0 && (
                <Alert color="yellow" variant="light" title={`No expected document in the top ${report.k}`}>
                  {report.misses.map((m) => <div key={m}>“{m}”</div>)}
                </Alert>
              )}
            </>
          )}
        </Stack>
      </Section>

      <Section title="Conformance"
        description="Calls this gateway over HTTP as you: discovery, schemas, errors, auth, MCP, and isolation."
        actions={
          <Button onClick={conform} loading={running === 'kit'} leftSection={<Play size={13} />}
            disabled={(!!running && running !== 'kit') || !r?.installed.conformance}>Run</Button>
        }>
        <Stack gap="md">
          {r && !r.installed.conformance && needs('Install the Conformance Kit module first.', 'marketplace', 'Open Modules', 'modules')}
          {error.kit && <ErrorBlock error={error.kit} />}
          {!kit && !error.kit && r?.installed.conformance && <Text size="sm" c="dimmed">No run yet.</Text>}
          {kit && (
            <>
              <Text size="sm">
                <b>{kit.checks.filter((c) => c.passed).length} of {kit.checks.length}</b> checks passed against <span className="mono">{kit.url}</span>.
                {!kit.isolation && <Text span c="dimmed" size="sm"> Isolation skipped: this gateway does not sign its own tokens.</Text>}
              </Text>
              <Switch label="Only failed checks" checked={failedOnly} onChange={(e) => setFailedOnly(e.currentTarget.checked)} />
              <div className="table-wrap">
                {kit.checks.filter((c) => !failedOnly || !c.passed).map((c) => (
                  <Group key={c.name} className="row-divided" px="md" py={10} gap="sm" wrap="nowrap" align="flex-start">
                    {c.passed ? <CircleCheck size={16} style={{ color: 'rgb(var(--contextgw-success))', flexShrink: 0, marginTop: 2 }} />
                      : <CircleX size={16} style={{ color: 'rgb(var(--contextgw-danger))', flexShrink: 0, marginTop: 2 }} />}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <Text size="sm">{c.name}</Text>
                      {c.detail && <Text size="xs" c="dimmed" style={{ wordBreak: 'break-word' }}>{c.detail}</Text>}
                    </div>
                    <Badge color="gray">{c.level}</Badge>
                  </Group>
                ))}
              </div>
            </>
          )}
        </Stack>
      </Section>
    </Page>
  );
}
