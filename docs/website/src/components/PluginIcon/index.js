import React from 'react';
import { FaSlack } from 'react-icons/fa6';
import {
  PiBrain, PiChatCircle, PiCloud, PiCode, PiCpu, PiEyeSlash, PiFileText, PiFolderSimple, PiGauge, PiGlobe, PiGraph, PiHash, PiKey,
  PiLink, PiMagnifyingGlass, PiProhibit, PiRobot, PiRows, PiShieldCheck, PiSortAscending, PiUploadSimple, PiUserCircle, PiWarning,
} from 'react-icons/pi';
import {
  SiConfluence, SiGithub, SiGitlab, SiGoogledrive, SiHuggingface, SiJira, SiModelcontextprotocol, SiNatsdotio, SiNotion, SiOnnx,
  SiOpentelemetry, SiPostgresql, SiQdrant, SiZendesk,
} from 'react-icons/si';
import { TbBrandAws, TbBrandOpenai } from 'react-icons/tb';
import styles from './styles.module.css';

// The console's plugin pictures (console/src/ui/PluginIcon.tsx): the vendor's own mark when it has one, otherwise a smooth line icon of what the plugin does.
// [mark, brand colour]; no colour means the mark is black or white and follows the text
const BRANDS = {
  mcp: [SiModelcontextprotocol], github: [SiGithub], 'github-issues': [SiGithub], gitlab: [SiGitlab, '#fc6d26'], confluence: [SiConfluence, '#2684ff'],
  jira: [SiJira, '#2684ff'], notion: [SiNotion], slack: [FaSlack, '#e01e5a'], 'google-drive': [SiGoogledrive, '#4285f4'],
  s3: [TbBrandAws, '#ff9900'], zendesk: [SiZendesk], postgres: [SiPostgresql, '#4169e1'], qdrant: [SiQdrant, '#dc244c'],
  nats: [SiNatsdotio, '#27aae1'], otel: [SiOpentelemetry, '#f5a800'], openai: [TbBrandOpenai], tiktoken: [TbBrandOpenai], onnx: [SiOnnx],
  'sentence-transformers': [SiHuggingface, '#ff9d00'],
};

const ICONS = {
  key: PiKey, person: PiUserCircle, guard: PiShieldCheck, alert: PiWarning, hidden: PiEyeSlash, code: PiCode, link: PiLink, ban: PiProhibit,
  cloud: PiCloud, chip: PiCpu, sort: PiSortAscending, chunks: PiRows, chat: PiChatCircle, memory: PiBrain, gauge: PiGauge,
  folder: PiFolderSimple, upload: PiUploadSimple, globe: PiGlobe, nodes: PiGraph, file: PiFileText, hash: PiHash, agent: PiRobot,
  magnifier: PiMagnifyingGlass,
};

const BY_NAME = {
  postgres: 'memory', sqlite: 'memory', qdrant: 'memory', nats: 'cloud', otel: 'gauge', onnx: 'chip', opa: 'guard', a2a: 'link', slack: 'hash',
  agent: 'agent', search: 'magnifier', gateway: 'guard',
  'chip-kit': 'chip',
  rest: 'code',
  'secrets-redaction': 'key', 'pii-redaction': 'person', 'presidio-pii': 'person', 'network-pii': 'person',
  'prompt-injection-scan': 'alert', 'injection-classifier': 'alert', 'safety-classifier': 'guard', 'invisible-text': 'hidden',
  'markup-sanitizer': 'code', 'exfiltration-links': 'link', links: 'link', denylist: 'ban', remote: 'cloud', 'docling-serve': 'cloud',
  grants: 'key', 'shared-rate-limits': 'gauge', files: 'folder', upload: 'upload', sitemap: 'globe', servicenow: 'cloud',
  sharepoint: 'folder', headings: 'chunks', whole: 'chunks', conversation: 'chat', 'cross-encoder': 'sort',
  'eval-and-train': 'gauge', 'links-graph': 'nodes', 'verbatim-memory': 'memory', 'conformance-kit': 'guard',
};
const BY_KIND = {
  guardrail: 'guard', policy: 'guard', embedder: 'chip', reranker: 'sort', chunker: 'chunks', tokenizer: 'chunks',
  rewriter: 'chat', memory: 'memory', summarizer: 'chip', contextualizer: 'chip', extractor: 'nodes', connector: 'cloud', limits: 'gauge',
};
const FILES = { log: 'LOG', markdown: 'MD', text: 'TXT', html: 'HTML', csv: 'CSV', pdf: 'PDF', docx: 'DOC', docling: 'DOC', json: 'JSON', code: 'CODE' };

const mark = (key, size, label) => {
  if (label) {
    return <span className={styles.file} style={{ fontSize: size * 0.22 }}>{label.slice(0, 4)}</span>;
  }
  const Icon = ICONS[key] ?? ICONS.chip;
  return <Icon size={size * 0.54} color="var(--pi-ink)" />;
};

export default function PluginIcon({ name, kind = 'guardrail', size = 48 }) {
  const brand = BRANDS[name];
  let art;
  if (brand) {
    const [Mark, color] = brand;
    art = <Mark size={size * 0.54} color={color ?? 'var(--pi-ink)'} />;
  } else {
    art = mark(BY_NAME[name] || BY_KIND[kind] || 'chip', size, FILES[name]);
  }
  return <span className={styles.tile} aria-hidden="true" style={{ width: size, height: size, borderRadius: size * 0.18 }}>{art}</span>;
}
