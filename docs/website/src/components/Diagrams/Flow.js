import React, { useEffect, useState } from 'react';
import {
  Brain, Database, EyeSlash, Fingerprint, FolderOpen, Lock, MagnifyingGlass, Path, Robot, Scroll, ShieldCheck, TreeStructure,
} from '@phosphor-icons/react';
import Logo from './Logo';
import styles from './flow.module.css';

const STEPS = [
  { node: 'agent', text: 'An agent or app sends a question with its bearer token.' },
  { node: 'gateway', text: 'If you run an AI gateway, the request passes through it. You can skip it.' },
  { node: 'identity', text: 'The token is verified with your identity provider’s keys.' },
  { node: 'policy', text: 'Grants decide which spaces this caller may read. Here an engineer: not finance.' },
  { node: 'retrieval', text: 'Only readable spaces are searched. Document ACLs narrow them further.' },
  { node: 'guardrails', text: 'Secrets are redacted and prompt injection is flagged.' },
  { node: 'audit', text: 'Results are cut to the token budget and the read is recorded.' },
  { node: 'agent', text: 'The agent gets results with their sources.' },
  { node: 'model', text: 'The agent calls its model with that context.' },
];

const NODES = [
  { id: 'model', icon: Brain, x: 2, y: 2, w: 132, title: 'Model', sub: 'your LLM' },
  { id: 'agent', icon: Robot, x: 2, y: 110, w: 132, h: 180, title: 'Agents, apps', sub: 'MCP, REST, A2A' },
  { id: 'gateway', icon: Path, x: 172, y: 110, w: 100, h: 180, title: 'AI gateway', sub: 'optional', optional: true },
  { id: 'identity', icon: Fingerprint, x: 314, y: 122, w: 146, title: 'Identity', sub: 'verify token' },
  { id: 'policy', icon: ShieldCheck, x: 480, y: 122, w: 146, title: 'Policy', sub: 'grants, ACLs, OPA' },
  { id: 'retrieval', icon: MagnifyingGlass, x: 646, y: 122, w: 146, title: 'Retrieval', sub: 'search and rank' },
  { id: 'guardrails', icon: EyeSlash, x: 646, y: 222, w: 146, title: 'Guardrails', sub: 'redact, flag' },
  { id: 'audit', icon: Scroll, x: 480, y: 222, w: 146, title: 'Budget, audit', sub: 'trim and record' },
  { id: 'sources', icon: FolderOpen, x: 480, y: 340, w: 146, title: 'Your sources', sub: 'files, GitHub' },
  { id: 'ingest', icon: TreeStructure, x: 646, y: 340, w: 146, title: 'Ingestion', sub: 'parse and embed' },
];

// Space names and grants follow the sample cx.yaml, seen by a token in the engineering group.
const SPACES = [['engineering', true], ['company', true], ['finance', false]];

const LINKS = [
  { d: 'M68 110 V58', tone: 'feed' },
  { d: 'M134 150 H172', tone: 'out' },
  { d: 'M272 150 H314', tone: 'out' },
  { d: 'M460 150 H480', tone: 'out' },
  { d: 'M626 150 H646', tone: 'out' },
  { d: 'M792 150 H854', tone: 'out' },
  { d: 'M854 250 H792', tone: 'back' },
  { d: 'M646 250 H626', tone: 'back' },
  { d: 'M480 250 H272', tone: 'back' },
  { d: 'M172 250 H134', tone: 'back' },
  { d: 'M626 368 H646', tone: 'feed' },
  { d: 'M792 368 H920 V290', tone: 'feed' },
];

const PATH = ['agent', 'gateway', 'identity', 'policy', 'retrieval', 'guardrails', 'audit'];

