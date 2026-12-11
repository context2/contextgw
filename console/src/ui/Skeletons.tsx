// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// Loading pictures in the shape of what is coming: rows for a list, fields for a form, bars for a chart
import { Skeleton } from '@mantine/core';
import type { ReactNode } from 'react';

const LINE = 10;
// Varied widths, so a loading list reads as text rather than a stack of equal bars
const WIDTHS = ['62%', '48%', '71%', '55%', '66%', '44%', '58%', '69%'];
const SHORT = ['34%', '26%', '40%', '30%', '22%', '36%', '28%', '38%'];

function Busy({ className, children }: { className: string; children: ReactNode }) {
  return <div className={`skel ${className}`} aria-busy="true" aria-label="Loading">{children}</div>;
}

/** A list or table: a frame of rows, each a mark, two lines and a tag on the right. */
export function SkeletonRows({ rows = 5, mark = true }: { rows?: number; mark?: boolean }) {
  return (
    <Busy className="skel-rows">
      <div className="skel-row skel-head">
        <Skeleton height={8} width="14%" radius="xl" /><Skeleton height={8} width="9%" radius="xl" ml="auto" />
      </div>
      {Array.from({ length: rows }, (_, n) => (
        <div key={n} className="skel-row">
          {mark && <Skeleton height={30} width={30} circle />}
          <div className="skel-text">
            <Skeleton height={LINE} width={WIDTHS[n % WIDTHS.length]} radius="xl" />
            <Skeleton height={8} width={SHORT[n % SHORT.length]} radius="xl" />
          </div>
          <Skeleton height={22} width={64} radius="xl" />
        </div>
      ))}
    </Busy>
  );
}

/** A settings form: sections with a title bar and labelled fields in two columns. */
export function SkeletonForm({ sections = [3, 4] }: { sections?: number[] }) {
  return (
    <Busy className="skel-form">
      {sections.map((fields, s) => (
        <section key={s} className="boxed">
          <div className="section-head skel-section-head">
            <Skeleton height={12} width={140} radius="xl" />
            <Skeleton height={8} width={260} maw="60%" radius="xl" />
          </div>
          <div className="section-body skel-fields">
            {Array.from({ length: fields }, (_, n) => (
              <div key={n} className="skel-field">
                <Skeleton height={9} width={WIDTHS[(n + s) % WIDTHS.length]} maw={180} radius="xl" />
                <Skeleton height={42} radius={10} />
                <Skeleton height={8} width={SHORT[(n + s) % SHORT.length]} radius="xl" />
              </div>
            ))}
          </div>
        </section>
      ))}
    </Busy>
  );
}

/** Label and value pairs, one rule between each, as on Settings and the detail pages. */
export function SkeletonFacts({ rows = 4 }: { rows?: number }) {
  return (
    <Busy className="skel-facts">
      {Array.from({ length: rows }, (_, n) => (
        <div key={n} className="skel-fact">
          <Skeleton height={LINE} width={90} radius="xl" />
          <Skeleton height={LINE} width={[220, 150, 280, 190, 250, 170][n % 6]} maw="100%" radius="xl" />
        </div>
      ))}
    </Busy>
  );
}

const BARS = [38, 54, 46, 70, 62, 84, 58, 66, 48, 76, 90, 64, 52, 72, 60, 44, 68, 80];

/** A bar chart over time: bars on a baseline, an axis below. */
export function SkeletonChart({ height = 240 }: { height?: number }) {
  return (
    <Busy className="skel-chart">
      <div className="skel-bars" style={{ height: height - 24 }}>
        {BARS.map((h, n) => <Skeleton key={n} height={`${h}%`} radius={4} />)}
      </div>
      <div className="skel-axis">{Array.from({ length: 4 }, (_, n) => <Skeleton key={n} height={7} width={36} radius="xl" />)}</div>
    </Busy>
  );
}

