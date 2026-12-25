// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono/index.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/components.css';
import './styles/screens.css';
import './styles/terminal.css';
import './styles/guardrails.css';
import './styles/controls.css';
import './styles/notices.css';
import './styles/skills.css';
import './styles/connect.css';
import createCache from '@emotion/cache';
import { OxygenUIThemeProvider as ThemeProvider } from '@wso2/oxygen-ui';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { ConsoleTheme } from './theme';
import './styles/grid.css';
import './styles/overview.css';

// The light or dark choice made before the theme change carries over
try {
  const kept = localStorage.getItem('contextgw-color-scheme');
  if (!localStorage.getItem('mui-mode') && kept) localStorage.setItem('mui-mode', kept === 'auto' ? 'system' : kept);
} catch { /* private window: the system setting */ }
const emotionCache = createCache({ key: 'css', prepend: true });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider theme={ConsoleTheme} emotionCache={emotionCache}>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
