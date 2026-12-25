// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Demo data for the console with no gateway behind it (VITE_DEMO=1): every call answers from here, and changes last until reload.
import { demoInvitations, demoTenant } from './api';
import { skillRoutes } from './demoSkills';
import { demoOrgSpans, demoOrgTraces } from './demoTraces';

const now = Date.now();
const iso = (msAgo: number) => new Date(now - msAgo).toISOString();
const secs = (msAgo: number) => Math.floor((now - msAgo) / 1000);
const H = 3_600_000;
const D = 24 * H;

const SPACES = [
  { space_id: 'engineering', name: 'Engineering', description: 'Service guides, architecture and incident reviews', read: ['group:engineering', 'agent:dev-assistant'], write: ['group:engineering'] },
  { space_id: 'company', name: 'Company', description: 'Onboarding, policies and vendor notes for everyone', read: ['*'], write: [] },
  { space_id: 'finance', name: 'Finance', description: 'Budgets and forecasts', read: ['group:finance'], write: ['group:finance'] },
  { space_id: 'support', name: 'Support', description: 'Help centre articles and ticket playbooks', read: ['group:support', 'agent:support-bot'], write: ['group:support'] },
];
const DOCS: Record<string, { document_id: string; title: string; sections: string[] }[]> = {
  engineering: [
    { document_id: 'service-deployment', title: 'Deploying a service', sections: ['Before you deploy', 'Canary releases', 'Rolling back'] },
    { document_id: 'incident-review-2026-11', title: 'Incident review: November cache outage', sections: ['Timeline', 'Root cause', 'Follow-ups'] },
    { document_id: 'architecture', title: 'Architecture overview', sections: ['Gateway', 'Storage', 'Retrieval'] },
    { document_id: 'release-log', title: 'Release log', sections: ['rows 1-25'] },
  ],
  company: [
    { document_id: 'onboarding', title: 'Onboarding', sections: ['Your first week', 'Accounts', 'Who to ask'] },
    { document_id: 'travel-policy', title: 'Travel policy', sections: ['Booking', 'Expenses'] },
    { document_id: 'vendors', title: 'Vendor notes', sections: ['Approved vendors', 'Contracts'] },
  ],
  finance: [
    { document_id: 'budget-2027', title: 'Budget 2027', sections: ['Headcount', 'Infrastructure', 'Travel'] },
    { document_id: 'forecast-q1', title: 'Q1 forecast', sections: ['Revenue', 'Costs'] },
  ],
  support: [
    { document_id: 'refund-policy', title: 'Refund policy', sections: ['Eligibility', 'How to refund'] },
    { document_id: 'escalation', title: 'Escalation playbook', sections: ['Severity levels', 'On-call'] },
  ],
};
const AGENTS = [
  { agent: 'claude', groups: ['engineering'], scopes: ['cx:read', 'cx:write'] },
  { agent: 'dev-assistant', groups: ['engineering'], scopes: ['cx:search', 'cx:read'] },
  { agent: 'support-bot', groups: ['support'], scopes: ['cx:*'] },
  { agent: 'finance-analyst', groups: ['finance'], scopes: ['cx:read'] },
  { agent: 'ada@example.com', groups: ['engineering'], scopes: ['cx:search', 'cx:read'] },  // a person's own sessions
];
const OPS = ['search', 'search', 'search', 'fetch_document', 'augment', 'recall', 'remember', 'list_spaces', 'query_table', 'ingest'];

// About 400 audit records over the last day, mostly successful, a few refused or failed
const AUDIT = Array.from({ length: 420 }, (_, i) => {
  const a = AGENTS[(i * 7) % AGENTS.length];
  const space = a.agent === 'support-bot' ? 'support' : a.agent === 'finance-analyst' ? 'finance' : i % 3 ? 'engineering' : 'company';
  const doc = DOCS[space][i % DOCS[space].length].document_id;
  const refused = i % 23 === 0, failed = i % 61 === 0;
  return {
    ts: iso(i * 205_000 + (i % 9) * 11_000), request_id: `req-${(9_000_000 - i * 7919).toString(16)}`, agent: a.agent,
    user: i % 4 === 0 ? 'alice' : null, op: OPS[i % OPS.length], spaces: refused ? [] : [space], document_ids: refused ? [] : [doc],
    policy: { allow: refused ? [] : [`read:${space}`], deny: refused ? ['read:finance'] : [] },
    ...(refused ? { error: 'forbidden' } : failed ? { error: 'unavailable' } : {}),
    ...(i % 5 === 0 ? { trace_id: `${(i + 1).toString(16).padStart(8, '0')}a1b2c3d4e5f6a7b8c9d0e1f2`, span_id: `${(i + 7).toString(16).padStart(4, '0')}9a8b7c6d5e4f` } : {}),
    ...(i % 17 === 0 ? { flags: { possible_prompt_injection: 1 } } : {}),
  };
});

const MEMORIES = [
  { agent: 'claude', user: null, content: 'The team deploys with canary releases and rolls back from the deploy dashboard.' },
  { agent: 'claude', user: 'alice', content: 'Alice is on the payments team and prefers short answers.' },
  { agent: 'dev-assistant', user: 'alice', content: 'Alice owns the ledger worker service.' },
  { agent: 'support-bot', user: 'bob', content: 'Bob handles refunds for enterprise customers.' },
];

const TOKENS = [
  ...AGENTS.map((a, i) => ({
    id: `tok-${i + 1}a7f`, subject: a.agent, groups: a.groups, scopes: a.scopes, act: i === 1 ? 'alice' : null, issued_at: secs((i + 1) * D),
    expires_at: secs(-(i === 1 ? 2 * D : (i + 2) * D)), revoked_at: null, renews: null, status: 'active',
    last_used_at: secs(i === 3 ? 9 * D : (i + 1) * 3 * 60_000), last_used_from: `10.0.${i}.${20 + i * 7}`,
    rate: i === 1 ? 120 : null,
  })),
  { id: 'tok-5b21', subject: 'claude', groups: ['engineering'], scopes: ['cx:read', 'cx:write'], act: null, issued_at: secs(40 * D),
    expires_at: secs(-10 * D), revoked_at: null, renews: 'tok-1a7f', status: 'active', last_used_at: secs(40 * 60_000),
    last_used_from: '61.245.161.215', rate: null },
  { id: 'tok-3c90', subject: 'ci-runner', groups: ['engineering'], scopes: ['cx:search'], act: null, issued_at: secs(60 * D),
    expires_at: secs(-30 * D), revoked_at: secs(20 * D), renews: null, status: 'revoked', last_used_at: secs(21 * D),
    last_used_from: '172.16.4.9', rate: 30 },
  { id: 'tok-7d14', subject: 'demo-notebook', groups: [], scopes: ['cx:read'], act: null, issued_at: secs(2 * D),
    expires_at: secs(-5 * D), revoked_at: null, renews: null, status: 'active', last_used_at: null, last_used_from: null, rate: null },
];

const GUARDRAILS = ['secrets-redaction', 'pii-redaction', 'prompt-injection-scan', 'presidio-pii', 'network-pii', 'invisible-text',
  'markup-sanitizer', 'exfiltration-links', 'denylist', 'injection-classifier', 'safety-classifier', 'remote'];
