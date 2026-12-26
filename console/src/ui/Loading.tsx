// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// Loading: the boot screen and skeletons that hold the shape of a page, table, settings or cards.
import { LayerCard, Surface } from '@cloudflare/kumo';
import { Mark } from './Logo';
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from 'react';

// A page whose header is not known yet: the page's own skeleton, a title and two sections, under the shell's header
export function PageLoading() {
  return (
    <div className="flex flex-col gap-6" role="status" aria-label="Loading" aria-busy="true">
      <span className="flex flex-col gap-2.5"><Bone w={200} h={34} /><Bone w={340} h={14} /></span>
      <SectionSkeleton rows={4} />
      <SectionSkeleton rows={3} />
    </div>
  );
}

// Before the app knows who is signed in: the mark breathing over the product name, the same as index.html draws
export function BootLoading() {
  return (
    <div className="boot" aria-busy="true">
      <div role="status" aria-label="Context Gateway" style={{ display: 'contents' }}>
        <span className="boot-mark"><Mark size={44} /></span>
        <span className="boot-name">Context Gateway</span>
      </div>
    </div>
  );
}

// A skeleton fades in only after 150 ms; once seen it stays 300 ms, so nothing flashes
const SHOWN_AFTER = 150;
const KEEP = 300;

/** True once the data is ready and a skeleton that became visible has been on screen long enough. */
export function useSettled(ready: boolean): boolean {
  const since = useRef(performance.now());
  const [settled, setSettled] = useState(ready);
  useEffect(() => {
    if (!ready) {
      since.current = performance.now();
      setSettled(false);
      return undefined;
    }
    const seen = since.current + SHOWN_AFTER;
    const left = performance.now() < seen ? 0 : seen + KEEP - performance.now();
    if (left <= 0) {
      setSettled(true);
      return undefined;
    }
    const timer = window.setTimeout(() => setSettled(true), left);
    return () => window.clearTimeout(timer);
  }, [ready]);
  return ready && settled;
}

const FADE = 'animate-[fade-in_160ms_ease-out_150ms_both] motion-reduce:animate-none';

// One placeholder bar, Kumo's fill with a soft pulse; a circle for an avatar, a pill for a badge
function Bone({ w = '100%', h = 12, round }: { w?: number | string; h?: number; round?: 'circle' | 'pill' | 'tile' }) {
  const shape = round === 'circle' ? 'rounded-full' : round === 'pill' ? 'rounded-full' : round === 'tile' ? 'rounded-lg' : 'rounded-md';
  return <i className={`block max-w-full flex-none animate-pulse bg-kumo-fill motion-reduce:animate-none ${shape}`} style={{ width: round === 'circle' ? h : w, height: h }} />;
}

/** A name or figure still loading, inline in a line of text: one bar of the given size. */
export function InlineBone({ w, h }: { w: number; h: number }) {
  return <span className="inline-flex align-middle" role="status" aria-label="Loading"><Bone w={w} h={h} /></span>;
}

/** What a column holds, so its skeleton cell takes the same shape and the same share of the width. */
export type SkeletonColumn = 'caret' | 'avatar' | 'icon' | 'two' | 'text' | 'badge' | 'num' | 'menu' | 'actions';

const TRACK: Record<SkeletonColumn, string> = {
  caret: '56px', menu: '72px', actions: '152px', avatar: 'minmax(0, 3fr)', icon: 'minmax(0, 3fr)', two: 'minmax(0, 3fr)', text: 'minmax(0, 2fr)',
  badge: 'minmax(0, 1.2fr)', num: 'minmax(0, 1fr)',
};
const WIDTHS = ['72%', '56%', '64%', '48%', '60%'];  // a steady rhythm of lengths down the rows
const LABELS = ['32%', '24%', '28%', '20%', '26%'];

function Lines({ row, lead }: { row: number; lead?: ReactNode }) {
  return (
    <span className="flex w-full min-w-0 items-center gap-3">
      {lead}
      <span className="flex min-w-0 flex-1 flex-col gap-2"><Bone w={WIDTHS[row % 5]} /><Bone w={WIDTHS[(row + 2) % 5]} h={10} /></span>
    </span>
  );
}

function Cell({ kind, row }: { kind: SkeletonColumn; row: number }) {
  if (kind === 'caret') return <Bone w={16} h={16} />;
  if (kind === 'avatar') return <Lines row={row} lead={<Bone h={32} round="circle" />} />;
  if (kind === 'icon') return <Lines row={row} lead={<Bone w={36} h={36} round="tile" />} />;
  if (kind === 'two') return <Lines row={row} />;
  if (kind === 'badge') return <Bone w={72} h={22} round="pill" />;
  if (kind === 'num') return <Bone w={40} />;
  if (kind === 'menu') return <Bone w={28} h={28} round="tile" />;
  if (kind === 'actions') return <Bone w={88} h={32} round="tile" />;
  return <Bone w={WIDTHS[(row + 1) % 5]} />;
}

