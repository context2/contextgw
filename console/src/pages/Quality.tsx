// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Divider, MenuItem, Stack, TextField, Typography,
} from '@wso2/oxygen-ui';
import { CircleCheck, CircleX, FlaskConical, Gauge, Play } from '@wso2/oxygen-ui-icons-react';
import { type ReactNode, useState } from 'react';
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
          <Alert severity="info" action={<Button size="small" onClick={() => go('modules')}>Modules</Button>}>
            Install the Retrieval Evaluation module to score retrieval.
          </Alert>
        )}
        {r && (!r.golden || !r.golden_exists) && (
          <Alert severity="info" action={<Button size="small" onClick={() => go('runtime')}>Runtime</Button>}>
            Set the golden question set on the Runtime page first.
          </Alert>
        )}
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ alignItems: { sm: 'flex-end' }, mt: 2 }}>
          <TextField select label="Results Checked" labelPlacement="top" value={k} onChange={(e) => setK(Number(e.target.value))} sx={{ minWidth: 160 }}>
            {[1, 3, 5, 10, 20].map((n) => <MenuItem key={n} value={n}>Top {n}</MenuItem>)}
          </TextField>
          <TextField select label="Mode" labelPlacement="top" value={mode} onChange={(e) => setMode(e.target.value)} sx={{ minWidth: 160 }}>
            <MenuItem value="auto">Best available</MenuItem>
            {(caps.data?.search.modes ?? []).map((m) => <MenuItem key={m} value={m}>{m}</MenuItem>)}
          </TextField>
          <Button variant="contained" onClick={evaluate} disabled={!!running || !r?.installed.quality || !r?.golden_exists}
            startIcon={running === 'eval' ? <CircularProgress size={14} color="inherit" /> : <Play size={14} />}>
            {running === 'eval' ? 'Evaluating' : 'Run Evaluation'}
          </Button>
        </Stack>
        {error.eval && <Alert severity="error" sx={{ mt: 2 }}>{error.eval}</Alert>}
        {report && (
          <Stack spacing={2} sx={{ mt: 3 }}>
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(4, 1fr)' } }}>
              <Stat label={`Recall@${report.k}`} value={Number(report[`recall@${report.k}`]).toFixed(2)} icon={<Gauge size={18} />} />
              <Stat label="MRR" value={report.mrr.toFixed(2)} icon={<Gauge size={18} />} />
              <Stat label="Hit@1" value={report['hit@1'].toFixed(2)} icon={<Gauge size={18} />} />
              <Stat label="Leaks" value={report.leaks.length} icon={report.leaks.length ? <CircleX size={18} /> : <CircleCheck size={18} />} />
            </Box>
            <Typography variant="caption" color="text.secondary">
              {report.cases} questions from {report.golden}, {report.mode} search.
            </Typography>
            {report.leaks.length > 0 && (
              <Alert severity="error">
                <b>Leaks: a principal saw a document it must not.</b>
                {report.leaks.map((l) => <div key={l.query + l.document_id}>“{l.query}” → {l.document_id}</div>)}
              </Alert>
            )}
            {report.misses.length > 0 && (
              <Alert severity="warning">
                <b>No expected document in the top {report.k}:</b>
                {report.misses.map((m) => <div key={m}>“{m}”</div>)}
              </Alert>
            )}
          </Stack>
        )}
      </Section>

      <Section icon={<FlaskConical size={20} />} title="Conformance"
        text="Calls this gateway over HTTP as you: discovery, schemas, problem details, authentication, MCP, and isolation with a token that may read nothing.">
        {r && !r.installed.conformance && (
          <Alert severity="info" action={<Button size="small" onClick={() => go('modules')}>Modules</Button>}>
            Install the Conformance Kit module to run these checks.
          </Alert>
        )}
        <Button variant="contained" sx={{ mt: 2 }} onClick={conform} disabled={!!running || !r?.installed.conformance}
          startIcon={running === 'kit' ? <CircularProgress size={14} color="inherit" /> : <Play size={14} />}>
          {running === 'kit' ? 'Checking' : 'Run Conformance'}
        </Button>
        {error.kit && <Alert severity="error" sx={{ mt: 2 }}>{error.kit}</Alert>}
        {kit && (
          <Stack spacing={1} sx={{ mt: 3 }}>
            <Alert severity={kit.passed ? 'success' : 'error'}>
              {kit.checks.filter((c) => c.passed).length} of {kit.checks.length} checks passed against {kit.url}.
              {!kit.isolation && ' Isolation checks were skipped: this gateway does not sign its own tokens.'}
            </Alert>
            <Stack divider={<Divider flexItem />}>
              {kit.checks.map((c) => (
                <Stack key={c.name} direction="row" spacing={1.5} sx={{ py: 1, alignItems: 'flex-start' }}>
                  {c.passed ? <CircleCheck size={18} color="green" /> : <CircleX size={18} color="crimson" />}
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography variant="body2">{c.name}</Typography>
                    {c.detail && <Typography variant="caption" color="text.secondary" sx={{ wordBreak: 'break-word' }}>{c.detail}</Typography>}
                  </Box>
                  <Chip size="small" variant="outlined" label={c.level} />
                </Stack>
              ))}
            </Stack>
          </Stack>
        )}
      </Section>
    </Page>
  );
}

function Section({ icon, title, text, children }: { icon: ReactNode; title: string; text: string; children: ReactNode }) {
  return (
    <Card variant="outlined">
      <CardContent>
        <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start' }}>
          <IconTile size={36}>{icon}</IconTile>
          <Box>
            <Typography variant="h6" component="h2">{title}</Typography>
            <Typography variant="body2" color="text.secondary">{text}</Typography>
          </Box>
        </Stack>
        {children}
      </CardContent>
    </Card>
  );
}
