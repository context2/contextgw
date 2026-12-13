import React from 'react';
import { BsMicrosoftTeams } from 'react-icons/bs';
import { FaMicrosoft, FaSalesforce, FaSlack } from 'react-icons/fa6';
import {
  PiBrain, PiChatCircle, PiCloud, PiCode, PiCpu, PiEyeSlash, PiFileText, PiFolderSimple, PiGauge, PiGlobe, PiGraph, PiHash, PiKey,
  PiLink, PiMagnifyingGlass, PiProhibit, PiRobot, PiRows, PiShieldCheck, PiSortAscending, PiUploadSimple, PiUserCircle, PiWarning,
} from 'react-icons/pi';
import {
  SiAirtable, SiAsana, SiBitbucket, SiBookstack, SiBox, SiBraintrust, SiCanvas, SiClickup, SiCloudflare, SiConfluence, SiDiscord,
  SiDiscourse, SiDropbox, SiEgnyte, SiGithub, SiGitlab, SiGmail, SiGooglecloud, SiGoogledrive, SiHubspot, SiHuggingface, SiJira,
  SiLinear, SiModelcontextprotocol, SiNatsdotio, SiNotion, SiOnnx, SiOpentelemetry, SiOutline, SiPostgresql, SiQdrant, SiTestrail,
  SiWikipedia, SiZendesk, SiZoom, SiZulip,
} from 'react-icons/si';
import { TbBrandAws, TbBrandOnedrive, TbBrandOpenai } from 'react-icons/tb';
import styles from './styles.module.css';

// The console's plugin pictures (console/src/ui/PluginIcon.tsx): the vendor's own mark when it has one, otherwise a smooth line icon of what the plugin does.
// [mark, brand colour]; no colour means the mark is black or white and follows the text
const BRANDS = {
  mcp: [SiModelcontextprotocol], github: [SiGithub], 'github-issues': [SiGithub], gitlab: [SiGitlab, '#fc6d26'], confluence: [SiConfluence, '#2684ff'],
  jira: [SiJira, '#2684ff'], notion: [SiNotion], slack: [FaSlack, '#e01e5a'], 'google-drive': [SiGoogledrive, '#4285f4'],
  s3: [TbBrandAws, '#ff9900'], zendesk: [SiZendesk], postgres: [SiPostgresql, '#4169e1'], qdrant: [SiQdrant, '#dc244c'],
  nats: [SiNatsdotio, '#27aae1'], otel: [SiOpentelemetry, '#f5a800'], openai: [TbBrandOpenai], tiktoken: [TbBrandOpenai], onnx: [SiOnnx],
  'sentence-transformers': [SiHuggingface, '#ff9d00'],
  linear: [SiLinear, '#5e6ad2'], asana: [SiAsana, '#f06a6a'], clickup: [SiClickup, '#7b68ee'], hubspot: [SiHubspot, '#ff7a59'],
  bitbucket: [SiBitbucket, '#0052cc'], dropbox: [SiDropbox, '#0061ff'], box: [SiBox, '#0061d5'], gmail: [SiGmail, '#ea4335'],
  discord: [SiDiscord, '#5865f2'], zoom: [SiZoom, '#0b5cff'], airtable: [SiAirtable, '#18bfff'], discourse: [SiDiscourse],
  outline: [SiOutline], bookstack: [SiBookstack, '#0288d1'], wikipedia: [SiWikipedia], canvas: [SiCanvas, '#e72429'],
  zulip: [SiZulip, '#52c2af'], r2: [SiCloudflare, '#f38020'], 'google-storage': [SiGooglecloud, '#4285f4'],
  egnyte: [SiEgnyte, '#00968f'], testrail: [SiTestrail, '#65c179'], braintrust: [SiBraintrust], salesforce: [FaSalesforce, '#00a1e0'],
  teams: [BsMicrosoftTeams, '#6264a7'], onedrive: [TbBrandOnedrive, '#0078d4'], sharepoint: [FaMicrosoft, '#0078d4'],
  outlook: [FaMicrosoft, '#0078d4'],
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
  grants: 'key', 'shared-rate-limits': 'gauge', files: 'folder', upload: 'upload', sitemap: 'globe',
  web: 'globe', headings: 'chunks', whole: 'chunks', conversation: 'chat', 'cross-encoder': 'sort',
  'eval-and-train': 'gauge', 'links-graph': 'nodes', 'verbatim-memory': 'memory', 'conformance-kit': 'guard',
};
const BY_KIND = {
  guardrail: 'guard', policy: 'guard', embedder: 'chip', reranker: 'sort', chunker: 'chunks', tokenizer: 'chunks',
  rewriter: 'chat', memory: 'memory', summarizer: 'chip', contextualizer: 'chip', extractor: 'nodes', connector: 'cloud', limits: 'gauge',
};
const FILES = {
  log: 'LOG', markdown: 'MD', text: 'TXT', html: 'HTML', csv: 'CSV', pdf: 'PDF', docx: 'DOC', docling: 'DOC', json: 'JSON', code: 'CODE',
  mediawiki: 'MW', freshdesk: 'FD', youtrack: 'YT', productboard: 'PB', xenforo: 'XF', fireflies: 'FF', gong: 'GONG', guru: 'GURU',
  'oracle-storage': 'OCI', email: 'MAIL',
};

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
