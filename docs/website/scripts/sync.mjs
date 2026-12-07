// Copies the specification and changelog from the repository root, so the site never drifts from them.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(site, '..', '..');
const repo = 'https://github.com/context2';

function copy(source, target, frontMatter) {
  const text = readFileSync(join(root, source), 'utf8')
    .replace(/\]\((?!https?:|#|mailto:)([^)]+)\)/g, () => `](${repo})`)
    .replace(/https:\/\/github\.com\/context2\/cx(?!\.git)[^)\s>]*/g, repo);
  mkdirSync(dirname(join(site, target)), { recursive: true });
  writeFileSync(join(site, target), `---\n${frontMatter}\n---\n\n${text}`);
}

copy('CXI.md', 'docs/reference/specification.md', 'title: CXI specification');
copy('CHANGELOG.md', 'docs/releases.md', 'title: Releases');