const ABOUT: Record<string, string> = {
  'secrets-redaction': 'Removes API keys, tokens, passwords, private keys and credentials in URLs.',
  'pii-redaction': 'Removes email addresses, phone numbers, card numbers and social security numbers.',
  'prompt-injection-scan': 'Flags text that tries to instruct the model, so agents treat it as data.',
  'presidio-pii': 'Finds and removes personal data with Presidio models.',
  'network-pii': 'Removes IPv4 and IPv6 addresses.',
  'invisible-text': 'Removes zero-width, tag and bidi characters that hide instructions.',
  'markup-sanitizer': 'Removes HTML comments, scripts, styles and hidden elements.',
  'exfiltration-links': 'Neutralizes external images, script URLs and links that carry payloads.',
  denylist: 'Removes the terms and patterns you list.',
  'injection-classifier': 'Flags prompt injection with a small ONNX model on the CPU.',
  'safety-classifier': 'Flags harmful content with a safety model you host.',
  remote: 'Calls a guardrail service of your own, or an adapter to a managed one.',
};
// What the plugins the catalogue does not describe say about themselves
const PLUGIN_TEXT: Record<string, string> = {
  'connector/notion': 'Indexes the pages shared with the connected integration.',
  'parser/pdf': 'Reads the text of PDF files, page by page, with no models.',
  'parser/docx': 'Reads the text, headings and tables of Word files.',
  'embedder/onnx': 'The default embedder as a small int8 model on the CPU.',
  'reranker/onnx': 'The default reranker as a small int8 model on the CPU.',
};
const TEMPLATES = [
  { id: 'essentials', title: 'Essentials', best_for: 'Getting started, or a small internal team', description: 'Keeps credentials and everyday personal data out of every answer, and nothing more.', guardrails: ['secrets-redaction', 'pii-redaction'], missing: [] },
  { id: 'internal', title: 'Internal knowledge', best_for: 'Wikis, runbooks and documents your staff wrote', description: "The gateway's default: removes credentials and hidden text, and flags instructions planted in documents.", guardrails: ['secrets-redaction', 'invisible-text', 'markup-sanitizer', 'exfiltration-links', 'prompt-injection-scan'], missing: [] },
  { id: 'privacy', title: 'Privacy first', best_for: 'HR, support tickets, customer records', description: 'Everything in Internal knowledge, plus personal data and IP addresses removed before an agent sees them.', guardrails: ['secrets-redaction', 'pii-redaction', 'network-pii', 'invisible-text', 'markup-sanitizer', 'exfiltration-links', 'prompt-injection-scan'], missing: [] },
  { id: 'untrusted', title: 'Outside content', best_for: 'Web pages, email, tickets from the public', description: 'Strips hidden text, markup and payload links, and checks for prompt injection with patterns and a small model.', guardrails: ['secrets-redaction', 'pii-redaction', 'invisible-text', 'markup-sanitizer', 'exfiltration-links', 'prompt-injection-scan', 'injection-classifier'], missing: [] },
  { id: 'regulated', title: 'Regulated', best_for: 'Finance, health and legal data', description: 'The strictest chain: model-based personal data detection on top of every pattern, and both injection checks.', guardrails: ['secrets-redaction', 'presidio-pii', 'pii-redaction', 'network-pii', 'invisible-text', 'markup-sanitizer', 'exfiltration-links', 'prompt-injection-scan', 'injection-classifier'], missing: ['presidio'] },
];

const state = {
  chain: ['secrets-redaction', 'invisible-text', 'markup-sanitizer', 'exfiltration-links', 'prompt-injection-scan'],
  limits: {} as Record<string, number | null>, rates: {} as Record<string, number | null>, custom: [] as typeof TEMPLATES,
  thresholds: {} as Record<string, number>, features: {} as Record<string, boolean>, reviewed: [] as string[],
};

const docsOf = (sid: string) => (DOCS[sid] ?? []).map((d, i) => ({
  document_id: d.document_id, title: d.title, source: i % 2 ? 'files' : 'github', source_url: `https://github.com/acme/${sid}/blob/main/${d.document_id}.md`,
  last_updated: iso((i + 1) * 7 * H), read: SPACES.find((s) => s.space_id === sid)!.read, chunks: d.sections.length,
}));

function canRead(agent: string, sid: string) {
  const a = AGENTS.find((x) => x.agent === agent);
  const s = SPACES.find((x) => x.space_id === sid)!;
  return s.read.includes('*') || s.read.includes(`agent:${agent}`) || !!a?.groups.some((g) => s.read.includes(`group:${g}`));
}

function agentsView() {
  return {
    agents: AGENTS.map((a, i) => ({
      agent: a.agent, permissions: a.scopes, token_limit: state.limits[a.agent] ?? null, rate_limit: state.rates[a.agent] ?? null,
      usage: { requests_today: AUDIT.filter((r) => r.agent === a.agent).length, tokens_per_day: state.limits[a.agent] || null, tokens_remaining: state.limits[a.agent] ? Math.round((state.limits[a.agent] as number) * 0.6) : undefined, resets_at: secs(-6 * H), rate_per_minute: state.rates[a.agent] || null },
      owners: Object.entries(MEMORIES.filter((m) => m.agent === a.agent).reduce<Record<string, typeof MEMORIES>>((acc, m) => {
        (acc[m.user ?? ''] ??= []).push(m); return acc;
      }, {})).map(([user, ms]) => ({ user: user || null, memories: ms.map((m, j) => ({ memory_id: `mem-${i}${j}`, content: m.content, importance: 0.5 + j * 0.2, last_updated: iso((j + 1) * 3 * H) })) })),
    })).concat([{ agent: 'release-bot', source: null, permissions: ['cx:spaces'], token_limit: null, rate_limit: null, idle: true, owners: [],
      usage: { requests_today: 0, tokens_per_day: null, tokens_remaining: undefined, resets_at: 0, rate_per_minute: null } } as never]),
    memory_scope: 'agent', memory_ttl_days: 0, tokens_per_day: 0, rate_per_minute: 0,
  };
}

function spaceDetail(sid: string) {
  const s = SPACES.find((x) => x.space_id === sid) ?? SPACES[0];
  return {
    ...s, managed: 'config', overridden: false, editable_sources: [], chunker: 'headings', chunk_size: null, chunk_overlap: null,
    chunk_effective: { size: 1600, overlap: 160 }, guardrails: [], guardrails_off: [],
    inherited_sources: [{ index: 0, type: 'files', target: `examples/knowledge/${sid}`, kept: true }, { index: 1, type: 'github', target: `acme/${sid}`, kept: true }],
    sources: [{ type: 'files', target: `examples/knowledge/${sid}` }, { type: 'github', target: `acme/${sid}` }],
    last_sync: { synced_at: iso(12 * 60_000), version: 'v4' }, active: 'v4', pinned: false,
    versions: [4, 3, 2].map((n) => ({ version: `v${n}`, label: n === 3 ? 'before reorg' : null, documents: DOCS[sid]?.length ?? 0, created: iso((5 - n) * D) })),
    documents: docsOf(sid),
  };
}

function spans(traceId: string) {
  const parts = [['contextgw.search', 0, 182], ['identity.verify', 2, 6], ['policy.spaces', 9, 4], ['retrieval.hybrid', 15, 96], ['postgres.pgvector', 18, 41], ['postgres.bm25', 20, 33], ['rerank.onnx', 114, 48], ['guardrails.content', 164, 14]] as const;
  return { trace_id: traceId, spans: parts.map(([name, offset, ms], i) => ({
    span_id: `${i}f3a9c${i}d2`, parent_id: i === 0 ? null : i === 4 || i === 5 ? '3f3a9c3d2' : '0f3a9c0d2', name, start: iso(H - offset), offset_ms: offset, duration_ms: ms, error: false,
    attributes: { 'contextgw.agent': 'claude', ...(i === 3 ? { 'retrieval.mode': 'hybrid', 'retrieval.hits': 24 } : {}) },
  })) };
}