/** A feed: a round mark, a line and a smaller line, a status dot. */
export function SkeletonFeed({ rows = 5 }: { rows?: number }) {
  return (
    <Busy className="skel-feed">
      {Array.from({ length: rows }, (_, n) => (
        <div key={n} className="skel-row">
          <Skeleton height={30} width={30} circle />
          <div className="skel-text">
            <Skeleton height={LINE} width={WIDTHS[n % WIDTHS.length]} radius="xl" />
            <Skeleton height={8} width={SHORT[n % SHORT.length]} radius="xl" />
          </div>
          <Skeleton height={8} width={8} circle />
        </div>
      ))}
    </Busy>
  );
}

/** A detail page: a header card with a mark, a title and facts, then a body of text. */
export function SkeletonDetail({ lines = 6 }: { lines?: number }) {
  return (
    <Busy className="skel-detail">
      <div className="boxed skel-detail-head">
        <Skeleton height={44} width={44} radius={10} />
        <div className="skel-text">
          <Skeleton height={14} width={220} maw="70%" radius="xl" />
          <Skeleton height={8} width={140} maw="50%" radius="xl" />
        </div>
        <div className="skel-detail-facts">
          {Array.from({ length: 4 }, (_, n) => (
            <div key={n} className="skel-text">
              <Skeleton height={8} width={60} radius="xl" />
              <Skeleton height={LINE} width={[100, 80, 120, 70][n]} radius="xl" />
            </div>
          ))}
        </div>
      </div>
      <div className="boxed skel-detail-body">
        {Array.from({ length: lines }, (_, n) => <Skeleton key={n} height={LINE} width={n === lines - 1 ? '42%' : `${88 - (n % 3) * 9}%`} radius="xl" />)}
      </div>
    </Busy>
  );
}

/** A grid of cards, as on the guardrail and catalogue pages. */
export function SkeletonCards({ count = 4 }: { count?: number }) {
  return (
    <Busy className="skel-cards">
      {Array.from({ length: count }, (_, n) => (
        <div key={n} className="boxed skel-card">
          <div className="skel-card-top">
            <Skeleton height={36} width={36} radius={10} />
            <div className="skel-text">
              <Skeleton height={LINE} width={WIDTHS[n % WIDTHS.length]} radius="xl" />
              <Skeleton height={8} width={SHORT[n % SHORT.length]} radius="xl" />
            </div>
          </div>
          <Skeleton height={8} width="92%" radius="xl" />
          <Skeleton height={8} width="74%" radius="xl" />
          <div className="skel-card-foot"><Skeleton height={28} width={88} radius="xl" /><Skeleton height={18} width={34} radius="xl" /></div>
        </div>
      ))}
    </Busy>
  );
}

/** An access check: caller, space and document joined by their gates. */
export function SkeletonPath() {
  const node = (n: number) => (
    <div className="path-node skel-text" style={{ flex: 'none', width: 180 }}>
      <Skeleton height={LINE} width={[110, 90, 130][n]} radius="xl" /><Skeleton height={8} width={70} radius="xl" />
    </div>
  );
  return (
    <Busy className="boxed skel-detail-body">
      <div className="skel-row" style={{ justifyContent: 'space-between' }}>
        <Skeleton height={LINE} width={280} maw="60%" radius="xl" /><Skeleton height={22} width={84} radius="xl" />
      </div>
      <div className="skel-path">{node(0)}<i />{node(1)}<i />{node(2)}</div>
    </Busy>
  );
}

/** Search results: cards with a title, a source and a few lines of passage. */
export function SkeletonResults({ count = 3 }: { count?: number }) {
  return (
    <Busy className="skel-form">
      {Array.from({ length: count }, (_, n) => (
        <div key={n} className="boxed skel-detail-body">
          <div className="skel-row">
            <Skeleton height={12} width={WIDTHS[n % WIDTHS.length]} maw={360} radius="xl" />
            <Skeleton height={20} width={56} radius="xl" ml="auto" />
          </div>
          <Skeleton height={8} width={180} maw="40%" radius="xl" />
          <Skeleton height={LINE} width="94%" radius="xl" />
          <Skeleton height={LINE} width={`${70 + (n % 3) * 8}%`} radius="xl" />
        </div>
      ))}
    </Busy>
  );
}

