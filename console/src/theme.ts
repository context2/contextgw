// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  ActionIcon, Badge, Button, Card, type CSSVariablesResolver, Drawer, Input, Menu, Modal, MultiSelect, NumberInput, Paper,
  PasswordInput, Popover, SegmentedControl, Select, Switch, Table, Tabs, TagsInput, TextInput, Textarea, Tooltip, createTheme,
} from '@mantine/core';

// Hints sit under the box, so boxes side by side line up whether or not each has a hint.
const below = { inputWrapperOrder: ['label', 'input', 'description', 'error'] as ('label' | 'input' | 'description' | 'error')[] };

const lime: [string, string, string, string, string, string, string, string, string, string] = [
  '#f7fee7', '#ecfccb', '#d9f99d', '#bef264', '#a3e635', '#84cc16', '#65a30d', '#4d7c0f', '#3f6212', '#365314',
];
const zinc: typeof lime = [
  '#fafafa', '#f4f4f5', '#e4e4e7', '#d4d4d8', '#a1a1aa', '#71717a', '#52525b', '#3f3f46', '#27272a', '#18181b',
];
const dark: typeof lime = [
  '#e4e4e7', '#b4b4bb', '#8e8e96', '#63636b', '#3a3a40', '#2c2c31', '#1f1f23', '#161618', '#111113', '#0c0c0d',
];

export const theme = createTheme({
  primaryColor: 'lime',
  primaryShade: { light: 4, dark: 4 },
  autoContrast: true,
  luminanceThreshold: 0.45,
  colors: { lime, gray: zinc, dark },
  black: '#18181b',
  fontFamily: '"Inter Variable", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  fontFamilyMonospace: '"JetBrains Mono", "SF Mono", ui-monospace, Menlo, Consolas, monospace',
  fontSizes: { xs: '12px', sm: '13px', md: '14px', lg: '16px', xl: '18px' },
  lineHeights: { xs: '1.45', sm: '1.5', md: '1.55', lg: '1.55', xl: '1.5' },
  radius: { xs: '4px', sm: '6px', md: '8px', lg: '10px', xl: '14px' },
  defaultRadius: 'sm',
  headings: {
    fontWeight: '600',
    sizes: {
      h1: { fontSize: '22px', lineHeight: '1.3' },
      h2: { fontSize: '17px', lineHeight: '1.35' },
      h3: { fontSize: '15px', lineHeight: '1.4' },
      h4: { fontSize: '14px', lineHeight: '1.4' },
    },
  },
  cursorType: 'pointer',
  focusRing: 'auto',
  components: {
    Button: Button.extend({ defaultProps: { size: 'sm', fw: 500 } }),
    ActionIcon: ActionIcon.extend({ defaultProps: { variant: 'subtle', color: 'gray', size: 'md' } }),
    Badge: Badge.extend({ defaultProps: { variant: 'light', radius: 'sm', size: 'sm', tt: 'none', fw: 500 } }),
    Card: Card.extend({ defaultProps: { withBorder: true, padding: 'lg', radius: 'md' } }),
    Paper: Paper.extend({ defaultProps: { withBorder: true, radius: 'md' } }),
    Drawer: Drawer.extend({ defaultProps: { position: 'right', size: 'lg', overlayProps: { backgroundOpacity: 0.3, blur: 2 } } }),
    Modal: Modal.extend({ defaultProps: { centered: true, overlayProps: { backgroundOpacity: 0.3, blur: 2 } } }),
    Menu: Menu.extend({ defaultProps: { shadow: 'md', position: 'bottom-end', radius: 'md' } }),
    Popover: Popover.extend({ defaultProps: { shadow: 'md', radius: 'md' } }),
    Tooltip: Tooltip.extend({ defaultProps: { openDelay: 300, withArrow: false, fz: 'xs' } }),
    Table: Table.extend({ defaultProps: { verticalSpacing: 'sm', horizontalSpacing: 'md', highlightOnHover: true } }),
    Tabs: Tabs.extend({ defaultProps: { color: 'lime' } }),
    InputWrapper: Input.Wrapper.extend({ defaultProps: below }),
    TextInput: TextInput.extend({ defaultProps: { size: 'sm', ...below } }),
    Textarea: Textarea.extend({ defaultProps: { size: 'sm', ...below } }),
    PasswordInput: PasswordInput.extend({ defaultProps: below }),
    NumberInput: NumberInput.extend({ defaultProps: below }),
    TagsInput: TagsInput.extend({ defaultProps: below }),
    MultiSelect: MultiSelect.extend({ defaultProps: below }),
    Select: Select.extend({ defaultProps: { size: 'sm', allowDeselect: false, checkIconPosition: 'right', ...below } }),
    Switch: Switch.extend({ defaultProps: { size: 'sm' } }),
    SegmentedControl: SegmentedControl.extend({ defaultProps: { size: 'sm' } }),
  },
});

// Lime is a fill, not a text color: links and accents on light surfaces use the deeper shade so they stay readable.
export const resolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    '--mantine-color-anchor': lime[7],
    '--app-bg': '#fafafa',
    '--app-surface': '#ffffff',
    '--app-border': zinc[2],
    '--app-accent-text': lime[7],
    '--app-muted': zinc[5],
  },
  dark: {
    '--mantine-color-anchor': lime[4],
    '--app-bg': dark[9],
    '--app-surface': dark[7],
    '--app-border': dark[5],
    '--app-accent-text': lime[4],
    '--app-muted': dark[2],
  },
});
