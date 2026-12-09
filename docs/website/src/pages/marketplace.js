import React, { useState } from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import PluginIcon from '@site/src/components/PluginIcon';
import { categories, plugins } from '@site/src/data/plugins';
import styles from './marketplace.module.css';

const SOURCES = [['core', 'Built in'], ['module', 'Needs a module']];

export default function Hub() {
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState([]);
  const [source, setSource] = useState([]);
  const flip = (list, set, value) => set(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);
  const text = query.trim().toLowerCase();
  const shown = plugins.filter((p) => (!picked.length || picked.includes(p.category))
    && (!source.length || source.includes(p.module ? 'module' : 'core'))
    && `${p.title} ${p.name} ${p.kind} ${p.description}`.toLowerCase().includes(text));
  const box = (label, checked, onChange, count) => (
    <label key={label}><input type="checkbox" checked={checked} onChange={onChange} /><span>{label}</span><small>{count}</small></label>
  );
  return (
    <Layout title="Marketplace" description="Every store, connector, parser, guardrail and model Context Gateway can run.">
      <header className={styles.head}>
        <div className="container">
          <h1>Marketplace</h1>
          <p>Extend Context Gateway with {plugins.length} stores, connectors, parsers, guardrails and models.</p>
          <Link to="/docs/developers/plugins">Write your own plugin</Link>
        </div>
      </header>
      <main className={`container ${styles.page}`}>
        <aside className={styles.filters} aria-label="Filters">
          <h2>Functionality</h2>
          {categories.map((c) => box(c, picked.includes(c), () => flip(picked, setPicked, c), plugins.filter((p) => p.category === c).length))}
          <h2>Availability</h2>
          {SOURCES.map(([id, label]) => box(label, source.includes(id), () => flip(source, setSource, id), plugins.filter((p) => (p.module ? 'module' : 'core') === id).length))}
        </aside>
        <section>
          <input className={styles.search} type="search" placeholder="Filter results" aria-label="Filter results" value={query} onChange={(e) => setQuery(e.target.value)} />
          <ul className={styles.grid}>
            {shown.map((p) => (
              <li key={p.slug} className="cx-card">
                <PluginIcon name={p.name} kind={p.kind} size={36} />
                <h3><Link to={`/marketplace/${p.slug}`}>{p.title}</Link></h3>
                <p>{p.description}</p>
                <span>{p.module ? `${p.module} module` : 'Built in'}</span>
              </li>
            ))}
          </ul>
          {shown.length === 0 && <p>Nothing matches those filters.</p>}
        </section>
      </main>
    </Layout>
  );
}
