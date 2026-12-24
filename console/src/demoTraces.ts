// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Demo traces of a hosted organization: product wording only, as the gateway sends them to a customer

interface Seed { ts: string; agent: string; user: string | null; error?: string }
interface Step { name: string; at: number; ms: number; parent: number; passages?: number; fail?: boolean }

const PICKS: [number, string][] = [
  [0, 'Search'], [10, 'Ask'], [25, 'Load skill'], [35, 'Search'], [60, 'Recall'], [85, 'Search'], [95, 'Open document'],
  [115, 'Ask'], [150, 'Search'], [175, 'Load skill'], [205, 'Query table'], [230, 'Search'], [260, 'Remember'],
  [290, 'Ask'], [305, 'Search'], [355, 'Load skill'], [385, 'Search'], [415, 'List spaces'],
];

const SHAPES: Record<string, Step[]> = {
  Search: [
    { name: 'Search', at: 0, ms: 182, parent: -1 }, { name: 'Check access', at: 2, ms: 6, parent: 0 },
    { name: 'Retrieve passages', at: 10, ms: 100, parent: 0, passages: 24 }, { name: 'Match keywords', at: 12, ms: 38, parent: 2 },
    { name: 'Match meaning', at: 14, ms: 52, parent: 2 }, { name: 'Order results', at: 114, ms: 48, parent: 0 },
    { name: 'Guardrail check', at: 164, ms: 14, parent: 0 },
  ],
  Ask: [
    { name: 'Ask', at: 0, ms: 642, parent: -1 }, { name: 'Check access', at: 2, ms: 5, parent: 0 },
    { name: 'Search', at: 9, ms: 171, parent: 0 }, { name: 'Retrieve passages', at: 16, ms: 110, parent: 2, passages: 18 },
    { name: 'Order results', at: 130, ms: 44, parent: 2 }, { name: 'Compose answer', at: 184, ms: 436, parent: 0 },
    { name: 'Guardrail check', at: 624, ms: 16, parent: 0 },
  ],
  'Load skill': [
    { name: 'Load skill', at: 0, ms: 41, parent: -1 }, { name: 'Check access', at: 1, ms: 4, parent: 0 },
    { name: 'Read skill', at: 7, ms: 28, parent: 0 }, { name: 'Guardrail check', at: 36, ms: 4, parent: 0 },
  ],
  Recall: [
    { name: 'Recall', at: 0, ms: 63, parent: -1 }, { name: 'Retrieve passages', at: 4, ms: 48, parent: 0, passages: 6 },
    { name: 'Guardrail check', at: 53, ms: 8, parent: 0 },
  ],
  Remember: [
    { name: 'Remember', at: 0, ms: 74, parent: -1 }, { name: 'Guardrail check', at: 3, ms: 9, parent: 0 },
    { name: 'Save passages', at: 14, ms: 55, parent: 0, passages: 1 },
  ],
  'Open document': [
    { name: 'Open document', at: 0, ms: 36, parent: -1 }, { name: 'Check access', at: 1, ms: 5, parent: 0 },
    { name: 'Retrieve passages', at: 8, ms: 24, parent: 0, passages: 9 },
  ],
  'Query table': [
    { name: 'Query table', at: 0, ms: 118, parent: -1 }, { name: 'Check access', at: 2, ms: 5, parent: 0 },
    { name: 'Run query', at: 9, ms: 96, parent: 0 }, { name: 'Guardrail check', at: 106, ms: 10, parent: 0 },
  ],
  'List spaces': [{ name: 'List spaces', at: 0, ms: 14, parent: -1 }, { name: 'Check access', at: 1, ms: 4, parent: 0 }],
};

// A failed call stops where it failed: the step fails and every step after it is dropped
const FAILS: Record<string, number> = { Search: 2, Ask: 5, 'Load skill': 2, Recall: 1, Remember: 2, 'Open document': 2, 'Query table': 2, 'List spaces': 1 };
const idOf = (i: number) => `${(i + 1).toString(16).padStart(8, '0')}a1b2c3d4e5f6a7b8c9d0e1f2`;

function shape(op: string, failed: boolean): Step[] {
  const steps = SHAPES[op] ?? SHAPES.Search;
  if (!failed) return steps;
  const at = FAILS[op] ?? 1;
  return steps.slice(0, at + 1).map((s, i) => (i === at ? { ...s, fail: true, ms: Math.max(4, Math.round(s.ms / 3)) } : s));
}

export function demoOrgTraces(audit: (Seed & { trace_id?: string })[]) {
  return PICKS.map(([i, op]) => {
    const seed = audit[i];
    const steps = shape(op, !!seed.error);
    const total = Math.max(...steps.map((s) => s.at + s.ms));
    const attributes: Record<string, unknown> = { agent: seed.agent, ...(seed.user ? { user: seed.user } : {}) };
    return { trace_id: idOf(i), name: op, start: seed.ts, duration_ms: total, spans: steps.length, error: !!seed.error, attributes };
  });
}

export function demoOrgSpans(audit: Seed[], traceId: string) {
  const pick = PICKS.find(([i]) => idOf(i) === traceId);
  const i = pick?.[0] ?? 0;
  const op = pick?.[1] ?? 'Search';
  const seed = audit[i];
  const steps = shape(op, !!seed.error);
  const ids = steps.map((_, n) => `${n.toString(16).padStart(2, '0')}c4e7a1d9b2f${n.toString(16)}`);
  return {
    trace_id: traceId,
    spans: steps.map((s, n) => ({
      span_id: ids[n], parent_id: s.parent < 0 ? null : ids[s.parent], name: s.name,
      start: new Date(new Date(seed.ts).getTime() + s.at).toISOString(), offset_ms: s.at, duration_ms: s.ms, error: !!s.fail || (n === 0 && !!seed.error),
      attributes: { ...(n === 0 ? { agent: seed.agent, ...(seed.user ? { user: seed.user } : {}) } : {}), ...(s.passages ? { Passages: s.passages } : {}) },
    })),
  };
}
