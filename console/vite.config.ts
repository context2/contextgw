// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: '/console/',
  plugins: [react()],
  server: { port: 3000, proxy: { '/cx': 'http://localhost:8080' } },
});
