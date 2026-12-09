// How each connector is configured, shown on its plugin page.
export default [
  {
    name: 'Folders', icon: 'files', permissions: 'From file front matter',
    reads: 'Markdown, text, HTML and CSV files on the server. PDF and Word with the documents module.',
    yaml: `spaces:
  handbook:
    read: [group:staff]
    path: knowledge/handbook`,
  },
  {
    name: 'Uploads', icon: 'upload',
    reads: 'Files you upload in the web console, organised in folders.',
    yaml: `connectors:
  - {type: upload}`,
  },
  {
    name: 'SharePoint and OneDrive', icon: 'sharepoint', module: 'sharepoint', permissions: 'Copies file permissions',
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
    name: 'Google Drive', icon: 'google-drive', module: 'google-drive', permissions: 'Copies file permissions',
    reads: 'Files in a folder tree or a shared drive. Docs, Sheets and Slides are exported as text.',
    yaml: `connectors:
  - type: google-drive
    folder: 1AbCdEfGhIjK
    credentials: env:GOOGLE_CREDENTIALS
    groups: {"eng@acme.com": engineering}`,
  },
  {
    name: 'S3 and compatible storage', icon: 's3', module: 's3', permissions: 'Access set per prefix',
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
    name: 'GitHub', icon: 'github', module: 'github',
    reads: 'Files from a repository at a branch or tag.',
    yaml: `connectors:
  - {type: github, repo: acme/platform, token: env:GITHUB_TOKEN}`,
  },
  {
    name: 'GitHub issues', icon: 'github-issues', module: 'github',
    reads: 'Issues, pull requests and discussions with their comments. Private repositories need an access list.',
    yaml: `connectors:
  - {type: github-issues, repo: acme/platform, token: env:GITHUB_TOKEN, include: [issues, pulls, discussions]}`,
  },
  {
    name: 'GitLab', icon: 'gitlab', module: 'gitlab',
    reads: 'Files from a project on gitlab.com or your own server.',
    yaml: `connectors:
  - {type: gitlab, project: acme/platform, token: env:GITLAB_TOKEN}`,
  },
  {
    name: 'Confluence', icon: 'confluence', module: 'confluence', permissions: 'Copies read restrictions',
    reads: 'Pages from a Confluence space.',
    yaml: `connectors:
  - type: confluence
    base_url: https://acme.atlassian.net/wiki
    space_key: ENG
    user: docs-bot@acme.com
    token: env:CONFLUENCE_TOKEN`,
  },
  {
    name: 'Jira Cloud', icon: 'jira', module: 'jira',
    reads: 'Issue summary, status and description. Issues with a security level are skipped.',
    yaml: `connectors:
  - type: jira
    base_url: https://acme.atlassian.net
    project: OPS
    user: docs-bot@acme.com
    token: env:JIRA_TOKEN`,
  },
  {
    name: 'Notion', icon: 'notion', module: 'notion',
    reads: 'Every page shared with your integration.',
    yaml: `connectors:
  - {type: notion, token: env:NOTION_TOKEN}`,
  },
  {
    name: 'Slack', icon: 'slack', module: 'slack',
    reads: 'Public channels, one document per channel and day. Private channels are refused.',
    yaml: `connectors:
  - {type: slack, channels: [C0123ABCD], token: env:SLACK_TOKEN}`,
  },
  {
    name: 'Zendesk', icon: 'zendesk', module: 'zendesk', permissions: 'Maps user segments',
    reads: 'Published Help Center articles. Articles for segments you have not mapped are skipped.',
    yaml: `connectors:
  - type: zendesk
    base_url: https://acme.zendesk.com
    email: docs-bot@acme.com
    token: env:ZENDESK_TOKEN
    segments: {"Agents and admins": [group:support]}`,
  },
  {
    name: 'ServiceNow', icon: 'servicenow', module: 'servicenow', permissions: 'Maps user criteria',
    reads: 'Published Knowledge articles. Articles with criteria you have not mapped are skipped.',
    yaml: `connectors:
  - type: servicenow
    base_url: https://acme.service-now.com
    user: docs-bot
    password: env:SERVICENOW_PASSWORD
    criteria: {"IT staff": group:it}`,
  },
  {
    name: 'Websites', icon: 'sitemap', module: 'sitemap',
    reads: 'Pages listed in a sitemap, from the same host.',
    yaml: `connectors:
  - {type: sitemap, url: https://docs.acme.com/sitemap.xml}`,
  },
  {
    name: 'JSON APIs', icon: 'json', module: 'json-api',
    reads: 'Records from any JSON API, mapped to documents.',
    yaml: `connectors:
  - {type: json, name: tickets, url: https://api.acme.com/tickets, items: "$.data[*]"}`,
  },
];
