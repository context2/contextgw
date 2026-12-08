import React from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import CodeBlock from '@theme/CodeBlock';
import { BracketsCurly, Folder, Globe, SlackLogo, UploadSimple } from '@phosphor-icons/react';
import { siConfluence, siGithub, siGitlab, siJira, siNotion } from 'simple-icons';
import styles from './connectors.module.css';

const brand = (icon) => function Brand() {
  return <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor" aria-hidden="true"><path d={icon.path} /></svg>;
};
const plain = (Icon) => function Plain() {
  return <Icon size={28} weight="duotone" aria-hidden="true" />;
};

const CONNECTORS = [
  {
    name: 'Folders', Mark: plain(Folder), permissions: 'From file front matter',
    reads: 'Markdown, text, HTML and CSV files on the server. PDF and Word with the documents module.',
    yaml: `spaces:
  handbook:
    read: [group:staff]
    path: knowledge/handbook`,
  },
  {
    name: 'Uploads', Mark: plain(UploadSimple),
    reads: 'Files you upload in the web console, organised in folders.',
    yaml: `connectors:
  - {type: upload}`,
  },
  {
    name: 'GitHub', Mark: brand(siGithub),
    reads: 'Files from a repository at a branch or tag.',
    yaml: `connectors:
  - {type: github, repo: acme/platform, token: env:GITHUB_TOKEN}`,
  },
  {
    name: 'GitLab', Mark: brand(siGitlab),
    reads: 'Files from a project on gitlab.com or your own server.',
    yaml: `connectors:
  - {type: gitlab, project: acme/platform, token: env:GITLAB_TOKEN}`,
  },
  {
    name: 'Confluence', Mark: brand(siConfluence), permissions: 'Copies read restrictions',
    reads: 'Pages from a Confluence space.',
    yaml: `connectors:
  - type: confluence
    base_url: https://acme.atlassian.net/wiki
    space_key: ENG
    user: docs-bot@acme.com
    token: env:CONFLUENCE_TOKEN`,
  },
  {
    name: 'Jira Cloud', Mark: brand(siJira),
    reads: 'Issue summary, status and description. Issues with a security level are skipped.',
    yaml: `connectors:
  - type: jira
    base_url: https://acme.atlassian.net
    project: OPS
    user: docs-bot@acme.com
    token: env:JIRA_TOKEN`,
  },
  {
    name: 'Notion', Mark: brand(siNotion),
    reads: 'Every page shared with your integration.',
    yaml: `connectors:
  - {type: notion, token: env:NOTION_TOKEN}`,
  },
  {
    name: 'Slack', Mark: plain(SlackLogo),
    reads: 'Public channels, one document per channel and day. Private channels are refused.',
    yaml: `connectors:
  - {type: slack, channels: [C0123ABCD], token: env:SLACK_TOKEN}`,
  },
  {
    name: 'Websites', Mark: plain(Globe),
    reads: 'Pages listed in a sitemap, from the same host.',
    yaml: `connectors:
  - {type: sitemap, url: https://docs.acme.com/sitemap.xml}`,
  },
  {
    name: 'JSON APIs', Mark: plain(BracketsCurly),
    reads: 'Records from any JSON API, mapped to documents.',
    yaml: `connectors:
  - {type: json, name: tickets, url: https://api.acme.com/tickets, items: "$.data[*]"}`,
  },
];

export default function Connectors() {
  return (
    <Layout title="Connectors" description="Sources Context Gateway can index: folders, GitHub, GitLab, Confluence, Jira, Notion, Slack, websites and JSON APIs.">
      <main className={`container ${styles.page}`}>
        <h1>Connectors</h1>
        <p className={styles.lead}>
          Connectors copy your knowledge into spaces, and spaces decide who may read it. Add one in the console or in{' '}
          <code>cx.yaml</code>.
        </p>
        <p className={styles.note}>
          Unless a card says otherwise, source permissions are not copied: everyone who can read the space can read what
          it indexes.
        </p>
        <ul className={styles.grid}>
          {CONNECTORS.map(({ name, Mark, reads, permissions, yaml }) => (
            <li key={name}>
              <div className={styles.head}>
                <Mark />
                <h2>{name}</h2>
              </div>
              <p>{reads}</p>
              {permissions && <span className={styles.badge}>{permissions}</span>}
              <details>
                <summary>Configuration</summary>
                <CodeBlock language="yaml">{yaml}</CodeBlock>
              </details>
            </li>
          ))}
        </ul>
        <p>
          Sync, webhooks and every option are in the <Link to="/docs/userguide/connectors">connector guide</Link>.
        </p>
      </main>
    </Layout>
  );
}
