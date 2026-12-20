// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Toasts: the result of an action, in the corner. They stack with the newest in front; hover, focus or press a stack to
// spread it out, swipe one away, press Escape to fold it. Time stops while the stack is open, hovered or the tab is hidden.
import type { CSSProperties, PointerEvent } from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CheckBold, ExclamationMark, InfoMark, X, XBold } from '../icons';
import { type Kind, type Toast, closeAll, closeToast, useToasts } from './notices';

export const KIND_LABEL: Record<Kind, string> = { success: 'Success', error: 'Error', warning: 'Warning', info: 'Notice', loading: 'Working' };
const GLYPH = { success: CheckBold, error: XBold, warning: ExclamationMark, info: InfoMark } as const;
const GAP = 10, EXIT_MS = 300, SHOWN = 3;

function Indicator({ kind }: { kind: Kind }) {
  if (kind === 'loading') return <span className="toast-ind" data-spin aria-hidden="true"><span className="toast-spinner" /></span>;
  const Glyph = GLYPH[kind];
  return <span className="toast-ind" aria-hidden="true"><Glyph size={12} /></span>;
}

interface CardProps { t: Toast; index: number; offset: number; front: number; expanded: boolean; measure: (id: string, h: number) => void }

function ToastCard({ t, index, offset, front, expanded, measure }: CardProps) {
  const [mounted, setMounted] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const root = useRef<HTMLLIElement>(null);
  const press = useRef<{ x: number; at: number } | null>(null);
  useEffect(() => { const frame = requestAnimationFrame(() => setMounted(true)); return () => cancelAnimationFrame(frame); }, []);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const watch = new ResizeObserver(() => measure(t.id, el.offsetHeight));
    watch.observe(el);
    return () => watch.disconnect();
  }, [t.id, measure]);
  useEffect(() => {
    if (!leaving) return;
    const gone = window.setTimeout(() => closeToast(t.id), EXIT_MS);
    return () => window.clearTimeout(gone);
  }, [leaving, t.id]);
  const done = () => setLeaving(true);
  const down = (e: PointerEvent<HTMLLIElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    press.current = { x: e.clientX, at: Date.now() };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLLIElement>) => {
    if (!press.current) return;
    const dx = e.clientX - press.current.x;
    setDrag(dx > 0 ? dx : dx / 4);  // a pull to the left meets resistance
  };
  const up = (e: PointerEvent<HTMLLIElement>) => {
    if (!press.current) return;
    const dx = e.clientX - press.current.x, speed = dx / Math.max(1, Date.now() - press.current.at);
    press.current = null;
    if (dx > 80 || (dx > 20 && speed > 0.11)) done();
    setDrag(null);
  };
  const style = { '--i': index, '--offset': `${offset}px`, '--front': `${front}px`, '--swipe': `${drag ?? 0}px` } as CSSProperties;
  return (
    <li ref={root} className="toast" data-kind={t.kind} data-front={index === 0 || undefined} data-mounted={mounted || undefined}
      data-leaving={leaving || undefined} data-dragging={drag !== null || undefined} data-hidden={(!expanded && index >= SHOWN) || undefined}
      role={t.kind === 'error' ? 'alert' : 'status'} style={style}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
      onAnimationEnd={(e) => { if (e.animationName === 'toast-timer') done(); }}>
      <Indicator kind={t.kind} />
      <div className="toast-main">
        <p className="toast-title"><span className="sr-only">{KIND_LABEL[t.kind]}: </span>{t.title ?? t.text}</p>
        {t.title && <p className="toast-text">{t.text}</p>}
        {t.action && <button type="button" className="toast-btn" onClick={() => { t.action?.run(); done(); }}>{t.action.label}</button>}
      </div>
      <button type="button" className="toast-close" aria-label="Dismiss" onClick={done}><X size={14} /></button>
      {t.ms !== null && <span key={t.bump} className="toast-timer" aria-hidden="true" style={{ '--stay': `${t.ms}ms` } as CSSProperties} />}
    </li>
  );
}

export function Toaster() {
  const toasts = useToasts();
  const [open, setOpen] = useState(false);
  const [away, setAway] = useState(false);
  const [heights, setHeights] = useState<Record<string, number>>({});
  const region = useRef<HTMLElement>(null);
  const measure = useRef((id: string, h: number) => setHeights((all) => (all[id] === h ? all : { ...all, [id]: h }))).current;
  useEffect(() => {
    const hide = () => setAway(document.hidden);
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('keydown', key);
    return () => { document.removeEventListener('visibilitychange', hide); window.removeEventListener('keydown', key); };
  }, []);
  useEffect(() => {  // hover or focus opens the stack; listeners here, since the region itself is not a control
    const el = region.current;
    if (!el) return;
    const on = () => setOpen(true), off = () => setOpen(false);
    const blur = (e: FocusEvent) => { if (!el.contains(e.relatedTarget as Node | null)) setOpen(false); };
    el.addEventListener('pointerenter', on);
    el.addEventListener('pointerleave', off);
    el.addEventListener('focusin', on);
    el.addEventListener('focusout', blur);
    return () => { el.removeEventListener('pointerenter', on); el.removeEventListener('pointerleave', off); el.removeEventListener('focusin', on); el.removeEventListener('focusout', blur); };
  }, []);
  useLayoutEffect(() => { if (toasts.length < 2) setOpen(false); }, [toasts.length]);
  const ordered = [...toasts].reverse();  // the newest first: it sits in front
  const heightOf = (id: string) => heights[id] ?? 64;
  const front = ordered[0] ? heightOf(ordered[0].id) : 0;
  const offsets = ordered.map((_, i) => ordered.slice(0, i).reduce((sum, t) => sum + heightOf(t.id) + GAP, 0));
  const total = ordered.reduce((sum, t) => sum + heightOf(t.id), 0) + GAP * Math.max(0, ordered.length - 1);
  return (
    <section ref={region} className="toaster" aria-label="Notifications" aria-live="polite" data-open={open || undefined}
      data-paused={open || away || undefined} data-count={ordered.length}>
      {ordered.length > 1 && <button type="button" className="toast-clear" onClick={closeAll}>Clear all</button>}
      <ol style={{ height: open ? total : front }}>
        {ordered.map((t, i) => <ToastCard key={t.id} t={t} index={i} offset={offsets[i]} front={front} expanded={open} measure={measure} />)}
      </ol>
    </section>
  );
}
