import React, { useState } from 'react';
import Link from '@docusaurus/Link';
import styles from './styles.module.css';

export default function Terminal({ name, note, lines, to }) {
  const [copied, setCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(lines.join('\n')).then(() => {
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  });
  return (
    <div className={styles.card}>
      <div className={styles.bar}><i /><i /><i /><span>{name}</span><button type="button" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button></div>
      <pre className={styles.body}>
        <span className={styles.note}># {note}</span>
        {'\n\n'}
        {lines.map((line) => <React.Fragment key={line}><b>$</b> {line}{'\n'}</React.Fragment>)}
      </pre>
      <Link className={styles.foot} to={to}>View docs<span aria-hidden="true">→</span></Link>
    </div>
  );
}
