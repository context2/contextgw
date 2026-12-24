// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// The shapes the skills routes answer with, and the plain words the pages use for them.

export const SKILLS = '/admin/console/skills';
export const POLICY = '/admin/console/guardrails/org/skills';
export const PLAN_MESSAGE = 'Skills are on the Standard plan and above.';
export const ULTIMATE_MESSAGE = 'Skill insights are on the Ultimate plan.';

export type Verdict = 'pass' | 'warn' | 'block';
export type VersionState = 'served' | 'quarantined' | 'superseded' | 'withdrawn';
export type Severity = 'low' | 'medium' | 'high' | 'critical';

export interface SkillSummary {
  name: string; description: string; latest: number | null; updated_at: string; verdict: Verdict;
  read: string[]; write: string[]; versions: number; state: 'active' | 'deleted'; quarantined: number; loads_7d: number;
  pinned?: boolean;
}
export interface Insights { review: boolean; recommend: boolean; quality: boolean; describe: boolean }
interface Cap { used: number; cap: number | null }
export interface SkillList {
  skills: SkillSummary[]; limits?: { skills?: Cap; skill_bytes?: Cap }; insights?: Insights;
}

export interface Source { kind: string; repo?: string; ref?: string; commit?: string; path?: string }
export interface VersionRow {
  version: number; state: VersionState; verdict: Verdict; digest: string; size: number; published_at: string;
  published_by: string; source?: Source | null;
}
export interface SkillFileInfo { path: string; size: number; digest: string; type: string; uri: string }
export interface Review { verdict: Verdict; state: 'done' | 'skipped' | 'failed' }
export interface Scan {
  verdict: Verdict; rules_version: string; scanned_at: string; counts: Partial<Record<Severity, number>>; review?: Review;
}
export interface SkillVersion {
  name: string; version: number; digest: string; size: number; instructions: string; files: SkillFileInfo[]; scan: Scan;
  header: { name: string; description: string; license?: string; compatibility?: string; allowed_tools?: string; metadata?: Record<string, string> };
  state: VersionState; published_at: string; published_by: string; source?: Source | null; findings?: Finding[];
}
export interface SkillDetailData { skill: SkillSummary; versions: VersionRow[]; latest: SkillVersion | null }

export interface Finding {
  rule: string; severity: Severity; file: string; line: number; excerpt: string; why: string; fingerprint: string;
  suppressed: boolean; source: 'static' | 'review';
}

export interface Usage {
  rows: { name: string; version: number; agent: string; loads: number; last_at: string }[];
  by_skill: { name: string; loads: number }[];
}

export interface Rule { id: string; title: string; description: string; severity: Severity; locked: boolean; default_on: boolean }
export interface Suppression { fingerprint: string; skill: string; rule: string; reason: string; by: string; at: string }
export interface Policy {
  block_at: Exclude<Severity, 'low'>; warn_at: Severity; trusted_hosts: string[]; rules: Record<string, boolean>;
  suppressions: Suppression[]; review: { on: boolean; raise_to: 'warn' | 'block' };
  catalog: Rule[]; can_edit: boolean; plan?: string; review_available: boolean; updated_at?: number | null; updated_by?: string | null;
}

export interface ReviewResult {
  verdict: Verdict; static_verdict: Verdict; state: 'done' | 'skipped' | 'failed'; risks: { kind: string; likelihood: number; why: string }[];
}
export interface QualityReport {
  checked: number;
  items: { name: string; issue: 'duplicate' | 'stale' | 'vague_description' | 'conflict' | 'unused'; with?: string; score?: number;
    days?: number; likelihood?: number; loads_90d?: number }[];
}
export interface Recommendation { skills: { name: string; confidence: number }[]; outcome: 'accepted' | 'low_confidence' | 'no_match' }

export const VERDICT_LABEL: Record<Verdict | 'quarantined', string> = { pass: 'Passed', warn: 'Warning', block: 'Blocked', quarantined: 'Quarantined' };
export const SEVERITY_LABEL: Record<Severity, string> = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' };
export const RANK: Record<Severity, number> = { low: 0, medium: 1, high: 2, critical: 3 };

// The plan refusals come back as plain sentences; the page tells them apart by their words
export const needsPlan = (error?: string) => !!error && error.includes('Standard plan');
export const needsUltimate = (error?: string) => !!error && error.includes('Ultimate plan');

export const skillPath = (name: string, rest = '') => `${SKILLS}/${encodeURIComponent(name)}${rest}`;

export const sizeLabel = (bytes: number) => (bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB`
  : bytes >= 1000 ? `${Math.round(bytes / 1000)} KB` : `${bytes} B`);

export const issueText = (item: QualityReport['items'][number]) => {
  switch (item.issue) {
    case 'duplicate': return `Much the same as ${item.with}.`;
    case 'conflict': return `May give orders that clash with ${item.with}.`;
    case 'stale': return `No new version in ${item.days} days.`;
    case 'unused': return 'Never loaded in 90 days.';
    default: return 'The description is too vague.';
  }
};

// Whether the person manages this organization; the gateway still decides, this only hides what would be refused
export const isAdmin = (c: { admin?: boolean; role?: string; org?: string | null; memberships?: { org_id: string; role: string }[] }) =>
  c.admin === true || c.role === 'admin' || (c.memberships ?? []).some((m) => m.org_id === c.org && m.role === 'admin');

// Old tab names keep working: each opens the tab that now holds its content
export const LEGACY_TAB: Record<string, string> = { scan: 'security', about: 'overview', instructions: 'overview' };

// Opens a file in the Files tab at a line, through the address so a reload or a shared link lands there too
export function openFile(go: (page: string, id?: string) => void, name: string, path: string, line = 0, version?: number) {
  go('skills', name);
  const q = new URLSearchParams({ tab: 'files', file: path });
  if (line) q.set('line', String(line));
  if (version) q.set('v', String(version));
  window.history.replaceState(window.history.state, '', `${window.location.pathname}?${q.toString()}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
