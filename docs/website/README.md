# CXT2 documentation website

The source of [contextgw.cxt2.xyz](https://contextgw.cxt2.xyz), the documentation site for Context Gateway. It is built with
Docusaurus 3.

## Requirements

- Node.js 20 or newer
- npm

## Run locally

```bash
cd docs/website
npm ci
npm start          # copies the generated pages, then serves with live reload
```

Search is built from the production output, so test it with `npm run build && npm run serve`.

## Commands

| Command | What it does |
|---|---|
| `npm run sync` | Copy `CXI.md` and `CHANGELOG.md` into the docs, and the console's plugin descriptions into `src/data/plugin-info.json` |
| `npm start` | Sync, then start the development server |
| `npm run build` | Sync, then build the static site into `build/` |
| `npm run serve` | Serve the contents of `build/` |
| `npm run clear` | Remove the Docusaurus caches |

A broken link or broken Markdown link fails the build. A broken anchor only warns.

## Layout

| Path | Contents |
|---|---|
| `docs/` | Documentation pages |
| `sidebars.js` | The sidebar; add every new page here |
| `docusaurus.config.js` | Site settings, navbar and footer |
| `src/pages/` | The landing page and the Marketplace |
| `src/components/`, `src/plugins/` | Page components, and the plugins that build the Marketplace pages and the home page's topic list |
| `src/data/` | The Marketplace catalog; `catalog.json` is written by `scripts/catalog.py`, `plugin-info.json` by sync |
| `src/css/custom.css` | Theme colours and global styles |
| `static/` | Files copied as they are, such as the logo |
| `scripts/sync.mjs` | Generates the specification and releases pages |

## Generated pages

`docs/reference/specification.md`, `docs/releases.md` and `src/data/plugin-info.json` are generated and ignored by Git. Edit `CXI.md` or
`CHANGELOG.md` at the repository root instead.

## Writing pages

- Pages are CommonMark with Docusaurus admonitions. Do not use JSX in `.md` files.
- Give every page a `title` in its front matter.
- Link between pages with relative `.md` paths.
- Put placeholders such as `<name>` inside backticks, or they are read as HTML.

## Deploy

Vercel builds the site from `docs/website` with `npm run build` and publishes `build/`. Pushes to `main` deploy to
[contextgw.cxt2.xyz](https://contextgw.cxt2.xyz).
