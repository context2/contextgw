// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Alert, Badge, Button, Card, Group, NumberInput, SimpleGrid, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { api, useApi } from '../api';
import { ErrorBlock, Page, Section } from '../ui';

interface Usage {
  decisions: number; fallback_rate: number; error_rate: number; low_confidence: number;
  latency_ms: { p50: number; p95: number; p99: number };
  confidence: Record<string, number>;
  by_agent: Record<string, { decisions: number; tokens: number; fallbacks: number; cost_usd: number }>;
  by_type: Record<string, { decisions: number; latency_p95_ms: number }>;
  accuracy: Record<string, { reviewed: number; approved: number; accuracy: number }>;
}
interface Decision {
  decision_id: string; decision_type: string; agent: string; provider: string; at: string; fallback: boolean;
  latency_ms: number; result: { selected: unknown; confidence: number | null }; policy: { version: string; outcome: string };
}
interface Review { review_id: string; decision_type: string; subject: string; agent: string; status: string; at: string }
interface Policies {
  enabled: boolean; provider: string | null; policy_version: string; features: Record<string, boolean>;
  policies: Record<string, { threshold: number; fallback: string; minimum_score: number; enabled: boolean }>;
}

const percent = (n: number) => `${(n * 100).toFixed(1)}%`;
const Stat = ({ label, value }: { label: string; value: string | number }) => (
  <Card padding="md"><Stack gap={2} align="center"><Text fz={26} fw={600}>{value}</Text><Text size="xs" c="dimmed">{label}</Text></Stack></Card>
);

