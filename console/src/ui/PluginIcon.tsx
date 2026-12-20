// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A plugin's tile: the vendor's mark (owned by the vendor) when it has one, otherwise a Phosphor icon for what it does.
import type { ReactNode } from 'react';
import type { IconType } from 'react-icons';
import {
  PiChatCircleTextFill, PiCloudFill, PiCodeFill, PiCpuFill, PiDatabaseFill, PiEnvelopeFill, PiEyeSlashFill, PiFileTextFill,
  PiFolderFill, PiGaugeFill, PiGlobeFill, PiKeyFill, PiLinkFill, PiProhibitFill, PiRowsFill, PiShieldCheckFill,
  PiSortAscendingFill, PiTreeStructureFill, PiUploadSimpleFill, PiUserFill, PiWarningFill,
} from 'react-icons/pi';
import { FaSlack } from 'react-icons/fa6';
import { BsMicrosoftTeams } from 'react-icons/bs';
import { FaMicrosoft, FaSalesforce } from 'react-icons/fa6';
import {
  SiAirtable, SiAsana, SiBitbucket, SiBookstack, SiBox, SiBraintrust, SiCanvas, SiClickup, SiCloudflare, SiConfluence, SiDiscord,
  SiDiscourse, SiDropbox, SiEgnyte, SiGithub, SiGitlab, SiGmail, SiGooglecloud, SiGoogledrive, SiHubspot, SiHuggingface, SiJira,
  SiLinear, SiNatsdotio, SiNotion, SiOnnx, SiOpentelemetry, SiOutline, SiPostgresql, SiTestrail, SiWikipedia, SiZendesk,
  SiZoom, SiZulip,
} from 'react-icons/si';
import { TbBrandAws, TbBrandOnedrive, TbBrandOpenai } from 'react-icons/tb';
import opa from '../assets/opa.svg';

// [mark, brand colour]; no colour means the mark is black or white and follows the text
const BRANDS: Record<string, [IconType, string?]> = {
  github: [SiGithub], 'github-issues': [SiGithub], gitlab: [SiGitlab, '#fc6d26'], confluence: [SiConfluence, '#2684ff'],
  jira: [SiJira, '#2684ff'], notion: [SiNotion], slack: [FaSlack, '#e01e5a'], 'google-drive': [SiGoogledrive, '#4285f4'],
  s3: [TbBrandAws, '#ff9900'], zendesk: [SiZendesk], postgres: [SiPostgresql, '#4169e1'],
  nats: [SiNatsdotio, '#27aae1'], otel: [SiOpentelemetry, '#f5a800'],
  openai: [TbBrandOpenai], tiktoken: [TbBrandOpenai], onnx: [SiOnnx], 'sentence-transformers': [SiHuggingface, '#ff9d00'],
  linear: [SiLinear, '#5e6ad2'], asana: [SiAsana, '#f06a6a'], clickup: [SiClickup, '#7b68ee'], hubspot: [SiHubspot, '#ff7a59'],
  bitbucket: [SiBitbucket, '#0052cc'], dropbox: [SiDropbox, '#0061ff'], box: [SiBox, '#0061d5'], gmail: [SiGmail, '#ea4335'],
  discord: [SiDiscord, '#5865f2'], zoom: [SiZoom, '#0b5cff'], airtable: [SiAirtable, '#18bfff'], discourse: [SiDiscourse],
  outline: [SiOutline], bookstack: [SiBookstack, '#0288d1'], wikipedia: [SiWikipedia], canvas: [SiCanvas, '#e72429'],
  zulip: [SiZulip, '#52c2af'], r2: [SiCloudflare, '#f38020'], 'google-storage': [SiGooglecloud, '#4285f4'],
  egnyte: [SiEgnyte, '#00968f'], testrail: [SiTestrail, '#65c179'], braintrust: [SiBraintrust], salesforce: [FaSalesforce, '#00a1e0'],
  teams: [BsMicrosoftTeams, '#6264a7'], onedrive: [TbBrandOnedrive, '#0078d4'], sharepoint: [FaMicrosoft, '#0078d4'],
  outlook: [FaMicrosoft, '#0078d4'],
};

