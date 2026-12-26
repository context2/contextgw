// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles/app.css';

const KEY = 'contextgw-color-scheme';

// The light or dark choice made before this version carries over; without one the system setting decides
const chosen = () => {
  try { return localStorage.getItem(KEY); } catch { return null; }
};
const apply = () => {
  const kept = chosen();
  const dark = kept === 'dark' || ((kept === null || kept === 'auto' || kept === 'system') && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-mode', dark ? 'dark' : 'light');
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
};
apply();
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', apply);
window.addEventListener('contextgw:scheme', apply);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
