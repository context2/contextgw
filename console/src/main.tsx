// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import '@fontsource-variable/inter';
import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import './styles.css';
import { MantineProvider, localStorageColorSchemeManager } from '@mantine/core';
import { Notifications } from '@mantine/notifications';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { resolver, theme } from './theme';

const colorSchemeManager = localStorageColorSchemeManager({ key: 'cx-color-scheme' });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MantineProvider theme={theme} cssVariablesResolver={resolver} defaultColorScheme="auto"
      colorSchemeManager={colorSchemeManager}>
      <Notifications position="top-right" limit={4} zIndex={1000} />
      <App />
    </MantineProvider>
  </StrictMode>,
);
