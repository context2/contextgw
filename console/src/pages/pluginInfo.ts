// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0

export interface PluginInfo {
  summary: string;
  about: string;
  bestFor: string;
  setup?: string;
}

export const PLUGIN_INFO: Record<string, PluginInfo> = {
  'store/sqlite': {
    summary: 'A single local database file with full-text and vector search. The default store, with nothing to run.',
    about: 'Keeps every space, version, chunk and embedding in one SQLite file. Keyword search uses SQLite full-text '
      + 'indexes, and vector search works when an embedder is set. Access rules are applied inside each query.',
    bestFor: 'Local development, demos and single-instance deployments.',
    setup: 'storage:\n  backend: sqlite\n  db: .cx/cx.db',
  },
  'store/postgres': {
    summary: 'PostgreSQL with pgvector and HNSW indexes, for production and many gateway replicas.',
    about: 'Stores spaces in PostgreSQL, with pgvector for embeddings and HNSW indexes for fast vector search. '
      + 'Several gateway replicas can share one database.',
    bestFor: 'Production deployments, high availability, and teams already running PostgreSQL.',
    setup: 'storage:\n  backend: postgres\n  dsn: env:CX_PG_DSN',
  },
  'store/qdrant': {
    summary: 'Qdrant vector database, for very large collections filtered before scoring.',
    about: 'Stores chunks and embeddings in a Qdrant collection. Access filters run inside Qdrant before scoring, so '
      + 'hidden documents never affect ranking.',
    bestFor: 'Millions of chunks, or when you already run Qdrant.',
    setup: 'storage:\n  backend: qdrant\n  url: http://qdrant:6333\n  collection: cx',
  },

  'connector/files': {
    summary: 'Indexes documents from a folder on the gateway host, with titles and access rules from front-matter.',
    about: 'Reads every supported file under a folder and re-syncs on a schedule. YAML front-matter can set a '
      + 'document\'s title and who may read it.',
    bestFor: 'Docs kept in a repository checkout or a shared folder.',
    setup: 'spaces:\n  engineering:\n    path: examples/knowledge/engineering',
  },
  'connector/upload': {
    summary: 'Files uploaded in this console, organised in folders inside each space.',
    about: 'Gives a space its own upload folder, managed from the space\'s Files tab. Uploaded files are parsed and '
      + 'indexed like any other source.',
    bestFor: 'Quick demos and documents that do not live in another system.',
  },
  'connector/json': {
    summary: 'Pulls records from any JSON API and maps them to documents with JSONPath.',
    about: 'Calls an HTTP endpoint, picks the list of items with JSONPath, and maps fields such as title, body and '
      + 'URL. Auth headers are given as env:NAME references.',
    bestFor: 'Tickets, CMS entries, product catalogues and other internal APIs.',
  },
  'connector/github': {
    summary: 'Indexes files from a GitHub repository, from a branch, tag or folder.',
    about: 'Fetches files from a repository through the GitHub API and re-syncs on a schedule or from a webhook. '
      + 'Private repositories need a token, given as env:NAME.',
    bestFor: 'READMEs, ADRs, runbooks and docs-as-code.',
    setup: 'connectors:\n  - type: github\n    repo: acme/platform\n    token: env:GITHUB_TOKEN',
  },
  'connector/confluence': {
    summary: 'Indexes pages from a Confluence space and keeps their read restrictions.',
    about: 'Fetches the pages of a Confluence space and carries each page\'s restrictions into its access list, so an '
      + 'agent only sees pages its user could open in Confluence.',
    bestFor: 'Team wikis and knowledge bases in Confluence.',
    setup: 'connectors:\n  - type: confluence\n    base_url: https://acme.atlassian.net/wiki\n    space_key: ENG\n'
      + '    token: env:CONFLUENCE_TOKEN',
  },
  'events/nats': {
    summary: 'Takes document changes in over NATS, and streams the audit log out as CloudEvents.',
    about: 'Subscribes to NATS subjects for documents to add or remove, so other systems can push changes. Every '
      + 'audit record is also published as a CloudEvent.',
    bestFor: 'Event-driven platforms and real-time indexing.',
    setup: 'events:\n  nats: nats://localhost:4222',
  },

  'parser/markdown': {
    summary: 'Reads Markdown and splits it into sections at each heading.',
    about: 'Keeps the heading path of every section, so a search result shows where it sits in the document.',
    bestFor: 'Docs, READMEs and wikis exported as Markdown. Used for .md files by default.',
  },
  'parser/text': {
    summary: 'Reads plain text as a single section.',
    about: 'Takes the text as it is, with no structure. Chunking then splits it by size.',
    bestFor: 'Logs, notes and .txt files. Used for plain text by default.',
  },
  'parser/html': {
    summary: 'Converts HTML to Markdown, then splits it at each heading.',
    about: 'Removes scripts, styles and navigation, keeps headings, lists, tables and links, and then parses the '
      + 'result like Markdown.',
    bestFor: 'Web pages and HTML exports. Used for .html files by default.',
  },
  'parser/csv': {
    summary: 'Makes CSV rows searchable as text and queryable as tables with read-only SQL.',
    about: 'Indexes each row as text for search, and loads the file as a table that agents can query with read-only SQL.',
    bestFor: 'Spreadsheets, exports and reference data.',
  },
  'parser/docling': {
    summary: 'Layout-aware parsing of PDF, Word and other Office files with Docling.',
    about: 'Uses Docling to read the document layout, so headings, tables and reading order survive in the indexed text.',
    bestFor: 'PDFs, contracts, reports and Office documents.',
    setup: 'pipeline:\n  parsers:\n    application/pdf: docling',
  },
  'chunker/headings': {
    summary: 'One chunk per heading section, split further when a section is long.',
    about: 'Follows the document\'s own structure, so each chunk is one topic. Long sections are split by size.',
    bestFor: 'Structured docs with headings. The default.',
    setup: 'spaces:\n  engineering:\n    chunker: headings',
  },
  'chunker/whole': {
    summary: 'Keeps each document as one chunk.',
    about: 'Indexes the whole document as a single passage, so a result always carries the full text.',
    bestFor: 'Short documents such as tickets, messages and threads.',
    setup: 'spaces:\n  support:\n    chunker: whole',
  },
  'chunker/code': {
    summary: 'One chunk per function or class in source code.',
    about: 'Splits source files at function and class boundaries, so a result is a complete unit of code.',
    bestFor: 'Code repositories and SDK examples.',
    setup: 'spaces:\n  platform:\n    chunker: code',
  },
  'contextualizer/lead': {
    summary: 'Adds the document\'s title and opening lines to each chunk before indexing.',
    about: 'Gives every chunk the context it was cut from, so a short passage still matches searches about its '
      + 'document. Needs no model.',
    bestFor: 'Most spaces. The default.',
    setup: 'pipeline:\n  contextualizer: lead',
  },
  'contextualizer/none': {
    summary: 'Indexes chunks exactly as they are.',
    about: 'Adds nothing to a chunk before indexing.',
    bestFor: 'Chunks that already stand on their own, such as FAQ entries.',
    setup: 'pipeline:\n  contextualizer: none',
  },
  'contextualizer/llm': {
    summary: 'An LLM writes a sentence placing each chunk in its document.',
    about: 'Asks the configured LLM to describe where each chunk sits in its document, and indexes that sentence '
      + 'with the chunk. Improves recall, but costs one LLM call per chunk.',
    bestFor: 'Long technical documents where the best retrieval quality matters.',
    setup: 'pipeline:\n  contextualizer: llm\nllm:\n  upstream: https://api.openai.com/v1\n  api_key: env:OPENAI_API_KEY',
  },
  'summarizer/llm': {
    summary: 'An LLM adds a summary chunk to each long document.',
    about: 'Writes a short summary of long documents and indexes it as an extra chunk, so broad questions match the '
      + 'document as a whole.',
    bestFor: 'Long reports and specifications.',
    setup: 'pipeline:\n  summarizer: llm',
  },
  'extractor/links': {
    summary: 'Builds the knowledge graph from links between documents and entities in front-matter.',
    about: 'Records which documents link to each other, and the services, teams and people declared in front-matter, '
      + 'so agents can follow related documents.',
    bestFor: 'Most spaces. The default, and needs no model.',
    setup: 'pipeline:\n  extractor: links',
  },
  'extractor/llm': {
    summary: 'Adds the services, teams and people an LLM finds in each document to the knowledge graph.',
    about: 'Everything the links extractor finds, plus entities an LLM reads from the text, for a richer graph.',
    bestFor: 'Knowledge bases without front-matter, where relationships matter.',
    setup: 'pipeline:\n  extractor: llm',
  },

  'guardrail/secrets-redaction': {
    summary: 'Removes API keys, tokens, passwords, private keys and credentials in URLs from every response.',
    about: 'Scans each passage before it leaves the gateway and replaces secrets with a marker, so a key pasted into a '
      + 'doc never reaches an agent or a model.',
    bestFor: 'Every gateway. Put it first in the chain.',
  },
  'guardrail/pii-redaction': {
    summary: 'Removes email addresses, phone numbers, card numbers and social security numbers.',
    about: 'Finds common personal data with patterns and redacts it from every response. Fast and needs no model.',
    bestFor: 'Spaces that may hold customer or employee data.',
  },
  'guardrail/prompt-injection-scan': {
    summary: 'Flags text that tries to give the model instructions, so the agent treats it as data.',
    about: 'Looks for instructions hidden in content, such as "ignore previous instructions", and flags the passage so '
      + 'the agent can handle it as untrusted.',
    bestFor: 'Any space with content from outside your team.',
  },
  'guardrail/presidio-pii': {
    summary: 'Finds names, addresses and other personal data with Microsoft Presidio, then redacts it.',
    about: 'Uses Presidio\'s NLP models to recognise personal data that patterns miss, such as names and addresses.',
    bestFor: 'Regulated data and stricter privacy requirements.',
  },
  'guardrail/injection-classifier': {
    summary: 'Flags prompt injection with a small classifier model that runs on the gateway.',
    about: 'Scores each passage in overlapping windows with an ONNX model. It flags and never blocks, because every '
      + 'detector can be evaded. The model is downloaded on first use.',
    bestFor: 'Content from outside your team, beside the pattern scan.',
    setup: 'pipeline:\n  guardrails: [secrets-redaction, prompt-injection-scan, injection-classifier]',
  },
  'guardrail/safety-classifier': {
    summary: 'Flags harmful content with a safety model behind an OpenAI-compatible endpoint.',
    about: 'Asks a model such as Qwen3Guard or gpt-oss-safeguard, served by you, whether a text is safe.',
    bestFor: 'The chat passthrough, and spaces with public content.',
    setup: 'pipeline:\n  guardrails:\n    - {type: safety-classifier, url: http://vllm:8000/v1, model: Qwen/Qwen3Guard-Gen-0.6B}',
  },
  'guardrail/remote': {
    summary: 'Sends text to a guardrail service over HTTP and applies its answer.',
    about: 'The service receives {"text"} and answers {"flags", "text"}. Use it for your own checks or an adapter in '
      + 'front of a managed product. Content leaves the gateway.',
    bestFor: 'Teams that already run a guardrail service.',
    setup: 'pipeline:\n  guardrails:\n    - {type: remote, url: http://guard:9000/check}',
  },
  'policy/grants': {
    summary: 'Decides space access from each space\'s read and write grants in the configuration.',
    about: 'Matches the caller\'s agent, user and groups against each space\'s grant lists. An agent acting for a user '
      + 'sees only what both may read.',
    bestFor: 'Most deployments. The default.',
    setup: 'policy: grants',
  },
  'policy/opa': {
    summary: 'Asks Open Policy Agent to decide space access, and denies when it cannot answer.',
    about: 'Sends each access question to your OPA policy, so access follows the rules you already keep there. If OPA '
      + 'is unreachable, access is denied.',
    bestFor: 'Organisations that manage authorization centrally in OPA.',
    setup: 'policy:\n  type: opa\n  url: http://opa:8181/v1/data/cx/allow',
  },
  'limits/shared-rate-limits': {
    summary: 'Shares per-agent rate limits and token quotas across replicas through Valkey or Redis.',
    about: 'Keeps the request and token counters in Valkey or Redis instead of each process, so limits hold across '
      + 'every gateway replica.',
    bestFor: 'Running more than one gateway replica.',
    setup: 'limits:\n  rate_store: valkey://localhost:6379',
  },

  'embedder/sentence-transformers': {
    summary: 'Local sentence-transformers embeddings for vector and hybrid search.',
    about: 'Runs an embedding model on the gateway, MiniLM by default, so search understands meaning as well as '
      + 'keywords. No external API is called.',
    bestFor: 'Semantic search without sending data to a third party.',
    setup: 'pipeline:\n  embedder: auto',
  },
  'reranker/cross-encoder': {
    summary: 'Re-orders the top results with a cross-encoder for sharper ranking.',
    about: 'Scores each of the top results against the query with a cross-encoder model and re-orders them. Slower, '
      + 'but more precise.',
    bestFor: 'When the first few results must be the best ones.',
    setup: 'pipeline:\n  reranker: cross-encoder',
  },
  'tokenizer/chars': {
    summary: 'Estimates tokens as four characters each. Fast, with nothing to install.',
    about: 'Counts token budgets approximately, which is close enough for most models.',
    bestFor: 'Most deployments. The default.',
    setup: 'pipeline:\n  tokenizer: chars',
  },
  'tokenizer/tiktoken': {
    summary: 'Counts tokens exactly with OpenAI\'s tokenizer, so token budgets are precise.',
    about: 'Uses tiktoken to count tokens the way OpenAI models do, so a response never exceeds its token budget.',
    bestFor: 'Tight context windows and OpenAI models.',
    setup: 'pipeline:\n  tokenizer: tiktoken',
  },
  'rewriter/conversation': {
    summary: 'Turns a short follow-up question into a standalone search query.',
    about: 'Joins a follow-up such as "and for staging?" with the earlier turns, so the search has the full question. '
      + 'Needs no model.',
    bestFor: 'Chat agents. The default.',
    setup: 'pipeline:\n  rewriter: conversation',
  },
  'rewriter/llm': {
    summary: 'An LLM rewrites the conversation as one precise search query.',
    about: 'Asks the configured LLM to turn the conversation into a single query. Better for long or ambiguous chats, '
      + 'at the cost of one LLM call per search.',
    bestFor: 'Long, multi-turn conversations.',
    setup: 'pipeline:\n  rewriter: llm',
  },
  'memory/verbatim': {
    summary: 'Keeps what users tell an agent as memories, replacing near-duplicates.',
    about: 'Stores each message as a memory for that agent and user, and recalls the relevant ones into later '
      + 'requests. Needs no model.',
    bestFor: 'Simple personalisation. The default.',
    setup: 'pipeline:\n  memory: verbatim',
  },
  'memory/llm': {
    summary: 'An LLM extracts facts from conversations, and updates or deletes old ones.',
    about: 'Reads each conversation, keeps the facts worth remembering, and updates or deletes memories that are now '
      + 'out of date.',
    bestFor: 'Assistants that build up knowledge about a user over time.',
    setup: 'pipeline:\n  memory: llm',
  },
  'analyzer/snowball': {
    summary: 'Snowball stemming, so keyword search works in languages beyond English.',
    about: 'Reduces words to their stems in the chosen language, so "corriendo" matches "correr".',
    bestFor: 'Content in Spanish, French, German and other languages.',
    setup: 'pipeline:\n  analyzer: snowball:spanish',
  },

  'telemetry/otel': {
    summary: 'OpenTelemetry tracing for every request. Always on, so every audit record has a trace id.',
    about: 'Each operation runs in a span that joins the caller\'s W3C trace, and each audit record carries its trace '
      + 'and span ids. Set an OTLP endpoint to export traces and audit events to your collector.',
    bestFor: 'Every gateway. Export when you run an observability stack.',
    setup: 'telemetry:\n  otlp_endpoint: http://otel-collector:4318',
  },
  'quality/eval-and-train': {
    summary: 'Scores retrieval against a golden set with cx eval, and fine-tunes the embedder with cx train.',
    about: 'cx eval measures recall and ranking on your own questions and can gate CI. cx train fine-tunes the '
      + 'embedding model on your knowledge.',
    bestFor: 'Measuring and improving search quality over time.',
    setup: 'pipeline:\n  golden: examples/eval/golden.yaml',
  },
  'conformance/conformance-kit': {
    summary: 'Checks any context provider for discovery, schemas, errors, auth and isolation.',
    about: 'cx conformance runs a test suite against a provider\'s URL, including this gateway, and reports what passes.',
    bestFor: 'Validating a deployment, or another provider, before you rely on it.',
  },
};
