import React from 'react';
import Link from '@docusaurus/Link';
import PluginIcon from '@site/src/components/PluginIcon';
import styles from './styles.module.css';

// A grid of icon cards. Each item: { icon, title, text, to?, links?: [label, to][] }
export default function Cards({ items }) {
  return (
    <ul className={styles.grid} style={{ '--columns': items.length === 4 ? 4 : 3 }}>
      {items.map((item) => (
        <li key={item.title} className="cx-card">
          <PluginIcon name={item.icon} size={52} />
          <h3>{item.to ? <Link to={item.to} className={styles.cover}>{item.title}</Link> : item.title}</h3>
          <p>{item.text}</p>
          {item.links && <div className={styles.links}>{item.links.map(([label, to]) => <Link key={to} to={to}>{label}</Link>)}</div>}
        </li>
      ))}
    </ul>
  );
}
