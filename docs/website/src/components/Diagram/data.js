// The guides' diagrams. A node is [id, column, row, title, ...lines]; an edge is [from, to, label, 'dashed'].
export const FLOWS = {
  cxi: {
    icons: { a: 'agent', g: 'links', api: 'mcp', core: 'search', pl: 'chip-kit' },
    label: 'An agent reaches a CXI provider through any gateway or none, over MCP, REST or A2A. Inside, bindings call a retrieval core that runs plugins.',
    group: { label: 'CXI provider', nodes: ['api', 'core', 'pl'] },
    column: 250,
    nodes: [['a', 0, 0.35, 'Agent'], ['g', 1, 0.35, 'Any gateway', 'WSO2, Kong, Envoy,', 'agentgateway, none'], ['api', 2, 0.35, 'Bindings'], ['core', 2, 1.55, 'Retrieval core'],
      ['pl', 2, 2.75, 'Plugins', 'connector, parser,', 'chunker, embedder,', 'store, guardrail']],
    edges: [['a', 'g'], ['g', 'api', 'CXI'], ['api', 'core'], ['core', 'pl']],
  },
  intro: {
    icons: { a: 'agent', g: 'links', src: 'files', cx: 'gateway', s: 'postgres', llm: 'chip-kit' },
    column: 260,
    label: 'Agents reach Context Gateway directly or through an AI gateway. It syncs from sources, keeps a store and can call an LLM.',
    nodes: [['a', 0, 0, 'Agents and apps'], ['g', 1, 0, 'AI gateway', 'optional'], ['src', 1, 1, 'Sources', 'folders, GitHub,', 'Confluence, JSON APIs'],
      ['cx', 2, 0.5, 'Context Gateway'], ['s', 3, 0, 'Store', 'PostgreSQL + pgvector'], ['llm', 3, 1, 'LLM upstream']],
    edges: [['a', 'g'], ['g', 'cx', 'MCP, REST, A2A'], ['src', 'cx', 'sync'], ['cx', 's'], ['cx', 'llm', 'optional', 'dashed']],
  },
  architecture: {
    icons: { ag: 'agent', gw: 'links', b: 'mcp', id: 'pii-redaction', core: 'gateway', ret: 'search', gr: 'safety-classifier', pol: 'opa', aud: 'log', st: 'postgres', ing: 'headings', src: 'files' },
    label: 'Callers reach the bindings. Identity and the context core check each request, retrieval and guardrails answer it, and ingestion fills the store.',
    nodes: [['ag', 0, 0, 'Agents and apps'], ['gw', 0, 1, 'AI or API gateway', 'optional'], ['b', 1, 0.5, 'Bindings', 'REST, MCP, A2A,', 'chat passthrough'],
      ['id', 2, 0.5, 'Identity', 'JWT and JWKS'], ['core', 3, 0.5, 'Context core', 'validate, limit,', 'authorize, audit'], ['ret', 3, 1.9, 'Retrieval'], ['gr', 3, 3.2, 'Guardrail chain'],
      ['pol', 1, 1.9, 'Space grants', 'and optional OPA'], ['aud', 2, 1.9, 'Audit log'], ['st', 2, 3.2, 'Store'], ['ing', 1, 3.2, 'Ingestion pipeline'], ['src', 0, 3.2, 'Sources']],
    edges: [['ag', 'b'], ['gw', 'b'], ['b', 'id'], ['id', 'core'], ['core', 'ret'], ['ret', 'gr'], ['core', 'pol'], ['core', 'aud'], ['ret', 'st'], ['src', 'ing'], ['ing', 'st']],
  },
  ingestion: {
    icons: { c: 'links', push: 'nats', p: 'markdown', ch: 'headings', e: 'chip-kit', em: 'links-graph', s: 'postgres' },
    label: 'A connector or a pushed document is parsed, chunked, enriched, optionally embedded and stored.',
    nodes: [['c', 0, 0, 'Connector'], ['push', 0, 1, 'Ingest API or NATS'], ['p', 1, 0.5, 'Parser', 'by content type'], ['ch', 2, 0.5, 'Chunker', 'per space'],
      ['e', 3, 0.5, 'Enrich', 'context, links,', 'summary'], ['em', 3, 1.8, 'Embedder', 'optional'], ['s', 2, 1.8, 'Store']],
    edges: [['c', 'p'], ['push', 'p'], ['p', 'ch'], ['ch', 'e'], ['e', 'em'], ['em', 's']],
  },
  versions: {
    icons: { a: 'postgres', b: 'headings', c: 'safety-classifier', d: 'denylist', e: 'verbatim-memory' },
    column: 270,
    label: 'A sync builds a new version. It is activated only if every connector succeeded; a rollback pins the space until resumed.',
    nodes: [['a', 0, 0, 'Active v3'], ['b', 1, 0, 'Build v4', 'copy-on-write'], ['c', 2, 0, 'Activate v4'], ['d', 2, 1.2, 'Discard v4', 'keep serving v3'], ['e', 3, 0, 'Serve v3', 'space pinned']],
    edges: [['a', 'b', 'sync'], ['b', 'c', 'all succeeded'], ['b', 'd', 'one failed'], ['c', 'e', 'rollback'], ['e', 'a', 'resume', 'dashed']],
  },
  guardrails: {
    icons: { i: 'pii-redaction', a: 'grants', l: 'shared-rate-limits', r: 'search', c: 'secrets-redaction', m: 'agent', s: 'files', o: 'prompt-injection-scan' },
    label: 'Identity, authorization and limits run before retrieval; the content chain runs after it. Chat replies are checked again.',
    nodes: [['i', 0, 0, 'Identity'], ['a', 1, 0, 'Authorization'], ['l', 2, 0, 'Request limits'], ['r', 2, 1.2, 'Retrieval'], ['c', 3, 1.2, 'Content chain'],
      ['m', 3, 2.4, 'Agent or LLM'], ['s', 0, 1.2, 'Sources'], ['o', 1, 2.4, 'Reply checks']],
    edges: [['i', 'a'], ['a', 'l'], ['l', 'r'], ['r', 'c'], ['c', 'm'], ['s', 'r', 'quarantine', 'dashed'], ['m', 'o', 'chat reply', 'dashed']],
  },
  access: {
    icons: { r: 'grants', a: 'agent', u: 'pii-redaction', both: 'links', ok: 'safety-classifier', no: 'denylist' },
    label: 'An access list allows a caller only if it names both the agent and the user, directly, by group or role, or as everyone.',
    nodes: [['r', 0, 0.5, 'Access list', 'space or document'], ['a', 1, 0, 'Names the agent?', 'agent:sub or *'], ['u', 1, 1, 'Names the user?', 'user, group, role or *'],
      ['both', 2, 0.5, 'Both yes?'], ['ok', 3, 0, 'Allowed'], ['no', 3, 1, 'Denied']],
    edges: [['r', 'a'], ['r', 'u'], ['a', 'both', 'yes'], ['u', 'both', 'yes'], ['both', 'ok', 'yes'], ['both', 'no', 'no', 'dashed']],
  },
  retrieval: {
    icons: { q: 'conversation', sc: 'grants', ca: 'verbatim-memory', kw: 'search', ve: 'links-graph', f: 'cross-encoder', fr: 'shared-rate-limits', rr: 'cross-encoder', m: 'chip-kit', d: 'denylist', ex: 'headings', g: 'safety-classifier', out: 'markdown', res: 'markdown' },
    label: 'A query is scoped to readable spaces, answered from cache or by keyword and vector search, fused, boosted, reranked, diversified, expanded and guardrailed.',
    nodes: [['q', 0, 0, 'Query'], ['sc', 1, 0, 'Readable spaces'], ['ca', 2, 0, 'Cached?'], ['kw', 1, 1.2, 'Keyword search', 'BM25'], ['ve', 2, 1.2, 'Vector search'],
      ['f', 0, 2.4, 'Rank fusion'], ['fr', 1, 2.4, 'Freshness boost'], ['rr', 2, 2.4, 'Reranker', 'if any'], ['m', 3, 2.4, 'Diversity', 'MMR'],
      ['d', 3, 3.6, 'De-duplicate', 'cap per document'], ['ex', 2, 3.6, 'Expand neighbours'], ['g', 1, 3.6, 'Guardrails', 'and token budget'], ['out', 3, 0, 'Cached results'], ['res', 0, 3.6, 'Results']],
    edges: [['q', 'sc'], ['sc', 'ca'], ['ca', 'out', 'yes'], ['ca', 'kw', 'no'], ['ca', 've'], ['kw', 'f'], ['ve', 'f'], ['f', 'fr'], ['fr', 'rr'], ['rr', 'm'], ['m', 'd'], ['d', 'ex'], ['ex', 'g'], ['g', 'res']],
  },
};

export const SEQUENCES = {
  search: {
    label: 'A search request passes the binding, the context core, policy, the store and the guardrails before cited results return.',
    actors: ['Agent', 'Binding', 'Context core', 'Policy', 'Store', 'Guardrails'],
    icons: ['agent', 'mcp', 'gateway', 'opa', 'postgres', 'safety-classifier'],
    // [from, to, message]; from === to is a step inside one actor
    steps: [[0, 1, 'search request with bearer token'], [1, 1, 'verify signature, issuer, audience, expiry'], [1, 2, 'principal and request'], [2, 2, 'limits, quota, input'],
      [2, 3, 'which spaces?'], [3, 2, 'allowed spaces'], [2, 4, 'scoped query'], [4, 2, 'visible candidates'], [2, 2, 'rank, rerank, expand'],
      [2, 5, 'content and metadata'], [5, 2, 'redacted text and flags'], [2, 2, 'write audit record'], [2, 0, 'cited results']],
  },
};