// One passage for each section of each document, so a question finds the sections that answer it
const PASSAGES: Record<string, string[]> = {
  'service-deployment': ['Check that the build is green and that the change has a reviewer. Post the release in the deploys channel with its ticket.',
    'Every release goes to 5 percent of traffic first. Watch the error rate for 15 minutes before it reaches everyone.',
    'To roll back, open the deploy page, pick the previous release and choose Roll back. The old version serves traffic within two minutes.'],
  'incident-review-2026-11': ['The cache cluster ran out of memory at 09:12 and requests fell back to the database until 09:58.',
    'A new feature cached whole documents instead of passages, which filled the memory within an hour.',
    'Add a memory alert at 80 percent, cap the size of cached items, and rehearse a roll back every quarter.'],
  architecture: ['Every agent request passes the gateway, which checks the token, applies the guardrails and logs the call.',
    'Documents and their passages live in one database, with a copy of each passage for keyword search.',
    'A search combines keyword and meaning matches, then ranks the best passages first.'],
  'release-log': ['Release 4.2 added canary releases. Release 4.3 made a roll back one click.'],
  onboarding: ['In your first week you meet your buddy, set up your laptop and join the team channels.',
    'IT creates your email, chat and code accounts before your first day.', 'Ask your buddy first, then your manager. For accounts, write to the IT desk.'],
  'travel-policy': ['Book flights and hotels in the travel tool at least two weeks ahead. Fly economy on trips under six hours.',
    'Travel expenses are refunded with your next salary: meals up to 60 euros a day and local transport. Submit the receipts within 30 days.'],
  vendors: ['Use approved vendors for cloud hosting, laptops and travel. The list is reviewed every quarter.', 'Contracts over 10,000 euros need a second signature from finance.'],
  'budget-2027': ['The 2027 plan adds twelve engineers and four support staff.', 'Cloud spend is planned at 1.4 million euros, 8 percent above 2026.',
    'The travel budget for 2027 is 220,000 euros, split by team, and expenses above it need approval.'],
  'forecast-q1': ['Q1 revenue is forecast at 3.1 million euros.', 'Q1 costs are forecast at 2.6 million euros.'],
  'refund-policy': ['A customer can ask for a refund within 30 days of purchase when the product does not work as described.',
    'Open the order in the help desk, choose Refund and add the reason. The money reaches the customer in five working days.'],
  escalation: ['Severity 1 means customers cannot work at all. Page the on-call engineer at once.', 'The on-call rota changes every Monday at 10:00 and is pinned in the support channel.'],
};
const CHUNKS = SPACES.flatMap((s) => DOCS[s.space_id].flatMap((d) => d.sections.map((h, n) => ({ s, d, h, n, text: PASSAGES[d.document_id]?.[n] ?? `What to know about ${h.toLowerCase()}.` }))));
const STOP = new Set(['what', 'when', 'where', 'which', 'with', 'does', 'have', 'from', 'that', 'this', 'there', 'about', 'should', 'would', 'could']);
// The passages that share the most words with the question; with none, the first sections of the first two spaces
const RESULTS = (q: string) => {
  const asked = [...new Set(q.toLowerCase().split(/\W+/).filter((w) => w.length > 3 && !STOP.has(w)).map((w) => w.slice(0, 6)))];
  const hits = CHUNKS.map((c) => ({ c, n: asked.filter((w) => `${c.d.title} ${c.h} ${c.text}`.toLowerCase().includes(w)).length })).filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  if (hits.length) return hits.map(({ c, n }) => ({
    chunk_id: `${c.s.space_id}:${c.d.document_id}:${c.n}`, document_id: c.d.document_id, space_id: c.s.space_id, score: Number((0.5 + 0.45 * n / asked.length).toFixed(2)),
    content: c.text, metadata: { title: c.d.title, source_url: `cx://${c.s.space_id}/${c.d.document_id}` }, flags: [], highlights: [],
  }));
  return SPACES.slice(0, 2).flatMap((s) => DOCS[s.space_id].slice(0, 2).map((d, i) => ({
    chunk_id: `${s.space_id}:${d.document_id}:${i}`, document_id: d.document_id, space_id: s.space_id, score: Number((0.92 - i * 0.17).toFixed(2)),
    content: `${d.sections[0]}: ${q ? `On "${q}", ` : ''}this section explains the steps, owners and the checks to run before and after.`,
    metadata: { title: d.title, source_url: `cx://${s.space_id}/${d.document_id}` }, flags: [], highlights: [],
  })));
};

const PLAYGROUND = { playground_system: 'You answer from the context only, and say when it is not enough', playground_temperature: null, playground_max_tokens: null, playground_knowledge: true, playground_memory: true, playground_top_k: 5 };
const persona = (b: Record<string, unknown>) => {
  const agent = AGENTS.find((a) => a.agent === b.agent);
  return { agent: (b.agent as string) || 'admin', user: (b.user as string) || null, groups: agent ? agent.groups.map((g) => `group:${g}`) : [],
    scopes: agent?.scopes ?? [], admin: !agent, self: !agent };
};
// What an agent may read: its groups' spaces and open ones; the operator reads all, a customer's person not finance
const readableFor = (agent: string | null) => {
  const groups = AGENTS.find((a) => a.agent === agent)?.groups;
  if (!groups) return demoTenant() ? SPACES.filter((s) => s.space_id !== 'finance') : SPACES;
  return SPACES.filter((s) => s.read.includes('*') || s.read.some((g) => g === `agent:${agent}` || groups.some((x) => g === `group:${x}`)));
};
const playgroundResults = (q: string, agent: string | null, top: number) => {
  const readable = readableFor(agent);
  return RESULTS(q).filter((r) => readable.some((s) => s.space_id === r.space_id)).slice(0, top);
};

// What the playground explains under a search: where it went and why, each check, and what access rules held back
const playgroundInsights = (q: string, agent: string | null, found: { space_id: string }[]) => {
  const readable = readableFor(agent);
  const asked = q.toLowerCase().split(/\W+/).filter((w) => w.length > 3);
  const routed = [...new Set(found.map((r) => r.space_id))].slice(0, 2);
  const routing = (routed.length ? readable.filter((s) => routed.includes(s.space_id)).sort((a, b) => routed.indexOf(a.space_id) - routed.indexOf(b.space_id)) : readable.slice(0, 1)).map((s, i) => {
    const shared = asked.filter((w) => `${s.name} ${s.description}`.toLowerCase().includes(w)).slice(0, 3);
    return { space: s.space_id, name: s.name, fit: i === 0 ? 'High' : 'Medium', searched: found.some((r) => r.space_id === s.space_id),
      reason: shared.length ? `Its description mentions ${shared.join(', ')}.` : i === 0 ? 'It holds the closest passages for this question.' : 'It is the nearest match among the spaces you can read.' };
  });
  return {
    available: true, title: 'Insights', routing,
    decisions: [
      { policy: 'Where to search', confidence: 'High', summary: routing[0] ? `Best fit is ${routing[0].name}.` : 'No space clearly fits this question.' },
      ...(found.length ? [
        { policy: 'Passage relevance', confidence: 'Medium', summary: `${Math.max(1, found.length - 1)} of ${found.length} passages answer the question directly. ${found.length > 1 ? '1 looks unrelated.' : ''}`.trim() },
        { policy: 'Enough evidence', confidence: 'High', summary: 'The passages hold enough to answer.' },
      ] : []),
      { policy: 'Request safety', confidence: 'High', summary: 'Nothing unusual here.' },
    ],
    held_back: RESULTS(q).filter((r) => !readable.some((s) => s.space_id === r.space_id)).length,
  };
};

const POLICY_BASE: Record<string, { threshold: number; fallback: string; minimum_score: number; enabled: boolean }> = {
  context_routing: { threshold: 0.85, fallback: 'manual_selection', minimum_score: 0.25, enabled: true },
  document_classification: { threshold: 0.9, fallback: 'human_review', minimum_score: 0.25, enabled: true },
  retrieval_relevance: { threshold: 0.6, fallback: 'return_unfiltered_candidates', minimum_score: 0.75, enabled: true },
  evidence_validation: { threshold: 0.9, fallback: 'abstain', minimum_score: 0.25, enabled: true },
  agent_routing: { threshold: 0.7, fallback: 'manual_selection', minimum_score: 0.25, enabled: true },
  security_assessment: { threshold: 0.7, fallback: 'require_approval', minimum_score: 0.25, enabled: true },
  lifecycle: { threshold: 0.75, fallback: 'human_review', minimum_score: 0.25, enabled: true },
};
const REVIEWS = [
  { review_id: 'rev-1', decision_type: 'lifecycle', subject: 'Release log 2024 is superseded by Release log 2026', agent: 'dev-assistant', status: 'pending', at: iso(40 * 60_000) },
  { review_id: 'rev-2', decision_type: 'document_classification', subject: 'Budget 2027 looks confidential, not internal', agent: 'claude', status: 'pending', at: iso(3 * H) },
  { review_id: 'rev-3', decision_type: 'security_assessment', subject: 'support-bot asked about four spaces in ten minutes', agent: 'support-bot', status: 'pending', at: iso(5 * H) },
  { review_id: 'rev-4', decision_type: 'lifecycle', subject: 'Travel policy 2023 has not been retrieved in 14 months', agent: 'claude', status: 'pending', at: iso(26 * H) },
];
const DECISION_KINDS: [string, string, string, number, number, string][] = [
  ['context_routing', 'dev-assistant', 'engineering', 0.93, 142, 'accepted'], ['agent_routing', 'claude', 'dev-assistant', 0.81, 188, 'accepted'],
  ['retrieval_relevance', 'support-bot', 'refund-policy', 0.77, 96, 'accepted'], ['document_classification', 'claude', 'budget-2027', 0.54, 210, 'review'],
  ['evidence_validation', 'dev-assistant', 'service-deployment', 0.95, 174, 'accepted'], ['security_assessment', 'support-bot', 'broad request', 0.66, 121, 'review'],
  ['context_routing', 'claude', 'company', 0.88, 133, 'accepted'], ['lifecycle', 'dev-assistant', 'release-log', 0.72, 305, 'review'],
  ['retrieval_relevance', 'claude', 'architecture', 0.49, 101, 'fallback'], ['context_routing', 'support-bot', 'support', 0.91, 127, 'accepted'],
];
const DECISIONS = Array.from({ length: 160 }, (_, i) => {
  const [type, agent, selected, confidence, latency, outcome] = DECISION_KINDS[(i * 7) % DECISION_KINDS.length];
  const wave = 0.5 + 0.5 * Math.sin(i / 5);  // more decisions in some hours than others
  const shift = i % 4 === 0 && outcome === 'accepted' ? 'review' : outcome;
  return {
    decision_id: `dec-${1200 - i}`, decision_type: type, agent, provider: 'typesafe', at: iso((i + 1) * 9 * 60_000 + Math.round(wave * 4 * 60_000)),
    fallback: shift === 'fallback', latency_ms: Math.round(latency * (0.8 + wave * 0.5)), result: { selected, confidence: Math.max(0.2, Math.min(0.99, confidence - (shift === 'review' ? 0.2 : 0) + (wave - 0.5) * 0.1)) },
    policy: { version: 'v3', outcome: shift },
  };
});
// ?intelligence=empty shows no decisions yet, ?intelligence=off shows it switched off; the choice lasts the session
const param = new URLSearchParams(window.location.search).get('intelligence');
if (param) window.sessionStorage.setItem('demo-intelligence', param);
const variant = () => window.sessionStorage.getItem('demo-intelligence') ?? 'data';
const EMPTY_USAGE = {
  decisions: 0, fallback_rate: 0, error_rate: 0, low_confidence: 0, latency_ms: { p50: 0, p95: 0, p99: 0 },
  confidence: { '0.00-0.20': 0, '0.20-0.40': 0, '0.40-0.60': 0, '0.60-0.80': 0, '0.80-1.00': 0 }, by_agent: {}, by_type: {}, accuracy: {},
};
const intelligenceUsage = () => (variant() === 'empty' ? EMPTY_USAGE : usageData());
const usageData = () => ({
  decisions: 1284, fallback_rate: 0.062, error_rate: 0.008, low_confidence: 83, latency_ms: { p50: 118, p95: 342, p99: 611 },
  confidence: { '0.00-0.20': 24, '0.20-0.40': 31, '0.40-0.60': 128, '0.60-0.80': 399, '0.80-1.00': 702 },
  by_agent: {
    claude: { decisions: 611, tokens: 482_300, fallbacks: 31, cost_usd: 20.26 },
    'dev-assistant': { decisions: 455, tokens: 351_900, fallbacks: 22, cost_usd: 14.78 },
    'support-bot': { decisions: 218, tokens: 160_400, fallbacks: 27, cost_usd: 6.74 },
  },
  by_type: {
    context_routing: { decisions: 402, latency_p95_ms: 190 }, retrieval_relevance: { decisions: 311, latency_p95_ms: 240 },
    agent_routing: { decisions: 187, latency_p95_ms: 260 }, document_classification: { decisions: 142, latency_p95_ms: 410 },
    evidence_validation: { decisions: 118, latency_p95_ms: 330 }, security_assessment: { decisions: 74, latency_p95_ms: 280 },
    lifecycle: { decisions: 50, latency_p95_ms: 520 },
  },
  accuracy: {
    document_classification: { reviewed: 38, approved: 33, accuracy: 0.868 }, lifecycle: { reviewed: 21, approved: 16, accuracy: 0.762 },
    security_assessment: { reviewed: 12, approved: 11, accuracy: 0.917 },
  },
});

