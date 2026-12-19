const { themes } = require('prism-react-renderer');

const repo = 'https://github.com/context2/contextgw';

/** @type {import('@docusaurus/types').Config} */
module.exports = {
  title: 'Context Gateway',
  titleDelimiter: '/',
  tagline: 'Permission-aware context for AI agents',
  favicon: 'img/logo.svg',
  url: 'https://contextgw.cxt2.xyz',
  baseUrl: '/',
  organizationName: 'context2',
  projectName: 'contextgw',
  trailingSlash: false,
  onBrokenLinks: 'throw',
  onBrokenAnchors: 'warn',
  markdown: { format: 'detect', mermaid: true, hooks: { onBrokenMarkdownLinks: 'throw' } },
  plugins: [require.resolve('./src/plugins/plugin-pages.js'), require.resolve('./src/plugins/docs-index.js')],
  themes: [
    '@docusaurus/theme-mermaid',
    ['@easyops-cn/docusaurus-search-local', { hashed: true, indexBlog: false, docsRouteBasePath: '/docs', searchBarPosition: 'left' }],
  ],
  presets: [['classic', {
    docs: { sidebarPath: require.resolve('./sidebars.js'), editUrl: `${repo}/edit/main/docs/website/` },
    blog: false,
    theme: { customCss: require.resolve('./src/css/custom.css') },
  }]],
  themeConfig: {
    colorMode: { respectPrefersColorScheme: true },
    docs: { sidebar: { autoCollapseCategories: true, hideable: true } },
    navbar: {
      title: 'Context Gateway',
      logo: { alt: 'Context Gateway', src: 'img/logo-light.svg', srcDark: 'img/logo-dark.svg' },
      items: [
        { to: '/docs/get-started/quickstart', label: 'Quickstart', position: 'right' },
        { to: '/docs/', label: 'Docs', position: 'right', activeBaseRegex: '^/docs(?!/reference|/get-started/quickstart)' },
        { to: '/docs/reference', label: 'Reference', position: 'right' },
        { to: '/marketplace', label: 'Marketplace', position: 'right' },
        { href: repo, label: 'GitHub', position: 'right' },
      ],
    },
    footer: {
      links: [
        { title: 'Learn', items: [
          { label: 'Quickstart', to: '/docs/get-started/quickstart' },
          { label: 'Concepts', to: '/docs/concepts' },
          { label: 'Guides', to: '/docs/guides' },
        ] },
        { title: 'Run it', items: [
          { label: 'Install', to: '/docs/installation/overview' },
          { label: 'Operate', to: '/docs/operate' },
          { label: 'Reference', to: '/docs/reference' },
        ] },
        { title: 'Project', items: [
          { label: 'GitHub', href: repo },
          { label: 'Issues', href: `${repo}/issues` },
          { label: 'License', href: `${repo}/blob/main/LICENSE` },
        ] },
      ],
      copyright: `Copyright © ${new Date().getFullYear()} CXT2.`,
    },
    prism: { theme: themes.github, darkTheme: themes.dracula, additionalLanguages: ['bash', 'json', 'yaml', 'python', 'rego', 'toml'] },
  },
};
