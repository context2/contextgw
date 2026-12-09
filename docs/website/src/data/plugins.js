// One description of every plugin for the hub and its pages.
const catalog = require('./catalog.json');

const CATEGORIES = {
  Platform: ['store', 'events'],
  Connectors: ['connector'],
  Processing: ['parser', 'chunker', 'contextualizer', 'summarizer', 'extractor'],
  Guardrails: ['guardrail', 'policy', 'limits'],
  Models: ['embedder', 'reranker', 'tokenizer', 'rewriter', 'memory', 'analyzer'],
  Extensions: ['telemetry', 'quality', 'conformance'],
};
const SPELLING = {
  llm: 'LLM', pii: 'PII', onnx: 'ONNX', csv: 'CSV', pdf: 'PDF', docx: 'DOCX', html: 'HTML', json: 'JSON', opa: 'OPA',
  nats: 'NATS', sqlite: 'SQLite', postgres: 'PostgreSQL', qdrant: 'Qdrant', github: 'GitHub', gitlab: 'GitLab',
  openai: 'OpenAI', otel: 'OpenTelemetry', tiktoken: 'tiktoken', servicenow: 'ServiceNow', sharepoint: 'SharePoint',
  s3: 'S3', google: 'Google', drive: 'Drive', jira: 'Jira',
};
const title = (name) => name.split('-').map((word, i) => SPELLING[word] || (i ? word : word.replace(/^\w/, (c) => c.toUpperCase()))).join(' ');
const category = (kind) => Object.keys(CATEGORIES).find((c) => CATEGORIES[c].includes(kind)) || 'Extensions';
const DOCS = {
  Platform: ['Storage', '/docs/administrator/storage'], Connectors: ['Connector guide', '/docs/userguide/connectors'],
  Processing: ['Documents', '/docs/userguide/documents'], Guardrails: ['Guardrails', '/docs/administrator/guardrails'],
  Models: ['Retrieval', '/docs/core-concepts/retrieval'], Extensions: ['Observability', '/docs/administrator/observability'],
};
const ORDER = Object.values(CATEGORIES).flat();
const plugins = [...catalog.parts]
  .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
  .map((p) => ({ ...p, title: title(p.name), category: category(p.kind), kindTitle: title(p.kind), slug: `${p.kind}-${p.name}`, docs: DOCS[category(p.kind)] }));

module.exports = { plugins, categories: Object.keys(CATEGORIES), modules: catalog.modules };
