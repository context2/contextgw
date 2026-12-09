// The guides' diagrams. A node is [id, column, row, title, ...lines]; an edge is [from, to, label, 'dashed'].
export const FLOWS = {
  intro: {
    column: 240,
    label: 'Agents reach Context Gateway directly or through an AI gateway. It syncs from sources, keeps a store and can call an LLM.',
    nodes: [['a', 0, 0, 'Agents and apps'], ['g', 1, 0, 'AI gateway', 'optional'], ['src', 1, 1, 'Sources', 'folders, GitHub,', 'Confluence, JSON APIs'],
      ['cx', 2, 0.5, 'Context Gateway'], ['s', 3, 0, 'Store', 'SQLite, Postgres, Qdrant'], ['llm', 3, 1, 'LLM upstream']],
    edges: [['a', 'g'], ['g', 'cx', 'MCP, REST, A2A'], ['src', 'cx', 'sync'], ['cx', 's'], ['cx', 'llm', 'optional', 'dashed']],
  },
  architecture: {
    label: 'Callers reach the bindings. Identity and the context core check each request, retrieval and guardrails answer it, and ingestion fills the store.',
    nodes: [['ag', 0, 0, 'Agents and apps'], ['gw', 0, 1, 'AI or API gateway', 'optional'], ['b', 1, 0.5, 'Bindings', 'REST, MCP, A2A,', 'chat passthrough'],
      ['id', 2, 0.5, 'Identity', 'JWT and JWKS'], ['core', 3, 0.5, 'Context core', 'validate, limit,', 'authorize, audit'], ['ret', 4, 0.5, 'Retrieval'], ['gr', 5, 0.5, 'Guardrail chain'],
      ['pol', 2, 1.8, 'Space grants', 'and optional OPA'], ['aud', 3, 1.8, 'Audit log'], ['st', 4, 1.8, 'Store'], ['ing', 4, 3, 'Ingestion pipeline'], ['src', 3, 3, 'Sources']],
    edges: [['ag', 'b'], ['gw', 'b'], ['b', 'id'], ['id', 'core'], ['core', 'ret'], ['ret', 'gr'], ['core', 'pol'], ['core', 'aud'], ['ret', 'st'], ['src', 'ing'], ['ing', 'st']],
  },
  ingestion: {
    label: 'A connector or a pushed document is parsed, chunked, enriched, optionally embedded and stored.',
    nodes: [['c', 0, 0, 'Connector'], ['push', 0, 1, 'Ingest API or NATS'], ['p', 1, 0.5, 'Parser', 'by content type'], ['ch', 2, 0.5, 'Chunker', 'per space'],
      ['e', 3, 0.5, 'Enrich', 'context, links,', 'summary'], ['em', 4, 0.5, 'Embedder', 'optional'], ['s', 5, 0.5, 'Store']],
    edges: [['c', 'p'], ['push', 'p'], ['p', 'ch'], ['ch', 'e'], ['e', 'em'], ['em', 's']],
  },
  versions: {
    column: 250,
    label: 'A sync builds a new version. It is activated only if every connector succeeded; a rollback pins the space until resumed.',
    nodes: [['a', 0, 0, 'Active v3'], ['b', 1, 0, 'Build v4', 'copy-on-write'], ['c', 2, 0, 'Activate v4'], ['d', 2, 1.2, 'Discard v4', 'keep serving v3'], ['e', 3, 0, 'Serve v3', 'space pinned']],
    edges: [['a', 'b', 'sync'], ['b', 'c', 'all succeeded'], ['b', 'd', 'one failed'], ['c', 'e', 'rollback'], ['e', 'a', 'resume', 'dashed']],
  },
  guardrails: {
    label: 'Identity, authorization and limits run before retrieval; the content chain runs after it. Chat replies are checked again.',
    nodes: [['i', 0, 0, 'Identity'], ['a', 1, 0, 'Authorization'], ['l', 2, 0, 'Request limits'], ['r', 3, 0, 'Retrieval'], ['c', 4, 0, 'Content chain'],
      ['m', 5, 0, 'Agent or LLM'], ['s', 3, 1.2, 'Sources'], ['o', 5, 1.2, 'Reply checks']],
    edges: [['i', 'a'], ['a', 'l'], ['l', 'r'], ['r', 'c'], ['c', 'm'], ['s', 'r', 'quarantine', 'dashed'], ['m', 'o', 'chat reply', 'dashed']],
  },
  access: {
    label: 'An access list allows a caller only if it names both the agent and the user, directly, by group or role, or as everyone.',
    nodes: [['r', 0, 0.5, 'Access list', 'space or document'], ['a', 1, 0, 'Names the agent?', 'agent:sub or *'], ['u', 1, 1, 'Names the user?', 'user:sub, group, role or *'],
      ['both', 2, 0.5, 'Both yes?'], ['ok', 3, 0, 'Allowed'], ['no', 3, 1, 'Denied']],
    edges: [['r', 'a'], ['r', 'u'], ['a', 'both', 'yes'], ['u', 'both', 'yes'], ['both', 'ok', 'yes'], ['both', 'no', 'no', 'dashed']],
  },
  retrieval: {
    label: 'A query is scoped to readable spaces, answered from cache or by keyword and vector search, fused, boosted, reranked, diversified, expanded and guardrailed.',
    nodes: [['q', 0, 0, 'Query'], ['sc', 1, 0, 'Readable spaces'], ['ca', 2, 0, 'Cached?'], ['kw', 3, 0, 'Keyword search', 'BM25'], ['ve', 3, 1, 'Vector search'],
      ['f', 4, 0.5, 'Rank fusion'], ['fr', 4, 1.9, 'Freshness boost'], ['rr', 3, 2.4, 'Reranker', 'if any'], ['m', 2, 2.4, 'Diversity', 'MMR'],
      ['d', 1, 2.4, 'De-duplicate', 'cap per document'], ['ex', 0, 2.4, 'Expand neighbours'], ['g', 0, 3.6, 'Guardrails', 'and token budget'], ['out', 2, 3.6, 'Results']],
    edges: [['q', 'sc'], ['sc', 'ca'], ['ca', 'kw', 'no'], ['ca', 've'], ['ca', 'out', 'yes', 'dashed'], ['kw', 'f'], ['ve', 'f'], ['f', 'fr'], ['fr', 'rr'], ['rr', 'm'], ['m', 'd'], ['d', 'ex'], ['ex', 'g'], ['g', 'out']],
  },
};

export const SEQUENCES = {
  search: {
    label: 'A search request passes the binding, the context core, policy, the store and the guardrails before cited results return.',
    actors: ['Agent', 'Binding', 'Context core', 'Policy', 'Store', 'Guardrails'],
    // [from, to, message]; from === to is a step inside one actor
    steps: [[0, 1, 'search request with bearer token'], [1, 1, 'verify signature, issuer, audience, expiry'], [1, 2, 'principal and request'], [2, 2, 'limits, quota, input'],
      [2, 3, 'which spaces?'], [3, 2, 'allowed spaces'], [2, 4, 'scoped query'], [4, 2, 'visible candidates'], [2, 2, 'rank, rerank, expand'],
      [2, 5, 'content and metadata'], [5, 2, 'redacted text and flags'], [2, 2, 'write audit record'], [2, 0, 'cited results']],
  },
};
