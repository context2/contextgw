// A page for every plugin at /marketplace/<kind>-<name>.
const path = require('path');
const { plugins } = require('../data/plugins');

module.exports = function pluginPages(context) {
  return {
    name: 'plugin-pages',
    async contentLoaded({ actions }) {
      const info = require(path.join(context.siteDir, 'src/data/plugin-info.json'));
      await Promise.all(plugins.map(async (plugin) => {
        const data = await actions.createData(`${plugin.slug}.json`, JSON.stringify({ ...plugin, ...info[`${plugin.kind}/${plugin.name}`] }));
        actions.addRoute({ path: `${context.baseUrl}marketplace/${plugin.slug}`, component: '@site/src/components/PluginPage', modules: { plugin: data }, exact: true });
      }));
    },
  };
};
