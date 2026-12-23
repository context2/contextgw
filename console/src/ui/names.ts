// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Display names for plugin ids such as presidio-pii, keeping acronyms and product names cased.
const WORDS: Record<string, string> = {
  pii: 'PII', opa: 'OPA', nats: 'NATS', api: 'API', sql: 'SQL', llm: 'LLM', mcp: 'MCP', rbac: 'RBAC', acl: 'ACL', http: 'HTTP',
  https: 'HTTPS', url: 'URL', ocr: 'OCR', pdf: 'PDF', csv: 'CSV', html: 'HTML', json: 'JSON', xml: 'XML', sdk: 'SDK',
  ui: 'UI', id: 'ID', ai: 'AI', nlp: 'NLP', jwt: 'JWT', oidc: 'OIDC', sso: 'SSO', ldap: 'LDAP', tls: 'TLS', cpu: 'CPU',
  gpu: 'GPU', s3: 'S3', gcs: 'GCS', sqlite: 'SQLite', postgres: 'PostgreSQL', pgvector: 'pgvector', github: 'GitHub',
  gitlab: 'GitLab', openai: 'OpenAI', otel: 'OpenTelemetry', onnx: 'ONNX', bm25: 'BM25', ner: 'NER', dlp: 'DLP',
  sharepoint: 'SharePoint', onedrive: 'OneDrive', gdrive: 'Google Drive', mongodb: 'MongoDB', mysql: 'MySQL',
  yaml: 'YAML', toml: 'TOML', jira: 'Jira', ocrmypdf: 'OCRmyPDF', rag: 'RAG', ml: 'ML', jsonl: 'JSONL',
};
const MINOR = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'with']);

// A customer sees what a plugin does, never the library behind it
const PRODUCT: Record<string, string> = { 'presidio-pii': 'Personal Data Detection', 'injection-classifier': 'Injection Detection' };
const hosted = () => { try { return !!JSON.parse(sessionStorage.getItem('contextgw.console.claims') ?? '{}').tenant; } catch { return false; } };

export const displayName = (name: string) => (hosted() && PRODUCT[name]) || name.split(/[-_\s]+/).filter(Boolean)
  .map((w, i) => WORDS[w.toLowerCase()] ?? (i > 0 && MINOR.has(w.toLowerCase())
    ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