// ?spaces=empty shows an organization with no spaces yet; the choice lasts the session
const spacesParam = new URLSearchParams(window.location.search).get('spaces');
if (spacesParam) window.sessionStorage.setItem('demo-spaces', spacesParam);
const demoSpaces = () => window.sessionStorage.getItem('demo-spaces') ?? 'data';

type Handler = (body: Record<string, unknown>, match: RegExpMatchArray) => unknown;
// An organization's own guardrails, as a customer's admin edits them
const ORG_CATALOG = [
  { id: 'secrets-redaction', title: 'Secret masking', description: 'Hides keys, tokens and passwords in answers.', locked: true, params: [] },
  { id: 'pii-redaction', title: 'Personal data masking', description: 'Hides emails, phone numbers and card numbers.', locked: false, params: [{ key: 'kinds', label: 'Data to hide', kind: 'choices', default: ['iban', 'email', 'phone', 'card', 'ssn'], description: 'Pick what counts as personal data.', low: null, high: null, choices: ['iban', 'email', 'phone', 'card', 'ssn'] }] },
  { id: 'network-pii', title: 'IP address masking', description: 'Hides IP addresses found in answers.', locked: false, params: [] },
  { id: 'invisible-text', title: 'Hidden text removal', description: 'Removes invisible characters that can hide instructions.', locked: false, params: [] },
  { id: 'markup-sanitizer', title: 'Hidden markup removal', description: 'Removes scripts, comments and hidden page parts.', locked: false, params: [] },
  { id: 'exfiltration-links', title: 'Link safety', description: 'Removes images and links that could leak data.', locked: false, params: [{ key: 'allow_hosts', label: 'Trusted sites', kind: 'list', default: [], description: 'Links to these sites always stay.', low: null, high: 50, choices: [] }] },
  { id: 'prompt-injection-scan', title: 'Prompt injection check', description: 'Flags text that tries to give agents orders.', locked: false, params: [] },
  { id: 'denylist', title: 'Blocked terms', description: 'Hides the words and phrases you list.', locked: false, params: [{ key: 'terms', label: 'Terms', kind: 'list', default: [], description: 'Each term is hidden wherever it appears.', low: null, high: 200, choices: [] }] },
  { id: 'length-limit', title: 'Length limit', description: 'Cuts each result to a maximum length.', locked: false, params: [{ key: 'max_characters', label: 'Most characters', kind: 'number', default: 4000, description: 'Longer results are cut here.', low: 100, high: 100000, choices: [] }] },
];
const ORG_DEFAULT_CHAIN = () => ORG_CATALOG.map((c) => ({ id: c.id, on: state.chain.includes(c.id), params: Object.fromEntries(c.params.map((p) => [p.key, p.default])) }));
const orgGuardrails = {  // a mix of the plan's values and the organization's own, with two agents of their own
  limits: { requests_per_minute: 20, agent_requests_per_minute: 10, tokens_per_response: 4000 } as Record<string, unknown>,
  agents: { claude: { requests_per_minute: 25 }, 'support-bot': { tokens_per_day: 20000 } } as Record<string, unknown>,
  chain: [
    { id: 'secrets-redaction', on: true, params: {} },
    { id: 'pii-redaction', on: true, params: { kinds: ['email', 'phone', 'card'] } },
    { id: 'invisible-text', on: true, params: {} },
    { id: 'denylist', on: true, params: { terms: ['Project Falcon', 'internal only'] } },
    { id: 'prompt-injection-scan', on: true, params: {} },
    { id: 'length-limit', on: true, params: { max_characters: 6000 } },
    { id: 'exfiltration-links', on: false, params: { allow_hosts: ['docs.example.com'] } },
    { id: 'network-pii', on: false, params: {} },
    { id: 'markup-sanitizer', on: false, params: {} },
  ] as unknown[] | null,
};
const orgView = () => ({
  enabled: true, org_id: 'ada-labs', can_edit: true, plan: 'Standard',
  limits: { requests_per_minute: null, agent_requests_per_minute: null, agent_tokens_per_day: null, tokens_per_response: null, searches_per_day: null, ...orgGuardrails.limits },
  ceilings: { requests_per_minute: 30, agent_requests_per_minute: 30, agent_tokens_per_day: 50000, tokens_per_response: 50000, searches_per_day: 200 },
  agents: orgGuardrails.agents, agent_choices: ['claude', 'dev-assistant', 'support-bot'], chain: orgGuardrails.chain ?? ORG_DEFAULT_CHAIN(),
  custom: { limits: Object.keys(orgGuardrails.limits).length > 0, chain: orgGuardrails.chain !== null },
  catalog: ORG_CATALOG, platform_checks: false, updated_at: null,
});

// Invitations Ada sent, one of them expired; they change until reload
const SENT_AT = Math.floor(now / 1000);
const SENT = [
  { email: 'linus@example.com', org: 'ada-research', role: 'developer', invited_by: 'ada@example.com', created_at: SENT_AT - 2 * 86400, expires_at: SENT_AT + 12 * 86400 },
  { email: 'hedy@example.com', org: 'ada-labs', role: 'member', invited_by: 'ada@example.com', created_at: SENT_AT - 5 * 3600, expires_at: SENT_AT + 14 * 86400 - 5 * 3600 },
  { email: 'margaret@example.com', org: 'ada-labs', role: 'developer', invited_by: 'ada@example.com', created_at: SENT_AT - 3 * 86400, expires_at: SENT_AT + 11 * 86400 },
  { email: 'barbara@example.com', org: 'ada-labs', role: 'admin', invited_by: 'ada@example.com', created_at: SENT_AT - 20 * 86400, expires_at: SENT_AT - 6 * 86400 },
];

