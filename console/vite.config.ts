// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/console/',
  plugins: [react()],
  server: { port: 3000, proxy: { '/cx': 'http://localhost:8080' } },
  // React, Mantine and the rest in separate long-cached chunks, so a Mantine upgrade does not evict React (d3 stays with the Graph page)
  build: {
    chunkSizeWarningLimit: 500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'react', test: /node_modules\/(react|react-dom|scheduler)\// },
            { name: 'mantine', test: /node_modules\/@mantine\// },
            { name: 'vendor', test: /node_modules\/(?!d3-)/ },
          ],
        },
      },
    },
  },
});