/** Rows of a table that is loading: the header band, one row per line, cells shaped like the columns. */
export function TableRows({ columns, rows = 5 }: { columns: SkeletonColumn[]; rows?: number }) {
  const style = { gridTemplateColumns: columns.map((c) => TRACK[c]).join(' ') } as CSSProperties;
  return (
    <div className="grid overflow-hidden" style={style} aria-hidden="true">
      {columns.map((c, i) => (
        <span key={`h${i}`} className="flex h-12 min-w-0 items-center border-b border-kumo-hairline bg-kumo-recessed px-4">
          {!['caret', 'menu', 'actions'].includes(c) && <Bone w={c === 'num' || c === 'badge' ? 48 : 88} h={10} />}
        </span>
      ))}
      {Array.from({ length: rows }, (_, r) => columns.map((c, i) => (
        <span key={`${r}-${i}`} className="flex h-15 min-w-0 items-center border-b border-kumo-hairline px-4"><Cell kind={c} row={r} /></span>
      )))}
    </div>
  );
}

/** A list that is loading, as its card: the toolbar with the search and `filters` selects, then the table rows. */
export function TableSkeleton({ columns, rows, filters = 0, toolbar = true }: {
  columns: SkeletonColumn[]; rows?: number; filters?: number; toolbar?: boolean;
}) {
  return (
    <Surface className={`overflow-hidden rounded-xl ${FADE}`} role="status" aria-label="Loading" aria-busy="true">
      {toolbar && (
        <div className="flex flex-wrap items-center gap-2 border-b border-kumo-hairline px-4 py-3" aria-hidden="true">
          <Bone w={260} h={36} round="tile" />
          {Array.from({ length: filters }, (_, i) => <Bone key={i} w={180} h={36} round="tile" />)}
        </div>
      )}
      <TableRows columns={columns} rows={rows} />
    </Surface>
  );
}

/** A settings or details section that is loading: the head, then label and value rows; `cols` for two columns. */
export function SectionSkeleton({ rows = 4, head = true, cols }: { rows?: number; head?: boolean; cols?: boolean }) {
  return (
    <LayerCard className={FADE} role="status" aria-label="Loading" aria-busy="true">
      {head && <LayerCard.Secondary aria-hidden="true"><span className="flex flex-col gap-2"><Bone w={160} h={16} /><Bone w={280} h={10} /></span></LayerCard.Secondary>}
      <LayerCard.Primary aria-hidden="true">
        <div className={`grid gap-x-10 ${cols ? 'md:grid-cols-2' : ''}`}>
          {Array.from({ length: rows }, (_, r) => (
            <div key={r} className="flex h-11 items-center justify-between gap-6 border-t border-kumo-hairline first:border-t-0"><Bone w={LABELS[r % 5]} /><Bone w={64} /></div>
          ))}
        </div>
      </LayerCard.Primary>
    </LayerCard>
  );
}

/** The figures section while it loads: a head and a few rows. */
export function SummarySkeleton({ count = 4 }: { count?: number }) {
  return <SectionSkeleton rows={count} />;
}

/** Cards in a grid that are loading, such as plans: a title, a figure and a few lines on each. */
export function CardsSkeleton({ count = 3, height = 360 }: { count?: number; height?: number }) {
  return (
    <div className={`grid grid-cols-[repeat(auto-fill,minmax(min(100%,280px),1fr))] gap-4 ${FADE}`} role="status" aria-label="Loading" aria-busy="true">
      {Array.from({ length: count }, (_, i) => (
        <Surface className="flex flex-col gap-5 rounded-xl p-6" key={i} style={{ minHeight: height }} aria-hidden="true">
          <Bone w="40%" h={16} /><Bone w="30%" h={28} />
          <span className="flex flex-1 flex-col gap-3">{WIDTHS.map((w, j) => <Bone key={j} w={w} />)}</span>
          <Bone w="100%" h={36} round="tile" />
        </Surface>
      ))}
    </div>
  );
}

/** What is loading, as bones: a page's worth, or `compact` for the inside of a card or table. */
export function Loading({ compact = false }: { compact?: boolean }) {
  return compact
    ? <div role="status" aria-label="Loading" aria-busy="true" className={FADE}><TableRows columns={['two', 'text', 'badge']} rows={3} /></div>
    : <div role="status" aria-label="Loading" aria-busy="true" className="flex flex-col gap-6"><SectionSkeleton rows={4} /><SectionSkeleton rows={3} /></div>;
}
