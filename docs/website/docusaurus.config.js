const { themes } = require('prism-react-renderer');

const repo = 'https://github.com/context2/contextgw';

/** @type {import('@docusaurus/types').Config} */
module.exports = {
  title: 'CXT2',
  titleDelimiter: '/',
  tagline: 'Permission-aware context for AI agents',
  favicon: 'img/logo.svg',
  url: 'https://cxt2.xyz',
  baseUrl: '/',
  organizationName: 'context2',
  projectName: 'cx',
  trailingSlash: false,
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'warn',
  markdown: { format: 'detect', mermaid: true, hooks: { onBrokenMarkdownLinks: 'throw' } },
  themes: [
    '@docusaurus/theme-mermaid',
    ['@easyops-cn/docusaurus-search-local', { hashed: true, indexBlog: false, docsRouteBasePath: '/docs' }],
  ],
  presets: [['classic', {
    docs: { sidebarPath: require.resolve('./sidebars.js'), editUrl: `${repo}/edit/main/docs/website/` },
    blog: false,
    theme: { customCss: require.resolve('./src/css/custom.css') },
  }]],
  themeConfig: {
    colorMode: { respectPrefersColorScheme: true },
    announcementBar: {
      id: 'release-soon',
      content: '<strong>Context Gateway is releasing soon.</strong>',
      isCloseable: true,
    },
    navbar: {
      title: 'CXT2',
      logo: { alt: 'CXT2', src: 'img/logo-light.svg', srcDark: 'img/logo-dark.svg' },
      items: [
        { type: 'docSidebar', sidebarId: 'docs', label: 'Docs', position: 'left' },
        { to: '/docs/get-started/quickstart', label: 'Quickstart', position: 'left' },
        { to: '/marketplace', label: 'Marketplace', position: 'left' },
        { to: '/connectors', label: 'Connectors', position: 'left' },
        { to: '/docs/reference/specification', label: 'Specification', position: 'left' },
        { to: '/docs/releases', label: 'Releases', position: 'right' },
        { href: repo, label: 'GitHub', position: 'right' },
      ],
    },
    footer: {
      links: [
        { title: 'Documentation', items: [
          { label: 'Introduction', to: '/docs/' },
          { label: 'Quickstart', to: '/docs/get-started/quickstart' },
          { label: 'Installation', to: '/docs/installation/overview' },
        ] },
        { title: 'Community', items: [
          { label: 'Issues', href: `${repo}/issues` },
          { label: 'Contributing', to: '/docs/developers/contributing' },
        ] },
        { title: 'More', items: [
          { label: 'GitHub', href: repo },
          { label: 'License (Apache-2.0)', href: `${repo}/blob/main/LICENSE` },
        ] },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} CXT2.`,
    },
    prism: { theme: themes.github, darkTheme: themes.dracula, additionalLanguages: ['bash', 'json', 'yaml', 'python', 'rego', 'toml'] },
  },
};
