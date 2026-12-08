import React from 'react';
import Link from '@docusaurus/Link';
import Layout from '@theme/Layout';
import CodeBlock from '@theme/CodeBlock';
import { BookOpenText, BracketsCurly, Files, Folder, Globe, HardDrives, SlackLogo, UploadSimple } from '@phosphor-icons/react';
import { siConfluence, siGithub, siGitlab, siGoogledrive, siJira, siNotion, siZendesk } from 'simple-icons';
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
    name: 'SharePoint and OneDrive', module: 'sharepoint', Mark: plain(Files), permissions: 'Copies file permissions',
    reads: 'Files in a SharePoint library, a folder of it, or a OneDrive, through Microsoft Graph.',
    yaml: `connectors:
  - type: sharepoint
    tenant: acme.onmicrosoft.com
    client_id: env:GRAPH_CLIENT_ID
    client_secret: env:GRAPH_CLIENT_SECRET
    site: acme.sharepoint.com:/sites/engineering
    groups: {"Finance Team": finance}`,
  },
  {
    name: 'Google Drive', module: 'google-drive', Mark: brand(siGoogledrive), permissions: 'Copies file permissions',
    reads: 'Files in a folder tree or a shared drive. Docs, Sheets and Slides are exported as text.',
    yaml: `connectors:
  - type: google-drive
    folder: 1AbCdEfGhIjK
    credentials: env:GOOGLE_CREDENTIALS
    groups: {"eng@acme.com": engineering}`,
  },
  {
    name: 'S3 and compatible storage', module: 's3', Mark: plain(HardDrives), permissions: 'Access set per prefix',
    reads: 'Objects in Amazon S3, Cloudflare R2, MinIO or Google Cloud Storage.',
    yaml: `connectors:
  - type: s3
    bucket: acme-knowledge
    prefix: handbook/
    access_key: env:S3_ACCESS_KEY
    secret_key: env:S3_SECRET_KEY
    prefixes: {"handbook/finance/": {read: [group:finance]}}`,
  },
  {
    name: 'GitHub', module: 'github', Mark: brand(siGithub),
    reads: 'Files from a repository at a branch or tag.',
    yaml: `connectors:
  - {type: github, repo: acme/platform, token: env:GITHUB_TOKEN}`,
  },
  {
    name: 'GitHub issues', module: 'github', Mark: brand(siGithub),
    reads: 'Issues, pull requests and discussions with their comments. Private repositories need an access list.',
    yaml: `connectors:
  - {type: github-issues, repo: acme/platform, token: env:GITHUB_TOKEN, include: [issues, pulls, discussions]}`,
  },
  {
    name: 'GitLab', module: 'gitlab', Mark: brand(siGitlab),
    reads: 'Files from a project on gitlab.com or your own server.',
    yaml: `connectors:
  - {type: gitlab, project: acme/platform, token: env:GITLAB_TOKEN}`,
  },
  {
    name: 'Confluence', module: 'confluence', Mark: brand(siConfluence), permissions: 'Copies read restrictions',
    reads: 'Pages from a Confluence space.',
    yaml: `connectors:
  - type: confluence
    base_url: https://acme.atlassian.net/wiki
    space_key: ENG
    user: docs-bot@acme.com
    token: env:CONFLUENCE_TOKEN`,
  },
  {
    name: 'Jira Cloud', module: 'jira', Mark: brand(siJira),
    reads: 'Issue summary, status and description. Issues with a security level are skipped.',
    yaml: `connectors:
  - type: jira
    base_url: https://acme.atlassian.net
    project: OPS
    user: docs-bot@acme.com
    token: env:JIRA_TOKEN`,
  },
  {
    name: 'Notion', module: 'notion', Mark: brand(siNotion),
    reads: 'Every page shared with your integration.',
    yaml: `connectors:
  - {type: notion, token: env:NOTION_TOKEN}`,
  },
  {
    name: 'Slack', module: 'slack', Mark: plain(SlackLogo),
    reads: 'Public channels, one document per channel and day. Private channels are refused.',
    yaml: `connectors:
  - {type: slack, channels: [C0123ABCD], token: env:SLACK_TOKEN}`,
  },
  {
    name: 'Zendesk', module: 'zendesk', Mark: brand(siZendesk), permissions: 'Maps user segments',
    reads: 'Published Help Center articles. Articles for segments you have not mapped are skipped.',
    yaml: `connectors:
  - type: zendesk
    base_url: https://acme.zendesk.com
    email: docs-bot@acme.com
    token: env:ZENDESK_TOKEN
    segments: {"Agents and admins": [group:support]}`,
  },
  {
    name: 'ServiceNow', module: 'servicenow', Mark: plain(BookOpenText), permissions: 'Maps user criteria',
    reads: 'Published Knowledge articles. Articles with criteria you have not mapped are skipped.',
    yaml: `connectors:
  - type: servicenow
    base_url: https://acme.service-now.com
    user: docs-bot
    password: env:SERVICENOW_PASSWORD
    criteria: {"IT staff": group:it}`,
  },
  {
    name: 'Websites', module: 'sitemap', Mark: plain(Globe),
    reads: 'Pages listed in a sitemap, from the same host.',
    yaml: `connectors:
  - {type: sitemap, url: https://docs.acme.com/sitemap.xml}`,
  },
  {
    name: 'JSON APIs', module: 'json-api', Mark: plain(BracketsCurly),
    reads: 'Records from any JSON API, mapped to documents.',
    yaml: `connectors:
  - {type: json, name: tickets, url: https://api.acme.com/tickets, items: "$.data[*]"}`,
  },
];

export default function Connectors() {
  return (
    <Layout title="Connectors" description="Sources Context Gateway can index, from folders, SharePoint, Google Drive and S3 to GitHub, Confluence, Jira, Notion, Slack, Zendesk, ServiceNow, websites and JSON APIs.">
      <main className={`container ${styles.page}`}>
        <h1>Connectors</h1>
        <p className={styles.lead}>
          Connectors copy your knowledge into spaces, and spaces decide who may read it. Add one in the console or in{' '}
          <code>cx.yaml</code>.
        </p>
        <p className={styles.note}>
          Folders and uploads are built in. Every other connector is a module you install from the{' '}
          <Link to="/marketplace">marketplace</Link> when a space needs it, so the core install stays small.
        </p>
        <p className={styles.note}>
          Cards marked with permissions carry who may read each document into cx. A document whose permissions cannot be
          mapped is skipped, never made public. Other sources are readable by everyone who can read the space, unless you
          set an access list on the connector.
        </p>
        <ul className={styles.grid}>
          {CONNECTORS.map(({ name, module, Mark, reads, permissions, yaml }) => (
            <li key={name}>
              <div className={styles.head}>
                <Mark />
                <h2>{name}</h2>
              </div>
              <p>{reads}</p>
              {permissions && <span className={styles.badge}>{permissions}</span>}
              <small className={styles.note}>{module ? `Install the ${module} module` : 'Built in'}</small>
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
