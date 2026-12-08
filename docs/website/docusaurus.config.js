const { themes } = require('prism-react-renderer');

const repo = 'https://github.com/context2';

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
    docs: { sidebarPath: require.resolve('./sidebars.js') },
    blog: false,
    theme: { customCss: require.resolve('./src/css/custom.css') },
  }]],
  themeConfig: {
    colorMode: { respectPrefersColorScheme: true },
    announcementBar: {
      id: 'release-soon',
      content: `<strong><span class="bar-long">Context Gateway is releasing soon.</span><span class="bar-short">Releasing soon.</span></strong> <a href="${repo}">Follow along<span class="bar-long"> on GitHub</span> →</a>`,
      isCloseable: true,
    },
    navbar: {
      title: 'CXT2',
      logo: { alt: 'CXT2', src: 'img/logo-light.svg', srcDark: 'img/logo-dark.svg' },
      items: [
        { type: 'docSidebar', sidebarId: 'docs', label: 'Documentation', position: 'left' },
        { to: '/docs/reference/specification', label: 'Specification', position: 'left' },
        { to: '/docs/releases', label: 'Releases', position: 'left' },
        { to: '/docs/developers/contributing', label: 'Community', position: 'left' },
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
          { label: 'Issues', href: repo },
          { label: 'Contributing', to: '/docs/developers/contributing' },
        ] },
        { title: 'More', items: [
          { label: 'GitHub', href: repo },
          { label: 'License (Apache-2.0)', href: repo },
        ] },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} CXT2.`,
    },
    prism: { theme: themes.github, darkTheme: themes.dracula, additionalLanguages: ['bash', 'json', 'yaml', 'python', 'rego', 'toml'] },
  },
};
