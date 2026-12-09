// Every documentation page, grouped as the sidebars group them, for the home page.
const fs = require('fs');
const path = require('path');
const sidebars = require('../../sidebars.js');

module.exports = function docsIndex(context) {
  const page = (id) => {
    const source = fs.readFileSync(path.join(context.siteDir, 'docs', `${id}.md`), 'utf8');
    const front = source.split('---')[1] || '';
    const title = (front.match(/^title:\s*(.+)$/m) || [])[1] || id;
    const slug = (front.match(/^slug:\s*(.+)$/m) || [])[1];
    return { title: title.replace(/^["']|["']$/g, ''), to: `/docs${slug ? slug.trim() : `/${id}`}` };
  };
  return {
    name: 'docs-index',
    async contentLoaded({ actions }) {
      const sections = sidebars.docs.map((root) => {
        const key = root.link.slug.slice(1);
        const groups = [{ label: null, pages: [] }];
        root.items.forEach((item) => {
          if (typeof item === 'string') groups[0].pages.push(page(item));
          else groups.push({ label: item.label, pages: item.items.map(page) });
        });
        return { key, title: root.label, text: root.link.description, to: `/docs${root.link.slug}`, groups: groups.filter((g) => g.pages.length) };
      });
      actions.setGlobalData({ sections });
    },
  };
};
