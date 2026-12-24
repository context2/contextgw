// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// What the console tells a person: a toast for the moment, and a short history they can come back to in the bell.
import { useSyncExternalStore } from 'react';

export type Kind = 'success' | 'error' | 'warning' | 'info' | 'loading';

export interface Notice {
  id: string;
  kind: Exclude<Kind, 'loading'>;
  title?: string;
  topic?: string;  // a word for what it is about, shown above the title
  text: string;
  at: number;
  read: boolean;
  page?: string;  // where the notice leads, when it is about one page
  pageId?: string;
}

export interface Toast {
  id: string;
  kind: Kind;
  title?: string;
  text: string;
  ms: number | null;  // how long it stays; null until the person dismisses it
  action?: { label: string; run: () => void };
  bump: number;  // a repeat of a toast already on screen restarts its timer
}

export interface ToastOptions {
  kind: Kind;
  text: string;
  title?: string;
  topic?: string;
  action?: Toast['action'];
  page?: string;
  pageId?: string;
  quiet?: boolean;  // a toast only: not kept in the bell
  sticky?: boolean;
}

const STAY: Record<Exclude<Kind, 'loading'>, number> = { success: 4000, info: 5000, warning: 7000, error: 9000 };
const MAX_TOASTS = 5;
const KEEP = 50;
const STORE = 'contextgw-notices';
const DEMO = import.meta.env.VITE_DEMO === '1';

function emitter() {
  const listeners = new Set<() => void>();
  return {
    on: (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; },
    emit: () => listeners.forEach((l) => l()),
  };
}

const toastBus = emitter();
const noticeBus = emitter();
let toasts: Toast[] = [];
let notices: Notice[] = load();
let counter = 0;

function load(): Notice[] {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? '[]');
    if (Array.isArray(saved) && saved.length) return saved;
  } catch { /* a blocked or damaged store starts empty */ }
  return DEMO ? sample() : [];
}

function save() {
  try { localStorage.setItem(STORE, JSON.stringify(notices)); } catch { /* the history is a convenience */ }
}

function sample(): Notice[] {
  const ago = (minutes: number) => Date.now() - minutes * 60_000;
  return [
    { id: 'demo-1', kind: 'success', topic: 'Sync', title: 'Sync finished', text: 'Engineering indexed 1,204 chunks from 86 documents.', at: ago(4), read: false, page: 'spaces' },
    { id: 'demo-2', kind: 'warning', topic: 'Budget', title: 'Budget at 80%', text: 'The support-bot agent has used 80% of its daily token budget.', at: ago(38), read: false, page: 'agents' },
    { id: 'demo-3', kind: 'error', topic: 'Connector', title: 'A connector failed', text: 'GitHub returned 401 for acme/platform. Check the token.', at: ago(95), read: false, page: 'spaces' },
    { id: 'demo-4', kind: 'info', topic: 'Retention', title: 'Retention ran', text: 'Removed 312 audit lines older than 7 days.', at: ago(60 * 7), read: true, page: 'audit' },
    { id: 'demo-5', kind: 'success', topic: 'Agents', title: 'New agent', text: 'finance-analyst made its first request.', at: ago(60 * 26), read: true, page: 'agents' },
  ];
}

function keep(o: ToastOptions) {
  if (o.quiet || o.kind === 'loading') return;
  notices = [{ id: `n${Date.now()}-${++counter}`, kind: o.kind, title: o.title, topic: o.topic, text: o.text, at: Date.now(), read: false,
    page: o.page, pageId: o.pageId }, ...notices].slice(0, KEEP);
  save();
  noticeBus.emit();
}

const stay = (o: ToastOptions) => (o.sticky || o.kind === 'loading' ? null : STAY[o.kind]);

/** Show a toast, and keep it in the bell unless it is `quiet`. A `loading` toast stays until `updateToast` settles it. */
export function notice(o: ToastOptions): string {
  const same = toasts.find((t) => t.kind === o.kind && t.text === o.text && t.title === o.title);
  const id = same?.id ?? `t${++counter}`;
  const next: Toast = { id, kind: o.kind, title: o.title, text: o.text, action: o.action, ms: stay(o), bump: (same?.bump ?? 0) + 1 };
  toasts = [...toasts.filter((t) => t.id !== id), next].slice(-MAX_TOASTS);
  toastBus.emit();
  keep(o);
  return id;
}

/** Keep a notice in the bell only, with no toast: for what changed elsewhere, such as an invitation. */
export function remember(o: ToastOptions) {
  keep(o);
}

/** Turn a toast into its result: a loading toast becomes the success or the error. */
export function updateToast(id: string, o: ToastOptions) {
  if (!toasts.some((t) => t.id === id)) { notice(o); return; }
  toasts = toasts.map((t) => (t.id === id ? { id, kind: o.kind, title: o.title, text: o.text, action: o.action, ms: stay(o), bump: t.bump + 1 } : t));
  toastBus.emit();
  keep(o);
}

export function closeAll() {
  toasts = [];
  toastBus.emit();
}

export function closeToast(id: string) {
  toasts = toasts.filter((t) => t.id !== id);
  toastBus.emit();
}

export function markRead(id: string) {
  notices = notices.map((n) => (n.id === id ? { ...n, read: true } : n));
  save();
  noticeBus.emit();
}

export function markAllRead() {
  notices = notices.map((n) => ({ ...n, read: true }));
  save();
  noticeBus.emit();
}

export function clearNotices() {
  notices = [];
  save();
  noticeBus.emit();
}

export const useToasts = () => useSyncExternalStore(toastBus.on, () => toasts);
export const useNotices = () => useSyncExternalStore(noticeBus.on, () => notices);

/** 4m, 2h, 3d: short enough to sit beside a title. */
export function relative(at: number): string {
  const s = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (s < 60) return 'now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h}h` : `${Math.round(h / 24)}d`;
}

export function isToday(at: number): boolean {
  return new Date(at).toDateString() === new Date().toDateString();
}
