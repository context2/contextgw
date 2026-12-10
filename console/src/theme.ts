// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  ActionIcon, Badge, Button, Card, type CSSVariablesResolver, Drawer, Input, Menu, Modal, MultiSelect, NumberInput, Paper,
  PasswordInput, Popover, SegmentedControl, Select, Switch, Table, Tabs, TagsInput, TextInput, Textarea, Tooltip, createTheme,
} from '@mantine/core';

// Hints sit under the box, so boxes side by side line up whether or not each has a hint.
const below = { inputWrapperOrder: ['label', 'input', 'description', 'error'] as ('label' | 'input' | 'description' | 'error')[] };

type Shades = [string, string, string, string, string, string, string, string, string, string];
const blue: Shades = [
  '#eefaff', '#d6efff', '#bee2ff', '#8ac2ff', '#5993ff', '#306fff', '#0044f4', '#0030cc', '#002099', '#001466',
];
const gray: Shades = [
  '#f9fafb', '#f0f2f5', '#e0e4ea', '#cdd3dd', '#afb7c5', '#6c7489', '#52596e', '#3a3f51', '#232633', '#0d0e14',
];
const dark: Shades = [
  '#e0e4ea', '#afb7c5', '#8a92a6', '#5f677c', '#343946', '#2a2e39', '#1d2028', '#141518', '#0f1013', '#0a0b0d',
];

export const theme = createTheme({
  primaryColor: 'blue',
  primaryShade: { light: 6, dark: 5 },
  autoContrast: true,
  colors: { blue, gray, dark },
  black: '#0d0e14',
  fontFamily: '"Inter Variable", Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  fontFamilyMonospace: '"JetBrains Mono", "SF Mono", ui-monospace, Menlo, Consolas, monospace',
  fontSizes: { xs: '12px', sm: '13px', md: '14px', lg: '16px', xl: '18px' },
  lineHeights: { xs: '1.45', sm: '1.5', md: '1.55', lg: '1.55', xl: '1.5' },
  radius: { xs: '4px', sm: '8px', md: '12px', lg: '12px', xl: '12px' },
  defaultRadius: 'sm',
  headings: {
    fontWeight: '600',
    sizes: {
      h1: { fontSize: '28px', lineHeight: '1.3' },
      h2: { fontSize: '18px', lineHeight: '1.35' },
      h3: { fontSize: '14px', lineHeight: '1.4' },
      h4: { fontSize: '14px', lineHeight: '1.4' },
    },
  },
  cursorType: 'pointer',
  focusRing: 'auto',
  components: {
    Button: Button.extend({ defaultProps: { size: 'sm', fw: 600 } }),
    ActionIcon: ActionIcon.extend({ defaultProps: { variant: 'subtle', color: 'gray', size: 'md' } }),
    Badge: Badge.extend({ defaultProps: { variant: 'light', radius: 'xs', size: 'sm', tt: 'none', fw: 500 } }),
    Card: Card.extend({ defaultProps: { withBorder: true, padding: 'lg', radius: 'md' } }),
    Paper: Paper.extend({ defaultProps: { withBorder: true, radius: 'md' } }),
    Drawer: Drawer.extend({ defaultProps: { position: 'right', size: 'lg', overlayProps: { backgroundOpacity: 0.3, blur: 2 } } }),
    Modal: Modal.extend({ defaultProps: { centered: true, overlayProps: { backgroundOpacity: 0.3, blur: 2 } } }),
    Menu: Menu.extend({ defaultProps: { shadow: 'md', position: 'bottom-end', radius: 'md' } }),
    Popover: Popover.extend({ defaultProps: { shadow: 'md', radius: 'md' } }),
    Tooltip: Tooltip.extend({ defaultProps: { openDelay: 300, withArrow: false, fz: 'xs' } }),
    Table: Table.extend({ defaultProps: { verticalSpacing: 'sm', horizontalSpacing: 'md', highlightOnHover: true } }),
    Tabs: Tabs.extend({ defaultProps: { color: 'blue' } }),
    InputWrapper: Input.Wrapper.extend({ defaultProps: below }),
    TextInput: TextInput.extend({ defaultProps: { size: 'md', ...below } }),
    Textarea: Textarea.extend({ defaultProps: { size: 'md', ...below } }),
    PasswordInput: PasswordInput.extend({ defaultProps: { size: 'md', ...below } }),
    NumberInput: NumberInput.extend({ defaultProps: { size: 'md', ...below } }),
    TagsInput: TagsInput.extend({ defaultProps: { size: 'md', ...below } }),
    MultiSelect: MultiSelect.extend({ defaultProps: { size: 'md', ...below } }),
    Select: Select.extend({ defaultProps: { size: 'md', allowDeselect: false, checkIconPosition: 'right', ...below } }),
    Switch: Switch.extend({ defaultProps: { size: 'sm' } }),
    SegmentedControl: SegmentedControl.extend({ defaultProps: { size: 'sm' } }),
  },
});

export const resolver: CSSVariablesResolver = () => ({
  variables: {},
  light: {
    '--mantine-color-anchor': blue[6],
    '--app-bg': gray[0],
    '--app-surface': '#ffffff',
    '--app-border': gray[2],
    '--app-muted': gray[5],
    '--app-title': '#10245c',
  },
  dark: {
    '--mantine-color-anchor': blue[4],
    '--app-bg': dark[9],
    '--app-surface': dark[7],
    '--app-border': dark[5],
    '--app-muted': dark[2],
    '--app-title': '#ffffff',
  },
});
