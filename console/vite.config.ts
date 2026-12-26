// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { type Plugin, defineConfig, loadEnv } from 'vite';

const PLACEHOLDER = '__CONSOLE_BASE__';

// One build serves under any console.base: the page names its files from a placeholder the gateway fills in as it serves it
const consoleBase = (demo: boolean): Plugin => ({
  name: 'console-base',
  enforce: 'post',
  transformIndexHtml: (html, ctx) => (ctx.server ? html.replaceAll(PLACEHOLDER, '/') : html),
  generateBundle(_, bundle) {
    const page = bundle['index.html'];
    if (page?.type !== 'asset') return;
    const named = String(page.source).replaceAll('"./', `"${PLACEHOLDER}`);
    // the demo build is served as it is, at the root, with no gateway to fill the placeholder in
    page.source = demo ? named.replaceAll(PLACEHOLDER, '/') : named;
  },
});

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react(), tailwindcss(), consoleBase(loadEnv(mode, '.', 'VITE_').VITE_DEMO === '1')],
  server: { port: 3000, proxy: { '/cx': 'http://localhost:8080' } },
  // React, the UI library and the rest in separate long-cached chunks, so one upgrade does not evict the others (d3 stays with the Graph page)
  build: {
    chunkSizeWarningLimit: 500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules\/(react|react-dom|scheduler)\// },
            { name: 'ui', test: /node_modules\/(@cloudflare|@base-ui|@phosphor-icons)\// },
            { name: 'vendor', test: /node_modules\/(?!d3-)/ },
          ],
        },
      },
    },
  },
}));
