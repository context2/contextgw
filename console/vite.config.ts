// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/console/',
  plugins: [react()],
  server: { port: 3000, proxy: { '/cx': 'http://localhost:8080' } },
  // shared libraries in one long-cached chunk (d3 stays with the Graph page); React and Mantine alone are ~570 kB
  build: {
    chunkSizeWarningLimit: 700,
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'vendor', test: /node_modules\/(?!d3-)/ }] } } },
  },
});
