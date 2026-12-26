// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Anchor, Badge, Button, Group, Select, Stack, Switch, Text } from '../ui/kit';
import { Play } from '../icons';
import { StatusBadge } from '../ui/status';
import { useState } from 'react';
import { api, session, useApi } from '../api';
import { type Column, DataTable, ErrorBlock, Page, Section, Summary, useGo } from '../ui';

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
  const checkColumns: Column<Conformance['checks'][number]>[] = [
    { key: 'name', title: 'Check', render: (c) => <Stack gap={2} py={4}><Text size="sm">{c.name}</Text>{c.detail && <Text size="xs" c="dimmed" style={{ wordBreak: 'break-word' }}>{c.detail}</Text>}</Stack> },
    { key: 'level', title: 'Level', render: (c) => <Badge color="gray">{c.level}</Badge> },
    { key: 'result', title: 'Result', render: (c) => <StatusBadge tone={c.passed ? 'success' : 'danger'}>{c.passed ? 'Passed' : 'Failed'}</StatusBadge> },
  ];
  const needs = (text: string, page: string, label: string, id?: string) => (
    <Alert color="gray" variant="light">{text} <Anchor component="button" size="sm" onClick={() => go(page, id)}>{label}</Anchor></Alert>
  );

  return (
    <Page title="Quality" description="Check search finds the right documents.">
      <Section title="Retrieval evaluation"
        description="Runs each test question and scores it."
        actions={
          <Group gap={8}>
            <Select aria-label="Results checked" value={k} onChange={(v) => v && setK(v)} w={110}
              data={['1', '3', '5', '10', '20'].map((n) => ({ value: n, label: `Top ${n}` }))} />
            <Select aria-label="Mode" value={mode} onChange={(v) => v && setMode(v)} w={140}
              data={[{ value: 'auto', label: 'Best mode' }, ...(caps.data?.search.modes ?? []).map((m) => ({ value: m, label: m }))]} />
            <Button onClick={evaluate} loading={running === 'eval'} leftSection={<Play size={14} />}
              disabled={(!!running && running !== 'eval') || !r?.installed.quality || !r?.golden_exists}>Run</Button>
          </Group>
        }>
        <Stack gap="md">
          {r && !r.installed.quality && needs('Install the Retrieval Evaluation module first.', 'marketplace', 'Open modules', 'modules')}
          {r && (!r.golden || !r.golden_exists) && <Alert color="gray" variant="light">{session.saas() ? 'Quality checks are not set up for this organization yet.' : <>Set <code>pipeline.golden</code> to a golden question set in values.yaml first.</>}</Alert>}
          {error.eval && <ErrorBlock error={error.eval} />}
          {!report && !error.eval && r?.installed.quality && r.golden_exists && <Text size="sm" c="dimmed">No run yet.</Text>}
          {report && (
            <>
              <Summary title="Scores" items={[
                { label: `Recall@${report.k}`, info: 'Questions with a right document near the top.', value: Number(report[`recall@${report.k}`]).toFixed(2), warn: Number(report[`recall@${report.k}`]) < 0.8 },
                { label: 'MRR', info: 'How high the first right document ranks.', value: report.mrr.toFixed(2), warn: report.mrr < 0.8 },
                { label: 'Hit@1', info: 'Questions whose first result was right.', value: report['hit@1'].toFixed(2), warn: report['hit@1'] < 0.8 },
                { label: 'Leaks', info: 'Shown to the wrong reader. Keep at zero.', value: report.leaks.length, warn: report.leaks.length > 0 },
              ]} />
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
        description="Checks the gateway meets the standard."
        actions={
          <Button onClick={conform} loading={running === 'kit'} leftSection={<Play size={14} />}
            disabled={(!!running && running !== 'kit') || !r?.installed.conformance}>Run</Button>
        }>
        <Stack gap="md">
          {r && !r.installed.conformance && needs('Install the Conformance Kit module first.', 'marketplace', 'Open modules', 'modules')}
          {error.kit && <ErrorBlock error={error.kit} />}
          {!kit && !error.kit && r?.installed.conformance && <Text size="sm" c="dimmed">No run yet.</Text>}
          {kit && (
            <>
              <Text size="sm">
                <b>{kit.checks.filter((c) => c.passed).length} of {kit.checks.length}</b> checks passed against <span className="mono">{kit.url}</span>.
                {!kit.isolation && <Text span c="dimmed" size="sm"> Isolation skipped: this gateway does not sign its own tokens.</Text>}
              </Text>
              <Switch label="Only failed checks" checked={failedOnly} onChange={(e) => setFailedOnly(e.currentTarget.checked)} />
              <DataTable label="Conformance checks" columns={checkColumns} rows={kit.checks.filter((c) => !failedOnly || !c.passed)} rowKey={(c) => c.name} />
            </>
          )}
        </Stack>
      </Section>
    </Page>
  );
}
