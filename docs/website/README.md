# CXT2 documentation website

The source of [cxt2.xyz](https://cxt2.xyz), the documentation site for Context Gateway (`cx`). It is built with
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
| `npm run sync` | Copy `CXI.md` and `CHANGELOG.md` from the repository root into the docs |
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
| `src/pages/` | The landing page |
| `src/css/custom.css` | Theme colours and global styles |
| `static/` | Files copied as they are, including `CNAME` and the logo |
| `scripts/sync.mjs` | Generates the specification and releases pages |

## Generated pages

`docs/reference/specification.md` and `docs/releases.md` are generated and ignored by Git. Edit `CXI.md` or
`CHANGELOG.md` at the repository root instead.

## Writing pages

- Pages are CommonMark with Docusaurus admonitions. Do not use JSX in `.md` files.
- Give every page a `title` in its front matter.
- Link between pages with relative `.md` paths.
- Put placeholders such as `<name>` inside backticks, or they are read as HTML.

## Deploy

`npm run build` writes a static site to `build/`. Publish that directory with any static host and point
`cxt2.xyz` at it. `static/CNAME` is copied into the build, which GitHub Pages uses for the custom domain.

`.github/workflows/website.yml` builds the site and publishes it to GitHub Pages on pushes to `main`. Once, in the
repository settings, set Pages to deploy from GitHub Actions, set the custom domain to `cxt2.xyz`, and point the
domain's DNS records at GitHub Pages.