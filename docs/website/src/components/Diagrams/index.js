import React from 'react';
import { Buildings, Code, User, Wallet } from '@phosphor-icons/react';
import Logo from './Logo';
import styles from './styles.module.css';

export { default as Architecture } from './Flow';

function Box({ x, y, w, h = 52, title, sub, tone, icon: Icon }) {
  return (
    <g>
      <rect className={`${styles.box} ${tone ? styles[tone] : ''}`} x={x} y={y} width={w} height={h} rx="8" />
      <Icon className={`${styles.icon} ${tone ? styles[tone] : ''}`} x={x + 12} y={y + h / 2 - 11} size={24} weight="duotone" aria-hidden="true" />
      <text className={styles.title} x={x + 44} y={y + h / 2 - 4}>{title}</text>
      <text className={styles.sub} x={x + 44} y={y + h / 2 + 14}>{sub}</text>
    </g>
  );
}

function Arrow({ d, id, tone }) {
  return <path className={`${styles.line} ${tone ? styles[tone] : ''}`} d={d} markerEnd={`url(#${id})`} />;
}

function Head({ id, tone }) {
  return (
    <marker id={id} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto">
      <path className={`${styles.head} ${tone ? styles[tone] : ''}`} d="M0 0L8 4L0 8z" />
    </marker>
  );
}

const CALLERS = [
  ['Engineer', 'engineering', [['engineering', true], ['company', true], ['finance', false]]],
  ['Analyst', 'finance', [['engineering', false], ['company', true], ['finance', true]]],
];

function AccessList() {
  return (
    <ul className={styles.callers}>
      {CALLERS.map(([name, group, spaces]) => (
        <li key={name}>
          <User size={24} weight="duotone" aria-hidden="true" />
          <b>{name}</b>
          <small>group: {group}</small>
          <div>
            {spaces.map(([space, allowed]) => (
              <span key={space} className={allowed ? styles.yes : styles.no}>
                {space}<span className={styles.hiddenText}>{allowed ? ' readable' : ' not readable'}</span>
              </span>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function Access() {
  return (
    <>
    <AccessList />
    <svg className={styles.svg} viewBox="0 0 520 300" role="img"
      aria-label="An engineering token reaches the engineering and company spaces. A finance token reaches the company and finance spaces.">
      <defs>
        <Head id="eng" tone="eng" />
        <Head id="fin" tone="fin" />
      </defs>
      <rect className={styles.container} x="210" y="10" width="90" height="280" rx="8" />
      <Logo x={241} y={112} size={28} />
      <text className={`${styles.title} ${styles.middle}`} x="255" y="156">Context</text>
      <text className={`${styles.title} ${styles.middle}`} x="255" y="173">Gateway</text>
      <Box icon={User} x={2} y={50} w={160} title="Engineer" sub="group: engineering" tone="eng" />
      <Box icon={User} x={2} y={198} w={160} title="Analyst" sub="group: finance" tone="fin" />
      <Box icon={Code} x={360} y={30} w={158} title="engineering" sub="space" />
      <Box icon={Buildings} x={360} y={124} w={158} title="company" sub="space, open to all" />
      <Box icon={Wallet} x={360} y={218} w={158} title="finance" sub="space" />
      <Arrow id="eng" tone="eng" d="M162 76 H210 C260 76 260 56 360 56" />
      <Arrow id="eng" tone="eng" d="M162 76 H210 C270 76 270 142 360 142" />
      <Arrow id="fin" tone="fin" d="M162 224 H210 C270 224 270 158 360 158" />
      <Arrow id="fin" tone="fin" d="M162 224 H210 C260 224 260 244 360 244" />
    </svg>
    </>
  );
}