const ROUTES: [string, RegExp, Handler][] = [
  ...skillRoutes,
  ['GET', /^\/admin\/console\/guardrails\/org$/, () => orgView()],
  ['PUT', /^\/admin\/console\/guardrails\/org\/limits$/, (b) => {
    const { agents, ...limits } = b as { agents?: Record<string, unknown> } & Record<string, unknown>;
    orgGuardrails.limits = Object.fromEntries(Object.entries(limits).filter(([, v]) => v != null));
    orgGuardrails.agents = agents ?? {};
    return orgView();
  }],
  ['PUT', /^\/admin\/console\/guardrails\/org\/chain$/, (b) => { orgGuardrails.chain = (b as { chain: unknown[] }).chain; return orgView(); }],
  ['POST', /^\/admin\/console\/guardrails\/org\/reset$/, (b) => {
    const part = (b as { part?: string }).part ?? 'all';
    if (part !== 'chain') { orgGuardrails.limits = {}; orgGuardrails.agents = {}; }
    if (part !== 'limits') orgGuardrails.chain = null;
    return orgView();
  }],
  ['GET', /^\/health$/, () => ({ status: 'ok', version: '0.2.7', components: { store: 'ok', vectors: 'ok', embedder: 'onnx', reranker: 'onnx', policy: 'grants' } })],
  ['GET', /^\/spaces$/, () => ({ spaces: SPACES.map((s) => ({ space_id: s.space_id, name: s.name })) })],
  ['GET', /^\/capabilities$/, () => ({ search: { modes: ['hybrid', 'vector', 'keyword'] } })],
  ['GET', /^\/admin\/status$/, () => ({ spaces: demoSpaces() === 'empty' ? [] : SPACES.map((s) => ({ space_id: s.space_id, name: s.name, description: s.description, document_count: DOCS[s.space_id].length, last_updated: iso(2 * H), last_sync: { synced_at: iso(12 * 60_000) } })), memories: MEMORIES.map((m) => ({ owner: [m.agent, m.user], count: 1 })) })],
  ['GET', /^\/intelligence\/policies$/, () => ({
    enabled: variant() !== 'off', provider: 'typesafe', policy_version: `v${3 + Object.keys(state.thresholds).length}`,
    features: { ...Object.fromEntries(['context_discovery', 'document_classification', 'retrieval_scoring', 'evidence_validation', 'agent_routing', 'security_assessment', 'lifecycle', 'federation', 'knowledge_gaps', 'contradictions', 'query_expansion', 'content_budget', 'freshness', 'source_trust', 'tool_gate', 'guard_opinion', 'judge', 'consistency', 'tuning'].map((k) => [k, true])),
      rerank: false, query_intent: false, memory_curation: false, personalization: false, ...state.features },
    policies: Object.fromEntries(Object.entries(POLICY_BASE).map(([k, v]) => [k, { ...v, threshold: state.thresholds[k] ?? v.threshold }])),
  })],
  ['PUT', /^\/intelligence\/policies$/, (b) => {
    for (const [name, p] of Object.entries((b.policies ?? {}) as Record<string, { threshold?: number }>)) if (p.threshold !== undefined) state.thresholds[name] = p.threshold;
    return { ok: true };
  }],
  ['PUT', /^\/intelligence\/features$/, (b) => { Object.assign(state.features, b.features); return { features: state.features }; }],
  ['GET', /^\/intelligence\/usage$/, intelligenceUsage],
  ['GET', /^\/intelligence\/decisions/, () => ({ decisions: variant() === 'empty' ? [] : DECISIONS })],
  ['GET', /^\/intelligence\/review/, () => ({ reviews: variant() === 'empty' ? [] : REVIEWS.filter((r) => !state.reviewed.includes(r.review_id)) })],
  ['POST', /^\/intelligence\/review$/, (b) => { state.reviewed.push(String(b.review_id)); return { ok: true }; }],
  ['GET', /^\/admin\/audit/, () => ({ records: AUDIT })],
  ['GET', /^\/admin\/console\/agents$/, agentsView],
  ['GET', /^\/admin\/console\/agents\/([^/]+)\/history$/, (_, m) => ({ agent: decodeURIComponent(m[1]), days: Array.from({ length: 7 }, (_, i) => {
    const n = [34, 51, 47, 12, 9, 66, AUDIT.filter((r) => r.agent === decodeURIComponent(m[1])).length][i];
    return { day: new Date(now - (6 - i) * D).toISOString().slice(0, 10), requests: n, refused: Math.floor(n / 14) };
  }) })],
  ['POST', /^\/admin\/console\/agents\/access$/, (b) => {
    const a = AGENTS.find((x) => x.agent === b.agent) ?? { agent: String(b.agent), groups: [], scopes: [] };
    const groups = (b.groups as string[] | undefined) ?? a.groups;
    const reads = SPACES.filter((s) => s.read.includes('*') || s.read.includes(`agent:${a.agent}`) || groups.some((g) => s.read.includes(`group:${g}`)));
    return { agent: a.agent, groups, scopes: a.scopes, admin: false, permissions: a.scopes, tokens: 1, editable: true,
      spaces: reads.map((s) => ({ space_id: s.space_id, name: s.name, granted: s.read.includes(`agent:${a.agent}`), write: s.write.some((g) => groups.some((x) => g === `group:${x}`)),
        via: s.read.includes(`agent:${a.agent}`) ? 'agent' : s.read.includes('*') ? 'everyone' : 'group' })),
      other_spaces: SPACES.filter((s) => !reads.includes(s)).map((s) => ({ space_id: s.space_id, name: s.name })) };
  }],
  ['PUT', /^\/admin\/console\/agents\/limit$/, (b) => {
    state.limits[String(b.agent)] = (b.tokens_per_day as number | null) ?? null;
    state.rates[String(b.agent)] = (b.rate_per_minute as number | null) ?? null;
    return { agent: b.agent, usage: {} };
  }],
  ['PUT', /^\/admin\/console\/agents\/grant$/, (b) => ({ agent: b.agent, token: 'cx_demo_token', id: 'tok-new', expires_in: 86400, revoked: ['tok-1a7f'], updated: 0 })],
  ['PUT', /^\/admin\/console\/agents\/space$/, (b) => b],
  ['GET', /^\/admin\/console\/tokens$/, () => ({ managed: true, tokens: TOKENS })],
  ['POST', /^\/admin\/console\/tokens$/, (b) => ({ token: 'cx_demo_8f3kQ2mZ7vXr1LpWd9TcN4aYbE6sHuJ0', id: 'tok-demo', subject: b.subject, groups: b.groups, act: b.act ?? null, expires_in: Number(b.ttl_hours) * 3600 })],
  ['POST', /^\/admin\/console\/tokens\/([^/]+)\/(revoke|renew)$/, (_, m) => ({ id: m[1], status: 'revoked', token: 'cxdemo.renewed', subject: 'claude', expires_in: 86400 })],
  ['GET', /^\/admin\/console\/connect$/, () => ({ mint: true, issuer: 'contextgw', audience: 'cx' })],
  ['GET', /^\/admin\/console\/guardrails$/, () => ({
    active: state.chain, templates: [...TEMPLATES, ...state.custom],
    available: GUARDRAILS.map((name) => ({ name, description: ABOUT[name], extra: name === 'presidio-pii' ? 'presidio' : name === 'injection-classifier' ? 'onnx' : null, installed: name !== 'presidio-pii', requires: name === 'safety-classifier' ? ['url', 'model'] : name === 'remote' ? ['url'] : [] })),
    layers: [
      { id: 'authorization', title: 'Authorization', description: 'What the caller may read and change. Decided per space, then per document.', guardrails: [{ name: 'space-policy', title: 'Space policy', description: 'Allows or denies each space by its read and write grants.', on: true, always: true, setting: 'policy', settings: { policy: 'grants' } }, { name: 'document-acl', title: 'Document access lists', description: "Each document's own read list narrows its space.", on: true, always: true, setting: '', settings: {} }] },
      { id: 'request', title: 'Request limits', description: 'How much each agent may ask for.', guardrails: [{ name: 'rate-limit', title: 'Rate limit', description: 'Requests per minute per agent.', on: false, always: false, setting: 'rate_per_minute', settings: { rate_per_minute: '0' } }, { name: 'token-quota', title: 'Daily token quota', description: 'Tokens returned per agent per day.', on: false, always: false, setting: 'tokens_per_day', settings: {} }] },
    ],
    settings: { issuer: 'contextgw', audience: 'cx', jwks: '.contextgw/jwks.json', policy: 'grants', opa_url: null, rate_per_minute: 0, tokens_per_day: 0, rate_store: null, webhook_secret: null, webhook_secret_set: false },
  })],
  ['PUT', /^\/admin\/console\/guardrails$/, (b) => { state.chain = b.guardrails as string[]; return { active: state.chain }; }],
  ['POST', /^\/admin\/console\/guardrails\/templates$/, (b) => { const id = `custom-${String(b.title).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`; state.custom.push({ id, title: String(b.title), best_for: String(b.best_for ?? ''), description: 'Saved from the gateway chain.', guardrails: b.guardrails as string[], missing: [], custom: true } as never); return { id, saved: true }; }],
  ['DELETE', /^\/admin\/console\/guardrails\/templates\/(.+)$/, (_, m) => { state.custom = state.custom.filter((t) => t.id !== decodeURIComponent(m[1])); return { deleted: true }; }],
  ['GET', /^\/admin\/console\/spaces-removed$/, () => ({ spaces: [] })],
  ['GET', /^\/admin\/console\/spaces\/([^/]+)\/files/, (_, m) => ({ connected: true, folder: '', folders: [{ name: 'guides', path: 'guides', files: 3 }], files: (DOCS[m[1]] ?? []).map((d, i) => ({ name: `${d.document_id}.md`, path: `${d.document_id}.md`, size: 2400 + i * 812, document_id: d.document_id, indexed: true, supported: true, modified: iso((i + 1) * D) })) })],
  ['GET', /^\/admin\/console\/spaces\/([^/]+)\/documents\/(.+)$/, (_, m) => {
    const d = (DOCS[m[1]] ?? []).find((x) => x.document_id === decodeURIComponent(m[2])) ?? DOCS.engineering[0];
    const s = SPACES.find((x) => x.space_id === m[1]) ?? SPACES[0];
    return { space_id: s.space_id, space_name: s.name, document_id: d.document_id, title: d.title, source: 'github', source_url: `https://github.com/acme/${s.space_id}`, last_updated: iso(5 * H), path: null, read: s.read, flags: [], removable: false,
      content: d.sections.map((h) => `## ${h}\n\nWhat to know about ${h.toLowerCase()}, with the owners and the checks to run.`).join('\n\n'),
      chunks: d.sections.map((h, i) => ({ chunk_id: `${d.document_id}:${i}`, heading_path: [d.title, h], characters: 640 + i * 90, text: `What to know about ${h.toLowerCase()}.` })) };
  }],
  ['GET', /^\/admin\/console\/connector-types$/, () => ({ types: [
    { type: 'linear', category: 'Tickets and tasks', label: 'Linear', description: 'Issues of a Linear team.', fields: [{ key: 'token', label: 'API key', kind: 'secret', placeholder: 'env:NAME', optional: false }, { key: 'team', label: 'Team ID', kind: 'text', placeholder: '', optional: true }] },
    { type: 'asana', category: 'Tickets and tasks', label: 'Asana', description: 'Tasks of projects.', fields: [{ key: 'token', label: 'Access token', kind: 'secret', placeholder: 'env:NAME', optional: false }, { key: 'projects', label: 'Project IDs, comma separated', kind: 'list', placeholder: '1201, 1202', optional: true }] },
    { type: 'dropbox', category: 'Files and storage', label: 'Dropbox', description: 'Files in a folder.', fields: [{ key: 'token', label: 'Access token', kind: 'secret', placeholder: 'env:NAME', optional: false }] },
    { type: 'discord', category: 'Chat, forums and mail', label: 'Discord', description: 'Channel messages, one document per day.', fields: [{ key: 'token', label: 'Bot token', kind: 'secret', placeholder: 'env:NAME', optional: false }, { key: 'channels', label: 'Channel IDs, comma separated', kind: 'list', placeholder: '1100', optional: false }] },
    { type: 'salesforce', category: 'Meetings and sales', label: 'Salesforce', description: 'Cases and Knowledge articles.', fields: [{ key: 'instance_url', label: 'Instance URL', kind: 'text', placeholder: 'https://acme.my.salesforce.com', optional: false }] },
    { type: 'freshdesk', category: 'Tickets and tasks', label: 'Freshdesk', description: 'Knowledge base articles and tickets.', fields: [{ key: 'domain', label: 'Domain', kind: 'text', placeholder: 'acme', optional: false }, { key: 'tickets', label: 'Include tickets', kind: 'flag', placeholder: '', optional: true }] },
  ] })],
  ['GET', /^\/admin\/console\/spaces\/([^/]+)\/people$/, (_, m) => ({ space_id: m[1],
    people: [{ id: 'u_b2', email: 'bob@example.com', name: 'Bob Silva', role: 'editor', status: 'active' }, { id: 'u_c3', email: 'carol@example.com', name: 'Carol Nair', role: 'reader', status: 'active' }],
    others: ['group:engineering'],
    known: [{ id: 'u_a1', email: 'alice@example.com', name: 'Alice Perera' }, { id: 'u_b2', email: 'bob@example.com', name: 'Bob Silva' }, { id: 'u_c3', email: 'carol@example.com', name: 'Carol Nair' }, { id: 'u_d4', email: 'dan@example.com', name: 'Dan Fonseka' }] })],
  ['PUT', /^\/admin\/console\/spaces\/([^/]+)\/people$/, (b) => ({ space_id: b.space_id, person: b.person, role: b.role })],
  ['GET', /^\/admin\/console\/spaces\/([^/]+)$/, (_, m) => spaceDetail(decodeURIComponent(m[1]))],
  ['GET', /^\/admin\/console\/usage$/, () => ({ plan: 'Standard', memory: true, intelligence: false, connectors: ['files', 'github'], owner: true, owner_name: 'Ada Lovelace', stats: [
    { key: 'spaces', label: 'Spaces', used: 4, limit: 5, at_limit: 'New spaces are blocked until you upgrade.', daily: false },
    { key: 'documents', label: 'Documents', used: 164, limit: 200, at_limit: 'New documents are refused until you upgrade.', daily: false },
    { key: 'tokens', label: 'Access tokens', used: 1, limit: 3, at_limit: 'New tokens are blocked until you upgrade.', daily: false },
    { key: 'searches_per_day', label: 'Searches today', used: 172, limit: 200, at_limit: 'Searches are refused until tomorrow or upgrade.', daily: true },
    { key: 'requests_per_minute', label: 'Requests per minute', used: 20, limit: 30, at_limit: 'Calls slow down for the rest of the minute.', daily: false },
    { key: 'context_tokens_per_day', label: 'Tokens today', used: 41200, limit: 50000, at_limit: 'Answers stop until tomorrow or an upgrade.', daily: true }] })],
  ['GET', /^\/admin\/console\/groups$/, () => ({ limit: 50, groups: GROUPS })],
  ['GET', /^\/admin\/console\/groups\/choices$/, () => ({ tenant: !!demoTenant(), groups: GROUPS.map((g) => g.name), people: ['alice@example.com', 'bob@example.com'],
    users: [{ subject: 'ada@example.com', email: 'ada@example.com', name: 'Ada Lovelace' }, { subject: 'grace@example.com', email: 'grace@example.com', name: 'Grace Hopper' }, { subject: 'alan@example.com', email: 'alan@example.com', name: 'Alan Turing' }, { subject: 'linus@example.com', email: 'linus@example.com', name: 'Linus Perera' }, { subject: 'margaret@example.com', email: 'margaret@example.com', name: 'Margaret Hamilton' }, { subject: 'alice@example.com', email: 'alice@example.com', name: 'Alice Perera' }, { subject: 'bob@example.com', email: 'bob@example.com', name: 'Bob Silva' }],
    agents: ['claude', 'dev-assistant', 'support-bot'] })],
  ['GET', /^\/admin\/console\/groups\/([^/]+)$/, (_, m) => GROUPS.find((g) => g.name === decodeURIComponent(m[1])) ?? GROUPS[0]],
  ['GET', /^\/admin\/console\/grants$/, () => ({ grants: ['group:engineering', 'group:finance', 'group:support', 'agent:claude', 'agent:dev-assistant', 'user:alice'].map((grant) => ({ grant, from: 'space' })) })],
  ['POST', /^\/admin\/console\/explain$/, (b) => ({ document_id: b.document_id, results: SPACES.filter((s) => DOCS[s.space_id].some((d) => d.document_id === b.document_id)).map((s) => {
    const ok = canRead(String(b.subject), s.space_id) || ((b.groups as string[]) ?? []).some((g) => s.read.includes(`group:${g}`));
    return { space_id: s.space_id, allowed: ok, reason: ok ? 'allowed' : 'no read grant on the space', space_read: s.read, document_read: s.read };
  }) })],
  ['GET', /^\/admin\/console\/traces\?/, () => (demoTenant() ? { traces: demoOrgTraces(AUDIT) } : { traces: AUDIT.filter((r) => r.trace_id).slice(0, 60).map((r, i) => ({ trace_id: r.trace_id, name: `contextgw.${r.op}`, start: r.ts, duration_ms: 90 + (i * 37) % 260, spans: 6 + (i % 4), error: !!r.error, attributes: { agent: r.agent, org: ['root', 'ada-labs', 'ada-research', 'acme-ops'][i % 4] } })) })],
  ['GET', /^\/admin\/console\/traces\/(.+)$/, (_, m) => (demoTenant() ? demoOrgSpans(AUDIT, decodeURIComponent(m[1])) : spans(decodeURIComponent(m[1])))],
  ['GET', /^\/admin\/console\/modules$/, () => ({ install_enabled: true, marketplace: 'built in', modules: ([
    ['store', 'postgres', null, true], ['connector', 'files', null, true], ['connector', 'upload', null, true],
    ['connector', 'github', null, true], ['connector', 'notion', 'notion', true], ['parser', 'pdf', 'documents', true],
    ['parser', 'docx', 'documents', true], ['parser', 'markdown', null, true], ['chunker', 'headings', null, true],
    ['contextualizer', 'llm', null, false], ['summarizer', 'llm', null, false], ['extractor', 'llm', null, false],
    ['guardrail', 'pii-redaction', null, true], ['guardrail', 'secrets-redaction', null, true], ['guardrail', 'presidio-pii', 'presidio', false],
    ['embedder', 'onnx', 'onnx', true], ['reranker', 'onnx', 'onnx', true], ['tokenizer', 'tiktoken', 'tiktoken', true],
    ['embedder', 'sentence-transformers', 'vector', false],
  ] as const).map(([kind, name, extra, active]) => ({ module: extra ?? 'core', kind, name, description: PLUGIN_TEXT[`${kind}/${name}`] ?? '', extra, installed: !extra || !['notion', 'presidio', 'vector'].includes(extra), active })),
    extras: [
      ['onnx', 'Small Models', 'The default embedder and reranker as int8 ONNX on the CPU.', true, '0.1.5'],
      ['documents', 'PDF and Word Text', 'Reads the text of PDF and Word files, with no models.', true, '0.1.4'],
      ['tiktoken', 'Exact Token Counts', "Count tokens with OpenAI's tokenizer.", true, '0.1.4'],
      ['presidio', 'Presidio PII', 'Finds names, addresses and other personal data, then redacts it.', false, null],
      ['github', 'GitHub', 'Index a repository branch, with its paths and links.', true, '0.1.3'],
      ['notion', 'Notion', 'Pages shared with your integration.', false, null],
      ['vector', 'Vector Search', 'Sentence-transformers embeddings and a cross-encoder reranker.', false, null],
      ['multilingual', 'Multilingual Search', 'Snowball stemming, so keyword search works beyond English.', false, null],
    ].map(([name, title, description, installed, version]) => ({ name, title, description, installed, version, latest: version ?? '0.1.3', versions: ['0.1.5', '0.1.4', '0.1.3'], packages: [], enables: [], active: !!installed || name === 'notion', code: ['github', 'notion'].includes(name as string), uses: installed ? ['space engineering'] : [], blocked: name === 'documents' ? 'needs Context Gateway >=0.0.1,<0.3, not 0.3.1; update it' : null })) })],
  ['GET', /^\/admin\/console\/invites$/, () => ({ invites: demoTenant() ? [...SENT].sort((a, b) => b.created_at - a.created_at) : [] })],
  ['POST', /^\/admin\/console\/invites$/, (b) => {
    const email = String(b.email).toLowerCase();
    const org = String(b.org_id);
    if (SENT.some((i) => i.email === email && i.org === org && i.expires_at * 1000 > Date.now())) throw new Error('This person has an invite to this organization already.');
    const at = Math.floor(Date.now() / 1000);
    const entry = { email, org, role: String(b.role ?? 'member'), invited_by: 'ada@example.com', created_at: at, expires_at: at + 14 * 86400 };
    SENT.splice(0, SENT.length, ...SENT.filter((i) => !(i.email === email && i.org === org)), entry);
    return entry;
  }],
  ['DELETE', /^\/admin\/console\/invites\/([^?]+)\?org=(.+)$/, (_, m) => {
    const email = decodeURIComponent(m[1]);
    const org = decodeURIComponent(m[2]);
    SENT.splice(0, SENT.length, ...SENT.filter((i) => !(i.email === email && i.org === org)));
    return { email, org_id: org, revoked: true };
  }],
  ['GET', /^\/admin\/console\/orgs\/([^/]+)\/members$/, () => ({ members: [
    { uid: 'u_a1', email: 'ada@example.com', name: 'Ada Lovelace', role: 'admin', relation: 'owner', joined_at: '2026-10-02T09:00:00+00:00' },
    { uid: 'u_l2', email: 'linus@example.com', name: 'Linus Perera', role: 'developer', relation: 'member', joined_at: '2026-12-20T10:00:00+00:00' },
    { uid: 'u_g3', email: 'grace@example.com', name: 'Grace Hopper', role: 'admin', relation: 'member', joined_at: '2026-12-12T09:30:00+00:00' },
    { uid: 'u_k4', email: 'katherine@example.com', name: 'Katherine Johnson', role: 'member', relation: 'member', joined_at: '2026-12-05T14:10:00+00:00' },
    { uid: 'u_a5', email: 'alan@example.com', name: 'Alan Turing', role: 'developer', relation: 'member', joined_at: '2026-11-28T08:00:00+00:00' }] })],
  ['GET', /^\/admin\/console\/orgs\/([^/]+)$/, (_, m) => {
    const id = decodeURIComponent(m[1]);
    const view = demoTenant() ? TENANT_ORGS() : null;
    const org = view ? view.tree.find((o) => o.org_id === id) ?? view.tree[0]
      : { org_id: id, name: id === 'acme' ? 'Acme' : id, description: '', parent: null, status: 'active', managed: false, declared: false, spaces: 2, children: [], plan: { id: 'pro', name: 'Ultimate' } };
    return { ...org, document_count: 140, gauges: { spaces: org.spaces, documents: 164, tokens: 2 }, today: { searches: 172, requests: 80 },
      limits: { spaces: 5, documents: 200, tokens: 10, searches_per_day: 200 }, billing: { status: 'active', renews_at: new Date(now + 20 * D).toISOString() }, main: !view && org.parent === null,
      tenant: view ? null : org.org_id, children: [] };
  }],
  ['GET', /^\/console\/invitations$/, () => ({ invitations: demoTenant() ? demoInvitations() : [] })],
  ['GET', /^\/admin\/console\/orgs$/, () => demoTenant() ? TENANT_ORGS() : ({ current: 'root', default: 'root', managed: false, control_plane: null, platform: true, orgs: [
    { org_id: 'root', name: 'Root', description: '', parent: null, status: 'active', managed: false, declared: true, spaces: 3, children: [], plan: { id: 'pro', name: 'Ultimate' } },
    { org_id: 'acme', name: 'Acme', description: 'Customer', parent: null, status: 'active', managed: false, declared: false, spaces: 2, children: [], plan: { id: 'pro', name: 'Ultimate' } },
    { org_id: 'globex', name: 'Globex', description: 'Customer', parent: null, status: 'suspended', managed: false, declared: false, spaces: 1, children: [], plan: { id: 'basic', name: 'Standard' } }] })],
  ['POST', /^\/admin\/console\/modules\/(install|update|uninstall)$/, () => ({ restart_required: false, shared: { numpy: 'quality' } })],
  ['GET', /^\/admin\/console\/models$/, () => ({ llm_upstream: null, llm_api_key: null, llm_api_key_set: false, llm_model: 'gpt-4o-mini', ...PLAYGROUND, embedder: 'bge-small', embedder_model: null, reranker: 'minilm', reranker_model: null, tokenizer: 'tiktoken', contextualizer: 'lead', extractor: 'links', summarizer: 'off', rewriter: 'conversation', memory: 'verbatim', parsing: 'built-in', docling_url: null, docling_ocr: false, running_embedder: 'bge-small', restart_needed: false,
    installed: { vector: false, onnx: true, tiktoken: true, documents: true, docling: false },
    catalogue: { embedders: [{ key: 'bge-small', title: 'BGE Small', detail: 'English, 384 dimensions, int8 ONNX', mb: 34 }, { key: 'e5-multilingual', title: 'E5 Multilingual', detail: '100 languages', mb: 118 }], rerankers: [{ key: 'minilm', title: 'MiniLM', detail: 'Cross-encoder, int8 ONNX', mb: 23 }] } })],
  ['GET', /^\/admin\/console\/runtime$/, () => ({ max_top_k: 50, default_top_k: 10, cache_ttl: 60, sync_interval: 300, analyzer: 'english', freshness_half_life_days: 365, freshness_weight: 0.1, memory_scope: 'agent', memory_ttl_days: 0, versions_keep: 5, golden: 'examples/eval/golden.yaml', golden_exists: true, installed: { multilingual: false, quality: true, conformance: true } })],
  ['POST', /^\/admin\/console\/evaluate$/, () => ({ cases: 24, k: 5, mode: 'hybrid', mrr: 0.91, 'hit@1': 0.88, 'recall@5': 0.96, golden: 'examples/eval/golden.yaml', leaks: [], misses: ['how do I request a laptop?'] })],
  ['POST', /^\/admin\/console\/conformance$/, () => ({ url: 'http://localhost:8080', passed: true, isolation: true, checks: ['discovery', 'search', 'fetch_document', 'isolation', 'errors'].map((name) => ({ name, level: 'MUST', passed: true, detail: 'as the specification says' })) })],
  ['GET', /^\/graph/, () => ({ spaces: SPACES.map((s) => ({ space_id: s.space_id, name: s.name, documents: DOCS[s.space_id].map((d) => ({ document_id: d.document_id, title: d.title, sections: d.sections.map((h, i) => ({ chunk_id: `${d.document_id}:${i}`, tokens: 120 + i * 40, heading_path: [d.title, h] })) })) })),
    entities: [{ entity: 'Canary', documents: ['service-deployment', 'architecture'] }, { entity: 'Ledger worker', documents: ['incident-review-2026-11', 'architecture'] }, { entity: 'Refunds', documents: ['refund-policy', 'escalation'] }],
    links: [{ from: 'service-deployment', to: 'architecture' }, { from: 'incident-review-2026-11', to: 'service-deployment' }, { from: 'onboarding', to: 'travel-policy' }, { from: 'escalation', to: 'refund-policy' }] })],
  ['POST', /^\/search$/, (b) => ({ results: RESULTS(String(b.query ?? '')) })],
  ['GET', /^\/admin\/console\/users$/, () => ({ sso: true, mode: 'approval', people: [
    { id: 'u_a1', email: 'alice@example.com', name: 'Alice Perera', sub: 'alice', role: 'admin', status: 'active', roles: ['admin', 'engineering'], created_at: secs(40 * D), last_login_at: secs(5 * 60_000), sessions: 2, you: true },
    { id: 'u_b2', email: 'bob@example.com', name: 'Bob Silva', sub: 'bob', role: 'developer', status: 'active', roles: ['engineering'], created_at: secs(20 * D), last_login_at: secs(3 * H), sessions: 1, you: false },
    { id: 'u_c3', email: 'carol@example.com', name: 'Carol Nair', sub: 'carol', role: 'member', status: 'pending', roles: ['sales'], created_at: secs(30 * 60_000), last_login_at: secs(30 * 60_000), sessions: 0, you: false },
    { id: 'u_d4', email: 'dan@example.com', name: 'Dan Fonseka', sub: 'dan', role: 'admin', status: 'active', roles: ['support'], created_at: secs(60 * D), last_login_at: secs(2 * D), sessions: 0, you: false },
    { id: 'u_e5', email: 'erin@example.com', name: null, sub: 'erin', role: 'member', status: 'disabled', roles: [], created_at: secs(90 * D), last_login_at: secs(30 * D), sessions: 0, you: false },
  ] })],
  ['POST', /^\/admin\/console\/users\/action$/, (b) => ({ id: b.id, status: 'active', sessions_ended: 0 })],
  ['GET', /^\/admin\/console\/playground$/, () => ({
    agents: AGENTS.map((a) => ({ agent: a.agent, groups: a.groups })), defaults: PLAYGROUND,
    llm: { configured: true, model: 'gpt-4o-mini', models: ['gpt-4o', 'gpt-4o-mini', 'gpt-4.1', 'o4-mini', 'claude-sonnet-5-5'], error: null },
  })],
  ['POST', /^\/admin\/console\/playground\/search$/, (b) => {
    const t0 = performance.now();
    const results = playgroundResults(String(b.query ?? ''), b.agent as string | null, Number(b.top_k ?? 10));
    return { results, as: persona(b), ms: Math.round(performance.now() - t0) + 38, insights: playgroundInsights(String(b.query ?? ''), b.agent as string | null, results) };
  }],
  ['POST', /^\/admin\/console\/playground\/ask$/, (b) => {
    const turns = (b.messages as { role: string; content: string }[]);
    const question = turns.filter((t) => t.role === 'user').at(-1)?.content ?? '';
    const sources = PLAYGROUND.playground_knowledge ? playgroundResults(question, b.agent as string | null, PLAYGROUND.playground_top_k) : [];
    const context = sources.map((r, i) => `[${i + 1}] ${r.metadata.title}: ${r.content}`).join('\n');
    const prompt = [
      ...(PLAYGROUND.playground_system ? [{ role: 'system', content: PLAYGROUND.playground_system }] : []),
      ...(context ? [{ role: 'system', content: `Context from the knowledge you may read:\n\n${context}` }] : []),
      ...turns,
    ];
    const who = persona(b);
    return {
      answer: sources.length
        ? `Based on ${sources[0].metadata.title}: ${sources[0].content.split(': ').slice(1).join(': ')} [1]\n\nIf you need more detail, the ${sources.length > 1 ? sources[1].metadata.title : 'same guide'} covers the follow-up steps. [${sources.length > 1 ? 2 : 1}]`
        : `I have no context for that as ${who.self ? 'you' : who.agent}, so I can only answer in general terms.`,
      model: (b.model as string | null) || 'gpt-4o-mini', flags: [], sources, prompt, usage: { prompt_tokens: 420 + sources.length * 160, completion_tokens: 96, total_tokens: 516 + sources.length * 160 },
      as: who, ms: 1240, retrieval_ms: 46,
    };
  }],
  ['GET', /^\/admin\/console\/oauth\/apps$/, () => ({ apps: [
    { id: 'app-claude', name: 'Claude Desktop', redirect_uris: ['http://127.0.0.1:33418/callback'], created_at: secs(21 * D), last_used_at: secs(3 * H), tokens: 2 },
    { id: 'app-cursor', name: 'Cursor', redirect_uris: ['http://127.0.0.1:54545/oauth/callback', 'http://localhost:54545/oauth/callback'], created_at: secs(9 * D), last_used_at: secs(2 * D), tokens: 1 },
    { id: 'app-dash', name: 'Ada Labs dashboard', redirect_uris: ['https://dash.adalabs.example/auth/callback'], created_at: secs(52 * D), last_used_at: null, tokens: 0 },
  ] })],
  ['DELETE', /^\/admin\/console\/oauth\/apps\/[^/]+$/, () => ({})],
];

