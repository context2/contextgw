// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Served by cx at /console. In development, API calls go to a local `cx serve`.
export default defineConfig({
  base: '/console/',
  plugins: [react()],
  server: { port: 3000, proxy: { '/cx': 'http://localhost:8080' } },
});