// What a plugin does, drawn in Phosphor's fill weight
const ICONS: Record<string, IconType> = {
  key: PiKeyFill, person: PiUserFill, guard: PiShieldCheckFill, alert: PiWarningFill, hidden: PiEyeSlashFill, code: PiCodeFill,
  link: PiLinkFill, ban: PiProhibitFill, cloud: PiCloudFill, chip: PiCpuFill, sort: PiSortAscendingFill, chunks: PiRowsFill,
  chat: PiChatCircleTextFill, memory: PiDatabaseFill, gauge: PiGaugeFill, folder: PiFolderFill, upload: PiUploadSimpleFill,
  globe: PiGlobeFill, nodes: PiTreeStructureFill, file: PiFileTextFill, mail: PiEnvelopeFill,
};

const mark = (key: string, size: number, label?: string): ReactNode => {
  if (label) {
    return <span className="pi-file" style={{ fontSize: size * 0.22 }}>{label.slice(0, 4)}</span>;
  }
  const Icon = ICONS[key] ?? ICONS.chip;
  return <Icon size={size * 0.54} color="var(--pi-ink)" />;
};

const BY_NAME: Record<string, string> = {
  'secrets-redaction': 'key', 'pii-redaction': 'person', 'presidio-pii': 'person', 'network-pii': 'person',
  'prompt-injection-scan': 'alert', 'injection-classifier': 'alert', 'safety-classifier': 'guard', 'invisible-text': 'hidden',
  'markup-sanitizer': 'code', 'exfiltration-links': 'link', links: 'link', denylist: 'ban', remote: 'cloud', 'docling-serve': 'cloud',
  grants: 'key', 'shared-rate-limits': 'gauge', files: 'folder', upload: 'upload', sitemap: 'globe',
  web: 'globe', email: 'mail', headings: 'chunks', whole: 'chunks', conversation: 'chat', 'cross-encoder': 'sort',
  'eval-and-train': 'gauge', 'links-graph': 'nodes', 'conformance-kit': 'guard',
};
const BY_KIND: Record<string, string> = {
  guardrail: 'guard', policy: 'guard', embedder: 'chip', reranker: 'sort', chunker: 'chunks', tokenizer: 'chunks',
  rewriter: 'chat', memory: 'memory', summarizer: 'chip', contextualizer: 'chip', extractor: 'nodes', connector: 'cloud', limits: 'gauge',
};
// Characters drawn for a plugin with no mark of its own: file types, and connectors whose vendor has no icon in the set
const FILES: Record<string, string> = {
  markdown: 'MD', text: 'TXT', html: 'HTML', csv: 'CSV', pdf: 'PDF', docx: 'DOC', docling: 'DOC', json: 'JSON', code: 'CODE',
  mediawiki: 'MW', freshdesk: 'FD', youtrack: 'YT', productboard: 'PB', xenforo: 'XF', fireflies: 'FF', gong: 'GONG', guru: 'GURU',
  'oracle-storage': 'OCI',
};

export function PluginIcon({ name, kind = 'guardrail', size = 48 }: { name: string; kind?: string; size?: number }) {
  const brand = BRANDS[name];
  let art: ReactNode;
  if (name === 'opa') art = <img src={opa} alt="" width={size * 0.66} height={size * 0.66} />;
  else if (brand) {
    const [Mark, color] = brand;
    art = <Mark size={size * 0.54} color={color ?? 'var(--pi-ink)'} />;
  } else {
    const key = BY_NAME[name] ?? BY_KIND[kind] ?? 'chip';
    art = mark(key, size, FILES[name]);
  }
  return <span className="pi" aria-hidden="true" style={{ width: size, height: size, borderRadius: size * 0.18 }}>{art}</span>;
}