export default function IntelligencePage() {
  const policies = useApi<Policies>('/intelligence/policies');
  const enabled = policies.data?.enabled ?? false;
  const usage = useApi<Usage>(enabled ? '/intelligence/usage' : null);
  const decisions = useApi<{ decisions: Decision[] }>(enabled ? '/intelligence/decisions?limit=25' : null);
  const reviews = useApi<{ reviews: Review[] }>(enabled ? '/intelligence/review?status=pending' : null);
  const [error, setError] = useState<string | null>(null);

  const [edits, setEdits] = useState<Record<string, number>>({});

  const save = async (name: string) => {
    setError(null);
    try {
      await api('/intelligence/policies', 'PUT', { policies: { [name]: { threshold: edits[name] } } });
      setEdits((e) => Object.fromEntries(Object.entries(e).filter(([key]) => key !== name)));
      policies.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const resolve = async (id: string, action: 'approve' | 'reject', apply = false) => {
    setError(null);
    try {
      await api('/intelligence/review', 'POST', { review_id: id, action, apply });
      reviews.refresh();
      usage.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const u = usage.data;

  return (
    <Page title="Intelligence" description="Decisions that route, classify, score and check context: how many were made, how sure they were, and what waits for a person.">
      {policies.error && <ErrorBlock error={policies.error} />}
      {policies.data && !enabled && (
        <Alert color="gray" variant="light">Intelligence is off. Set <code>intelligence.enabled</code> in values.yaml to turn it on; retrieval works the same without it.</Alert>
      )}
      {enabled && (
        <>
          <Section title="Decisions" description={`Provider ${policies.data?.provider ?? 'none'}, policy ${policies.data?.policy_version}.`}>
            {usage.error && <ErrorBlock error={usage.error} />}
            {u && (
              <Stack gap="md">
                <SimpleGrid cols={{ base: 2, md: 4 }} spacing="md">
                  <Stat label="Decisions" value={u.decisions} />
                  <Stat label="Latency p95" value={`${u.latency_ms.p95} ms`} />
                  <Stat label="Fallback rate" value={percent(u.fallback_rate)} />
                  <Stat label="Error rate" value={percent(u.error_rate)} />
                </SimpleGrid>
                <Group gap="xs">
                  <Text size="sm" c="dimmed">Confidence</Text>
                  {Object.entries(u.confidence).map(([band, n]) => <Badge key={band} color="gray">{band}: {n}</Badge>)}
                  <Badge color={u.low_confidence ? 'yellow' : 'gray'}>{u.low_confidence} below threshold</Badge>
                </Group>
                <div className="table-wrap">
                  {Object.entries(u.by_agent).map(([agent, a]) => (
                    <Group key={agent} className="row-divided" px="md" py={10} justify="space-between">
                      <Text size="sm">{agent}</Text>
                      <Text size="xs" c="dimmed">{a.decisions} decisions · {a.tokens} tokens · ${a.cost_usd} · {a.fallbacks} fallbacks</Text>
                    </Group>
                  ))}
                </div>
                {Object.entries(u.accuracy).map(([type, a]) => (
                  <Text key={type} size="xs" c="dimmed">{type}: {percent(a.accuracy)} of {a.reviewed} reviewed suggestions agreed with a person.</Text>
                ))}
              </Stack>
            )}
          </Section>

          <Section title="Needs review" description="Low-confidence suggestions and recommendations. Approving records agreement; nothing is moved, published or deleted by it.">
            {error && <ErrorBlock error={error} />}
            {reviews.data?.reviews.length === 0 && <Text size="sm" c="dimmed">Nothing is waiting.</Text>}
            <div className="table-wrap">
              {reviews.data?.reviews.map((r) => (
                <Group key={r.review_id} className="row-divided" px="md" py={10} justify="space-between" wrap="nowrap">
                  <div style={{ minWidth: 0 }}>
                    <Text size="sm">{r.subject}</Text>
                    <Text size="xs" c="dimmed">{r.decision_type} · {r.agent}</Text>
                  </div>
                  <Group gap={8}>
                    <Button size="xs" variant="default" onClick={() => resolve(r.review_id, 'reject')}>Reject</Button>
                    {r.decision_type === 'lifecycle' && (
                      <Button size="xs" color="red" variant="light" onClick={() => resolve(r.review_id, 'approve', true)}>
                        Approve and remove
                      </Button>
                    )}
                    <Button size="xs" onClick={() => resolve(r.review_id, 'approve')}>Approve</Button>
                  </Group>
                </Group>
              ))}
            </div>
          </Section>

          <Section title="Recent decisions" description="Ids, scores and outcomes only; the content asked about is never kept.">
            {decisions.error && <ErrorBlock error={decisions.error} />}
            <div className="table-wrap">
              {decisions.data?.decisions.map((d) => (
                <Group key={d.decision_id} className="row-divided" px="md" py={10} justify="space-between" wrap="nowrap">
                  <div style={{ minWidth: 0 }}>
                    <Text size="sm">{d.decision_type} <Text span c="dimmed" size="xs">by {d.agent}</Text></Text>
                    <Text size="xs" c="dimmed">{d.at} · {d.provider}{d.fallback ? ' (fallback)' : ''} · {d.latency_ms} ms</Text>
                  </div>
                  <Group gap={8}>
                    <Badge color="gray">{d.result.confidence === null ? '–' : d.result.confidence.toFixed(2)}</Badge>
                    <Badge color={d.policy.outcome === 'accepted' ? 'green' : 'yellow'}>{d.policy.outcome}</Badge>
                  </Group>
                </Group>
              ))}
            </div>
          </Section>

          <Section title="Policies" description={`Version ${policies.data?.policy_version}. Each change is saved as a new version.`}>
            <div className="table-wrap">
              {Object.entries(policies.data?.policies ?? {}).map(([name, p]) => (
                <Group key={name} className="row-divided" px="md" py={10} justify="space-between">
                  <div>
                    <Text size="sm">{name}</Text>
                    <Text size="xs" c="dimmed">minimum {p.minimum_score} · otherwise {p.fallback}</Text>
                  </div>
                  <Group gap={8}>
                    <NumberInput aria-label={`${name} threshold`} w={90} size="xs" min={0} max={1} step={0.05} decimalScale={2}
                      value={edits[name] ?? p.threshold} onChange={(v) => setEdits((e) => ({ ...e, [name]: Number(v) }))} />
                    <Button size="xs" variant="default" disabled={edits[name] === undefined || edits[name] === p.threshold}
                      onClick={() => save(name)}>Save</Button>
                  </Group>
                </Group>
              ))}
            </div>
          </Section>
        </>
      )}
    </Page>
  );
}
