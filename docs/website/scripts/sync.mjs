// Copies the specification and changelog from the repository root, so the site never drifts from them.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(site, '..', '..');
const repo = 'https://github.com/context2/contextgw/blob/main/';

function copy(source, target, frontMatter) {
  const text = readFileSync(join(root, source), 'utf8')
    .replace(/\]\((?!https?:|#|mailto:)([^)]+)\)/g, (_, path) => `](${repo}${path})`);
  mkdirSync(dirname(join(site, target)), { recursive: true });
  writeFileSync(join(site, target), `---\n${frontMatter}\n---\n\n${text}`);
}

// The console's plugin descriptions, so the plugin pages say what the console says.
const info = readFileSync(join(root, 'console/src/pages/pluginInfo.ts'), 'utf8');
const literal = info.slice(info.indexOf('= {', info.indexOf('export const PLUGIN_INFO')) + 2);
const { default: plugins } = await import(`data:text/javascript,${encodeURIComponent(`export default ${literal}`)}`);
writeFileSync(join(site, 'src/data/plugin-info.json'), `${JSON.stringify(plugins, null, 2)}\n`);

copy('CXI.md', 'docs/reference/specification.md', 'title: CXI specification');
copy('CHANGELOG.md', 'docs/releases.md', 'title: Releases');
