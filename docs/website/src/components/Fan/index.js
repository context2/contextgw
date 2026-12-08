import React, { useEffect, useId, useState } from 'react';
import Link from '@docusaurus/Link';
import Beam from '@site/src/components/Beam';
import PluginIcon from '@site/src/components/PluginIcon';
import styles from './styles.module.css';

const ROW = 84;
const WIDTH = 320;

// One source fanning out to several items; the gradient runs along the line of the item in focus.
// It steps through the items on its own until the reader points at one.
export default function Fan({ source, items, label }) {
  const beam = useId().replace(/:/g, '');
  const [active, setActive] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined;
    const timer = setInterval(() => setActive((n) => (n + 1) % items.length), 2600);
    return () => clearInterval(timer);
  }, [held, items.length]);
  const height = items.length * ROW;
  const curve = (i) => `M0 ${height / 2} C ${WIDTH * 0.55} ${height / 2}, ${WIDTH * 0.5} ${i * ROW + ROW / 2}, ${WIDTH} ${i * ROW + ROW / 2}`;
  return (
    <div className={styles.fan} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}>
      <div className={styles.source}><b>{source[0]}</b><span>{source[1]}</span></div>
      <svg className={styles.lines} viewBox={`0 0 ${WIDTH} ${height}`} height={height} preserveAspectRatio="none" aria-hidden="true">
        <defs><Beam id={beam} x={WIDTH} /></defs>
        {items.map((item, i) => <path key={item.title} d={curve(i)} className={styles.line} />)}
        <path d={curve(active)} className={styles.line} style={{ stroke: `url(#${beam})` }} />
      </svg>
      <ul className={styles.items} aria-label={label}>
        {items.map((item, i) => (
          <li key={item.title}>
            <Link to={item.to} className={styles.item} data-active={i === active || undefined}
              onMouseEnter={() => setActive(i)} onFocus={() => { setActive(i); setHeld(true); }} onBlur={() => setHeld(false)}>
              <PluginIcon name={item.icon} size={44} />
              <span><b>{item.title}</b><span>{item.text}</span></span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

export const LAYERS = [
  { title: 'Identity', text: 'The token is verified', icon: 'pii-redaction', to: '/docs/core-concepts/identity-and-access' },
  { title: 'Authorization', text: 'Grants, ACLs and OPA', icon: 'grants', to: '/docs/administrator/policy' },
  { title: 'Request limits', text: 'Rates and token budgets', icon: 'shared-rate-limits', to: '/docs/administrator/limits' },
  { title: 'Content', text: 'Redact secrets, flag injection', icon: 'safety-classifier', to: '/docs/core-concepts/guardrails' },
];

export function GuardrailFan() {
  return <Fan label="Guardrail layers" source={['Request', 'Passes every layer in order']} items={LAYERS} />;
}
