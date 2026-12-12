import { writeFileSync } from 'node:fs';
import * as icons from 'simple-icons';
import sharp from 'sharp';

const NAMES = {
  mcp: 'siModelcontextprotocol', github: 'siGithub', 'github-issues': 'siGithub', gitlab: 'siGitlab', confluence: 'siConfluence',
  jira: 'siJira', notion: 'siNotion', 'google-drive': 'siGoogledrive', zendesk: 'siZendesk',
  qdrant: 'siQdrant', nats: 'siNatsdotio',
  'sentence-transformers': 'siHuggingface',
};
const GRID = 12;
const SIZE = 96;
const CELL = SIZE / GRID;
const out = {};
for (const [name, key] of Object.entries(NAMES)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${SIZE}" height="${SIZE}"><rect width="24" height="24" fill="#fff"/><path fill="#000" fill-rule="evenodd" d="${icons[key].path}"/></svg>`;
  const { data } = await sharp(Buffer.from(svg)).greyscale().raw().toBuffer({ resolveWithObject: true });
  const dots = [];
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      let dark = 0;
      for (let j = 0; j < CELL; j++) for (let i = 0; i < CELL; i++) if (data[(y * CELL + j) * SIZE + x * CELL + i] < 128) dark++;
      if (dark / (CELL * CELL) >= 0.45) dots.push([x, y]);
    }
  }
  out[name] = dots;
}
writeFileSync(new URL('../src/data/brand-dots.json', import.meta.url), `${JSON.stringify(out)}\n`);
console.log(Object.entries(out).map(([k, v]) => `${k}:${v.length}`).join(' '));
