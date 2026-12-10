// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  ActionIcon, Badge, Button, Card, type CSSVariablesResolver, Drawer, Input, Menu, Modal, MultiSelect, NumberInput, Paper,
  PasswordInput, Popover, SegmentedControl, Select, Switch, Table, Tabs, TagsInput, TextInput, Textarea, Tooltip, createTheme,
} from '@mantine/core';

// Hints sit under the box, so boxes side by side line up whether or not each has a hint.
const below = { inputWrapperOrder: ['label', 'input', 'description', 'error'] as ('label' | 'input' | 'description' | 'error')[] };

type Shades = [string, string, string, string, string, string, string, string, string, string];
const blue: Shades = [
  '#eef4ff', '#dbe6ff', '#bccfff', '#8eadff', '#6a8fff', '#4c74f5', '#3a5fe0', '#2e4cb8', '#233a8c', '#172660',
];
// Neutral greys with no blue cast, the ground of the whole console
const gray: Shades = [
  '#fafafa', '#f4f4f5', '#e8e8ea', '#d6d6da', '#a8a8b0', '#71717a', '#52525b', '#3a3a40', '#232327', '#0a0a0b',
];
const dark: Shades = [
  '#ededef', '#b4b4bb', '#8b8b93', '#5d5d65', '#2f2f35', '#232328', '#18181b', '#111113', '#0b0b0c', '#060607',
];
// The main action: black on light, white on dark. primaryShade picks the shade for every colour, so red, green
// and the rest keep strong shades in both schemes (9 on light as before, 6 on dark instead of a pale 0), and ink
// holds its own fills there: black at 9 with 8 for hover on light, white at 6 with 7 for hover on dark.
// Shades 1-4 are what dark mode uses for ink's outline and light text, so they stay pale.
const ink: Shades = [
  '#ffffff', '#fafafa', '#f4f4f5', '#e4e4e7', '#d4d4d8', '#a1a1aa', '#f4f4f5', '#ffffff', '#27272a', '#0a0a0b',
];

export const theme = createTheme({
  primaryColor: 'ink',
  primaryShade: { light: 9, dark: 6 },
  autoContrast: true,
  colors: { blue, gray, dark, ink },
  black: '#0a0a0b',
  fontFamily: '"Inter Variable", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  fontFamilyMonospace: '"JetBrains Mono", "SF Mono", ui-monospace, Menlo, Consolas, monospace',
  fontSizes: { xs: '12px', sm: '13px', md: '14px', lg: '16px', xl: '18px' },
  lineHeights: { xs: '1.45', sm: '1.5', md: '1.55', lg: '1.55', xl: '1.5' },
  radius: { xs: '6px', sm: '10px', md: '14px', lg: '16px', xl: '20px' },
  defaultRadius: 'sm',
  headings: {
    fontWeight: '500',
    sizes: {
      h1: { fontSize: '32px', lineHeight: '1.15' },
      h2: { fontSize: '18px', lineHeight: '1.3' },
      h3: { fontSize: '14px', lineHeight: '1.4' },
      h4: { fontSize: '14px', lineHeight: '1.4' },
    },
  },
  cursorType: 'pointer',
  focusRing: 'auto',
  components: {
    Button: Button.extend({ defaultProps: { size: 'sm', fw: 500, radius: 'xl' } }),
    ActionIcon: ActionIcon.extend({ defaultProps: { variant: 'subtle', color: 'gray', size: 'md' } }),
    Badge: Badge.extend({ defaultProps: { variant: 'light', color: 'gray', radius: 'xl', size: 'sm', tt: 'none', fw: 500 } }),
    Card: Card.extend({ defaultProps: { withBorder: true, padding: 'lg', radius: 'lg' } }),
    Paper: Paper.extend({ defaultProps: { withBorder: true, radius: 'lg' } }),
    Drawer: Drawer.extend({ defaultProps: { position: 'right', size: 'lg', overlayProps: { backgroundOpacity: 0.55, blur: 6 } } }),
    Modal: Modal.extend({ defaultProps: { centered: true, radius: 'lg', overlayProps: { backgroundOpacity: 0.55, blur: 6 } } }),
    Menu: Menu.extend({ defaultProps: { shadow: 'md', position: 'bottom-end', radius: 'md' } }),
    Popover: Popover.extend({ defaultProps: { shadow: 'md', radius: 'md' } }),
    Tooltip: Tooltip.extend({ defaultProps: { openDelay: 300, withArrow: false, fz: 'xs' } }),
    Table: Table.extend({ defaultProps: { verticalSpacing: 'sm', horizontalSpacing: 'md', highlightOnHover: true } }),
    Tabs: Tabs.extend({ defaultProps: { color: 'ink' } }),
    InputWrapper: Input.Wrapper.extend({ defaultProps: below }),
    TextInput: TextInput.extend({ defaultProps: { size: 'md', ...below } }),
    Textarea: Textarea.extend({ defaultProps: { size: 'md', ...below } }),
    PasswordInput: PasswordInput.extend({ defaultProps: { size: 'md', ...below } }),
    NumberInput: NumberInput.extend({ defaultProps: { size: 'md', ...below } }),
    TagsInput: TagsInput.extend({ defaultProps: { size: 'md', ...below } }),
    MultiSelect: MultiSelect.extend({ defaultProps: { size: 'md', ...below } }),
    Select: Select.extend({ defaultProps: { size: 'md', allowDeselect: false, checkIconPosition: 'right', ...below } }),
    Switch: Switch.extend({ defaultProps: { size: 'sm', color: 'ink' } }),
    SegmentedControl: SegmentedControl.extend({ defaultProps: { size: 'sm' } }),
  },
});

export const resolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    '--mantine-color-anchor': '#2f55d4',
    '--mantine-color-body': '#ffffff',
    '--mantine-color-default-border': gray[2],
    '--app-bg': '#f6f6f7',
    '--app-surface': '#ffffff',
    '--app-border': '#ececee',
    '--app-muted': '#6e6e78',
    '--app-title': '#0a0a0b',
  },
  dark: {
    '--mantine-color-anchor': '#9db4ff',
    '--mantine-color-body': '#0b0b0c',
    '--mantine-color-text': '#ededef',
    '--mantine-color-default-border': '#232328',
    '--app-bg': '#000000',
    '--app-surface': '#0b0b0c',
    '--app-border': '#1d1d21',
    '--app-muted': '#8b8b93',
    '--app-title': '#ffffff',
  },
});
