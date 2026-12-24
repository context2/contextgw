// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono/index.css';
import '@mantine/core/styles.css';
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
import { MantineProvider, localStorageColorSchemeManager } from '@mantine/core';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { resolver, theme } from './theme';

const colorSchemeManager = localStorageColorSchemeManager({ key: 'contextgw-color-scheme' });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MantineProvider theme={theme} cssVariablesResolver={resolver} defaultColorScheme="auto"
      colorSchemeManager={colorSchemeManager}>
      <App />
    </MantineProvider>
  </StrictMode>,
);
