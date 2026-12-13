import React, { useState } from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import CodeBlock from '@theme/CodeBlock';
import PluginIcon from '@site/src/components/PluginIcon';
import connectors from '@site/src/data/connectors';
import styles from './styles.module.css';

// A connector's settings as the Add connector form asks for them: required ones first, then the optional ones, commented out
function formYaml({ name, form }) {
  const line = (f) => `    ${f.key}: ${f.kind === 'secret' ? `env:${f.key.toUpperCase()}` : f.placeholder || (f.kind === 'flag' ? 'true' : f.kind === 'list' ? '[]' : '...')}`;
  const required = form.fields.filter((f) => !f.optional).map(line);
  const optional = form.fields.filter((f) => f.optional).map((f) => `#${line(f).slice(1)}`);
  return ['connectors:', `  - type: ${name}`, ...required, ...optional].join('\n');
}

export default function PluginPage({ plugin }) {
  const connector = plugin.kind === 'connector' ? connectors.find((c) => c.icon === plugin.name) : null;
  const setup = connector ? connector.yaml : plugin.form ? formYaml(plugin) : plugin.setup;
  const tabs = ['Overview', ...(setup ? ['Configuration'] : []), ...(plugin.module ? ['Install'] : [])];
  const [tab, setTab] = useState('Overview');
  const facts = [
    ['Type', plugin.kindTitle], ['Category', plugin.category], ['Ships with', plugin.module ? `${plugin.module} module` : 'Core'],
    ...(connector?.permissions ? [['Permissions', connector.permissions]] : []),
  ];
  return (
    <Layout title={plugin.title} description={plugin.description}>
      <main className={`container ${styles.page}`}>
        <div>
          <nav className={styles.crumbs} aria-label="Breadcrumb"><Link to="/">Home</Link> / <Link to="/marketplace">Marketplace</Link></nav>
          <div className={styles.head}><PluginIcon name={plugin.name} kind={plugin.kind} size={48} /><h1>{plugin.title}</h1></div>
          <div className={styles.tabs} role="tablist">
            {tabs.map((t) => <button key={t} type="button" role="tab" aria-selected={t === tab} onClick={() => setTab(t)}>{t}</button>)}
          </div>
          {tab === 'Overview' && (
            <>
              <p className={styles.lead}>{plugin.summary || plugin.description}</p>
              {plugin.about && <><h2>What it does</h2><p>{plugin.about}</p></>}
              {connector && <><h2>What it reads</h2><p>{connector.reads}</p></>}
              {!connector && plugin.form && <><h2>What it reads</h2><p>{plugin.form.description}</p></>}
              {plugin.bestFor && <><h2>Best for</h2><p>{plugin.bestFor}</p></>}
            </>
          )}
          {tab === 'Configuration' && <><p>Set it in <code>values.yaml</code>:</p><CodeBlock language="yaml">{setup}</CodeBlock></>}
          {tab === 'Install' && (
            <>
              <p>This plugin ships in the <code>{plugin.module}</code> module.</p>
              <CodeBlock language="bash">{`cx module install ${plugin.module}`}</CodeBlock>
              <p>Console installs are off by default. See <Link to="/docs/installation/optional-modules">optional modules</Link>.</p>
            </>
          )}
        </div>
        <aside className={styles.side}>
          <h3>Related documentation</h3>
          <Link className={styles.tag} to={plugin.docs[1]}>{plugin.docs[0]}</Link>
          <dl>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </aside>
      </main>
    </Layout>
  );
}
