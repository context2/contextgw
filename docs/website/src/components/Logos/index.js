import React from 'react';
import useBaseUrl from '@docusaurus/useBaseUrl';
import {
  siConfluence, siDocker, siGithub, siGitlab, siJaeger, siJira, siKong, siKubernetes, siModelcontextprotocol, siNatsdotio,
  siNotion, siOpentelemetry, siPostgresql, siQdrant, siSqlite,
} from 'simple-icons';
import styles from './styles.module.css';

// Marks belong to their owners; OPA's comes from cncf/artwork, the rest from simple-icons.
const ITEMS = [
  ['MCP', siModelcontextprotocol], ['SQLite', siSqlite], ['PostgreSQL', siPostgresql], ['Qdrant', siQdrant],
  ['Open Policy Agent', 'img/logos/opa.svg'], ['Valkey'], ['NATS', siNatsdotio], ['OpenTelemetry', siOpentelemetry],
  ['Jaeger', siJaeger], ['Docker', siDocker], ['Kubernetes', siKubernetes], ['Kong', siKong], ['GitHub', siGithub],
  ['GitLab', siGitlab], ['Confluence', siConfluence], ['Jira', siJira], ['Notion', siNotion],
];

function Mark({ icon }) {
  const src = useBaseUrl(typeof icon === 'string' ? icon : '');
  if (!icon) return null;
  if (typeof icon === 'string') return <img src={src} alt="" width="22" height="22" />;
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true"><path d={icon.path} /></svg>;
}

export default function Logos() {
  return (
    <section className={styles.logos} aria-labelledby="works-with">
      <div className="container">
        <h2 id="works-with">Works with</h2>
        <ul>
          {ITEMS.map(([name, icon]) => (
            <li key={name}><Mark icon={icon} /><span>{name}</span></li>
          ))}
        </ul>
      </div>
    </section>
  );
}