export default function Architecture() {
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    setPlaying(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, []);

  useEffect(() => {
    if (!playing) return undefined;
    const timer = setTimeout(() => setStep((step + 1) % STEPS.length), 2000);
    return () => clearTimeout(timer);
  }, [playing, step]);

  const active = STEPS[step].node;
  const lit = (id) => id === active;
  const scoped = step >= STEPS.findIndex((x) => x.node === 'policy') && step < STEPS.length - 2;

  return (
    <figure className={playing ? `${styles.flow} ${styles.playing}` : styles.flow}>
      <div className={styles.scroll}>
        <svg viewBox="0 0 988 398" role="img"
          aria-label="Context Gateway sits between your agents and your knowledge, optionally behind an AI gateway. A request goes from the agent through identity, policy and retrieval to the index. Results return through guardrails, then budget and audit. Your sources are ingested into spaces ahead of requests, and a caller searches only the spaces they may read.">
          <defs>
            {['out', 'back', 'feed'].map((tone) => (
              <marker key={tone} id={`flow-${tone}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8"
                markerUnits="userSpaceOnUse" orient="auto">
                <path className={styles[`${tone}Head`]} d="M0 0L8 4L0 8z" />
              </marker>
            ))}
          </defs>

          <rect className={styles.gateway} x="296" y="82" width="514" height="218" rx="10" />
          <Logo x={314} y={92} size={20} />
          <text className={styles.title} x="342" y="107">Context Gateway</text>
          <text className={styles.sub} x="296" y="70">Question goes in</text>
          <text className={styles.sub} x="296" y="320">Only allowed results come back</text>
          <text className={styles.sub} x="80" y="88">model calls</text>

          {LINKS.map((link) => (
            <path key={link.d} className={`${styles.link} ${styles[link.tone]}`} d={link.d} markerEnd={`url(#flow-${link.tone})`} />
          ))}

          {NODES.map((n) => {
            const h = n.h || 56;
            const tall = Boolean(n.h);
            const Icon = n.icon;
            const x = tall ? n.x + n.w / 2 : n.x + 42;
            const y = n.y + h / 2;
            return (
              <g key={n.id} className={lit(n.id) ? styles.lit : undefined}>
                <rect className={n.optional ? `${styles.node} ${styles.optional}` : styles.node} x={n.x} y={n.y} width={n.w} height={h} rx="8" />
                <Icon className={styles.icon} x={tall ? x - 18 : n.x + 12} y={tall ? y - 42 : y - 11}
                  size={tall ? 38 : 24} weight="duotone" aria-hidden="true" />
                <text className={tall ? `${styles.title} ${styles.middle}` : styles.title} x={x} y={tall ? y + 18 : y - 3}>{n.title}</text>
                <text className={tall ? `${styles.sub} ${styles.middle}` : styles.sub} x={x} y={tall ? y + 36 : y + 15}>{n.sub}</text>
              </g>
            );
          })}

          <rect className={active === 'retrieval' ? `${styles.node} ${styles.searched}` : styles.node}
            x="854" y="110" width="132" height="180" rx="8" />
          <Database className={styles.icon} x="866" y="124" size={24} weight="duotone" aria-hidden="true" />
          <text className={styles.title} x="896" y="140">Spaces</text>
          {SPACES.map(([name, allowed], i) => {
            const y = 164 + i * 40;
            const state = scoped ? (allowed ? styles.open : styles.locked) : undefined;
            return (
              <g key={name} className={state}>
                <rect className={styles.space} x="864" y={y} width="112" height="30" rx="6" />
                <text className={styles.sub} x="874" y={y + 19}>{name}</text>
                {scoped && !allowed && <Lock className={styles.lock} x="954" y={y + 8} size={14} weight="duotone" aria-hidden="true" />}
              </g>
            );
          })}
        </svg>
      </div>
      <ol className={styles.steps}>
        {PATH.map((key) => {
          const n = NODES.find((x) => x.id === key);
          const Icon = n.icon;
          const inside = !['agent', 'gateway'].includes(key);
          return (
            <li key={key} className={[lit(key) && styles.on, inside && styles.inside, n.optional && styles.maybe].filter(Boolean).join(' ')}>
              <Icon size={24} weight="duotone" aria-hidden="true" />
              <b>{n.title}</b>
              <span>{n.sub}</span>
              {key === 'retrieval' && (
                <div className={styles.chips}>
                  {SPACES.map(([name, allowed]) => (
                    <em key={name} className={scoped ? (allowed ? styles.yes : styles.no) : undefined}>
                      {name}{scoped && !allowed && <Lock size={12} aria-label="not readable" />}
                    </em>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <figcaption>
        <button type="button" onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</button>
        <span>{STEPS[step].text}</span>
      </figcaption>
    </figure>
  );
}