// Groups an organization made, one inside another
const GROUPS = [
  { name: 'engineering', description: 'Builds and runs the platform', users: ['alice@example.com'], agents: ['dev-assistant'], groups: ['oncall'], members: 3, reach: 3, spaces: ['engineering'], parents: [] },
  { name: 'oncall', description: '', users: ['bob@example.com'], agents: [], groups: [], members: 1, reach: 1, spaces: [], parents: ['engineering'] },
];

// A person's own view: the two organizations they created, of the three they may
const TENANT_ORGS = () => {
  const mine = demoTenant() === 'new' ? [] : [
    { org_id: 'ada-labs', name: 'Ada Labs', description: '', parent: null, status: 'active', managed: false, declared: false, spaces: 4, children: [], plan: { id: 'standard', name: 'Standard' }, depth: 0 },
    { org_id: 'ada-research', name: 'Research', description: 'The lab', parent: null, status: 'active', managed: false, declared: false, spaces: 2, children: [], plan: { id: 'free', name: 'Basic' }, depth: 0 }];
  return { current: mine[0]?.org_id ?? null, default: 'root', managed: true, control_plane: 'Control plane', platform: false, editable: true,
    orgs: mine, tree: mine, limit: { orgs: 3, used: mine.length } };
};

export async function demoApi<T>(path: string, method: string, body?: unknown): Promise<T> {
  await new Promise((r) => setTimeout(r, 180 + Math.random() * 220));  // a network's pace, so loading states show
  for (const [verb, pattern, handle] of ROUTES) {
    const match = path.match(pattern);
    if (verb === method && match) return handle((body ?? {}) as Record<string, unknown>, match) as T;
  }
  if (method === 'GET') throw new Error('Not in the demo');
  return { ok: true } as T;  // any other change: accepted, and forgotten on reload
}