// Node places for the graph, in percent of the panel
const NODES: [number, number, number][] = [[50, 46, 22], [30, 30, 14], [68, 26, 14], [24, 64, 12], [72, 66, 14], [46, 78, 10], [86, 44, 10], [12, 42, 10]];

/** The knowledge graph: its dotted panel with a few nodes in place. */
export function SkeletonGraph() {
  return (
    <Busy className="net skel-net">
      {NODES.map(([x, y, r], n) => (
        <Skeleton key={n} circle height={r * 2} width={r * 2} style={{ position: 'absolute', left: `${x}%`, top: `${y}%`, translate: '-50% -50%' }} />
      ))}
    </Busy>
  );
}

/** The Spaces cards: a mark and name, two lines of description, the document count, and the two footer actions. */
export function SkeletonSpaceCards({ count = 6 }: { count?: number }) {
  return (
    <Busy className="cards">
      {Array.from({ length: count }, (_, n) => (
        <div key={n} className="card">
          <div className="card-body">
            <div className="skel-card-top">
              <Skeleton height={44} width={44} circle />
              <div className="skel-text">
                <Skeleton height={12} width={WIDTHS[n % WIDTHS.length]} radius="xl" />
                <Skeleton height={8} width={SHORT[n % SHORT.length]} radius="xl" />
              </div>
            </div>
            <div className="skel-text" style={{ minHeight: 44, flex: 'none' }}>
              <Skeleton height={8} width="94%" radius="xl" />
              <Skeleton height={8} width={`${60 + (n % 3) * 10}%`} radius="xl" />
            </div>
            <div className="skel-row" style={{ justifyContent: 'space-between' }}>
              <Skeleton height={14} width={110} radius="xl" /><Skeleton height={8} width={90} radius="xl" />
            </div>
          </div>
          <div className="card-foot skel-card-foot-split"><span><Skeleton height={10} width={52} radius="xl" /></span><span><Skeleton height={10} width={70} radius="xl" /></span></div>
        </div>
      ))}
    </Busy>
  );
}

/** The Agents cards: a mark and name with the quota ring, then three figures. */
export function SkeletonAgentCards({ count = 6 }: { count?: number }) {
  return (
    <Busy className="cards">
      {Array.from({ length: count }, (_, n) => (
        <div key={n} className="card">
          <div className="card-body">
            <div className="skel-row" style={{ justifyContent: 'space-between' }}>
              <div className="skel-row" style={{ flex: 1, minWidth: 0 }}>
                <Skeleton height={44} width={44} circle />
                <Skeleton height={12} width={WIDTHS[n % WIDTHS.length]} maw={160} radius="xl" />
              </div>
              <Skeleton height={52} width={52} circle />
            </div>
            <div className="skel-row" style={{ gap: 24 }}>
              {[0, 1, 2].map((i) => (
                <div key={i} className="skel-text" style={{ flex: 'none' }}>
                  <Skeleton height={16} width={36} radius="xl" /><Skeleton height={8} width={[78, 56, 34][i]} radius="xl" />
                </div>
              ))}
            </div>
          </div>
        </div>
      ))}
    </Busy>
  );
}

/** The Tables workbench: the tree of tables on the left, the editor and its empty result on the right. */
export function SkeletonWorkbench() {
  return (
    <Busy className="wb skel-wb">
      <div className="wb-side">
        <div className="skel-row" style={{ justifyContent: 'space-between' }}><Skeleton height={8} width={56} /><Skeleton height={14} width={22} /></div>
        {[0, 1, 2, 3].map((n) => <Skeleton key={n} height={LINE} width={n === 0 ? '84%' : `${46 + n * 8}%`} ml={n === 0 ? 0 : 18} />)}
      </div>
      <div className="wb-main">
        <div className="wb-bar"><Skeleton height={26} width={84} /><Skeleton height={8} width={150} /></div>
        <div className="skel-text" style={{ padding: 16, flex: 'none' }}>
          <Skeleton height={LINE} width="62%" /><Skeleton height={LINE} width="44%" /><Skeleton height={LINE} width="52%" />
        </div>
        <div style={{ padding: '0 16px 16px' }}><Skeleton height={26} width={64} /></div>
      </div>
    </Busy>
  );
}
