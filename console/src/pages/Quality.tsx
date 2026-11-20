// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Alert, Button, Card, Divider, Grid, Select, Tag, Typography } from '@arco-design/web-react';
import { CircleCheck, CircleX, FlaskConical, Gauge, Play } from '../icons';
import { Fragment, type ReactNode, useState } from 'react';
import { api, useApi } from '../api';
import { IconTile, Page, Stat, useGo } from '../ui';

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
  const [k, setK] = useState(5);
  const [mode, setMode] = useState('auto');
  const [report, setReport] = useState<Report | null>(null);
  const [kit, setKit] = useState<Conformance | null>(null);
  const [running, setRunning] = useState<'eval' | 'kit' | null>(null);
  const [error, setError] = useState<{ eval?: string; kit?: string }>({});

  const evaluate = async () => {
    setRunning('eval');
    setError({});
    try {
      setReport(await api<Report>('/admin/console/evaluate', 'POST', { k, mode: mode === 'auto' ? null : mode }));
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

  return (
    <Page title="Quality" icon={<Gauge size={22} />}
      description="Check that retrieval finds the right documents and leaks none, and that this gateway follows the context provider standard.">
      <Section icon={<Gauge size={20} />} title="Retrieval Evaluation"
        text="Runs every golden question as its own principal against the live spaces: recall, MRR and hit@1, and any document a principal should never see.">
        {r && !r.installed.quality && (
          <Alert type="info" style={{ marginTop: 16 }}
            action={<Button size="small" type="text" onClick={() => go('modules')}>Modules</Button>}
            content="Install the Retrieval Evaluation module to score retrieval." />
        )}
        {r && (!r.golden || !r.golden_exists) && (
          <Alert type="info" style={{ marginTop: 16 }}
            action={<Button size="small" type="text" onClick={() => go('runtime')}>Runtime</Button>}
            content="Set the golden question set on the Runtime page first." />
        )}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end', marginTop: 16 }}>
          <Labelled label="Results Checked">
            <Select aria-label="Results Checked" value={k} onChange={(v: number) => setK(Number(v))} style={{ width: 160 }}>
              {[1, 3, 5, 10, 20].map((n) => <Select.Option key={n} value={n}>Top {n}</Select.Option>)}
            </Select>
          </Labelled>
          <Labelled label="Mode">
            <Select aria-label="Mode" value={mode} onChange={(v: string) => setMode(v)} style={{ width: 160 }}>
              <Select.Option value="auto">Best available</Select.Option>
              {(caps.data?.search.modes ?? []).map((m) => <Select.Option key={m} value={m}>{m}</Select.Option>)}
            </Select>
          </Labelled>
          <Button type="primary" onClick={evaluate} loading={running === 'eval'}
            disabled={(!!running && running !== 'eval') || !r?.installed.quality || !r?.golden_exists}
            icon={running === 'eval' ? undefined : <Play size={14} />}>
            {running === 'eval' ? 'Evaluating' : 'Run Evaluation'}
          </Button>
        </div>
        {error.eval && <Alert type="error" style={{ marginTop: 16 }} content={error.eval} />}
        {report && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16, marginTop: 24 }}>
            <Grid.Row gutter={[16, 16]}>
              <Grid.Col xs={12} md={6}>
                <Stat label={`Recall@${report.k}`} value={Number(report[`recall@${report.k}`]).toFixed(2)} icon={<Gauge size={18} />} />
              </Grid.Col>
              <Grid.Col xs={12} md={6}>
                <Stat label="MRR" value={report.mrr.toFixed(2)} icon={<Gauge size={18} />} />
              </Grid.Col>
              <Grid.Col xs={12} md={6}>
                <Stat label="Hit@1" value={report['hit@1'].toFixed(2)} icon={<Gauge size={18} />} />
              </Grid.Col>
              <Grid.Col xs={12} md={6}>
                <Stat label="Leaks" value={report.leaks.length} icon={report.leaks.length ? <CircleX size={18} /> : <CircleCheck size={18} />} />
              </Grid.Col>
            </Grid.Row>
            <span style={{ fontSize: 12, color: 'var(--color-text-3)' }}>
              {report.cases} questions from {report.golden}, {report.mode} search.
            </span>
            {report.leaks.length > 0 && (
              <Alert type="error" title="Leaks: a principal saw a document it must not."
                content={report.leaks.map((l) => <div key={l.query + l.document_id}>“{l.query}” → {l.document_id}</div>)} />
            )}
            {report.misses.length > 0 && (
              <Alert type="warning" title={`No expected document in the top ${report.k}:`}
                content={report.misses.map((m) => <div key={m}>“{m}”</div>)} />
            )}
          </div>
        )}
      </Section>

      <Section icon={<FlaskConical size={20} />} title="Conformance"
        text="Calls this gateway over HTTP as you: discovery, schemas, problem details, authentication, MCP, and isolation with a token that may read nothing.">
        {r && !r.installed.conformance && (
          <Alert type="info" style={{ marginTop: 16 }}
            action={<Button size="small" type="text" onClick={() => go('modules')}>Modules</Button>}
            content="Install the Conformance Kit module to run these checks." />
        )}
        <Button type="primary" style={{ marginTop: 16 }} onClick={conform} loading={running === 'kit'}
          disabled={(!!running && running !== 'kit') || !r?.installed.conformance}
          icon={running === 'kit' ? undefined : <Play size={14} />}>
          {running === 'kit' ? 'Checking' : 'Run Conformance'}
        </Button>
        {error.kit && <Alert type="error" style={{ marginTop: 16 }} content={error.kit} />}
        {kit && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 24 }}>
            <Alert type={kit.passed ? 'success' : 'error'} content={<>
              {kit.checks.filter((c) => c.passed).length} of {kit.checks.length} checks passed against {kit.url}.
              {!kit.isolation && ' Isolation checks were skipped: this gateway does not sign its own tokens.'}
            </>} />
            <div>
              {kit.checks.map((c, i) => (
                <Fragment key={c.name}>
                  {i > 0 && <Divider style={{ margin: 0 }} />}
                  <div style={{ display: 'flex', gap: 12, padding: '8px 0', alignItems: 'flex-start' }}>
                    {c.passed ? <CircleCheck size={18} style={{ color: 'rgb(var(--success-6))', flexShrink: 0 }} />
                      : <CircleX size={18} style={{ color: 'rgb(var(--danger-6))', flexShrink: 0 }} />}
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, color: 'var(--color-text-1)' }}>{c.name}</div>
                      {c.detail && <div style={{ fontSize: 12, color: 'var(--color-text-3)', wordBreak: 'break-word' }}>{c.detail}</div>}
                    </div>
                    <Tag size="small" bordered>{c.level}</Tag>
                  </div>
                </Fragment>
              ))}
            </div>
          </div>
        )}
      </Section>
    </Page>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span style={{ fontSize: 14, color: 'var(--color-text-2)' }}>{label}</span>
      {children}
    </div>
  );
}

function Section({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children: ReactNode }) {
  return (
    <Card bordered bodyStyle={{ padding: 20 }}>
      <div style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
        <IconTile size={36}>{icon}</IconTile>
        <div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600, lineHeight: 1.5, color: 'var(--color-text-1)' }}>{title}</h2>
          <Typography.Text type="secondary">{text}</Typography.Text>
        </div>
      </div>
      {children}
    </Card>
  );
}
