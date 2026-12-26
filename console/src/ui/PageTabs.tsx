// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
// A page's tabs: the open one lives in the address path, so a reload, the back button or a shared link opens it again.
import { Tabs } from '@cloudflare/kumo';
import { Stack } from './kit';
import { type ReactNode, useEffect, useState } from 'react';
import { parsePath, routeHref } from './context';

export interface TabItem { value: string; label: ReactNode }

const fromUrl = () => parsePath().tab ?? new URLSearchParams(window.location.search).get('tab') ?? '';

// The tab to show: the one the address names when this page has it, else the first
export function useTab(tabs: TabItem[], initial?: string): [string, (tab: string | null) => void] {
  const [asked, setAsked] = useState(fromUrl);
  useEffect(() => {
    const sync = () => setAsked(fromUrl());
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const has = (value?: string) => !!value && tabs.some((t) => t.value === value);
  const first = has(initial) ? initial! : tabs[0]?.value ?? '';
  const open = has(asked) ? asked : first;
  const choose = (tab: string | null) => {
    if (!tab || tab === open) return;
    const here = parsePath();
    window.history.replaceState(window.history.state, '', routeHref(here.page, here.id, tab === first ? undefined : tab));
    setAsked(tab);
  };
  return [open, choose];
}

// Opens a page on one of its tabs, also when that page is already showing
export function goToTab(go: (page: string, id?: string) => void, page: string, tab: string, id?: string) {
  go(page, id);
  window.history.replaceState(window.history.state, '', routeHref(page, id, tab));
  window.dispatchEvent(new PopStateEvent('popstate'));
}

// The tab strip under a page's title; arrow keys move between tabs
export function PageTabs({ id, tabs, value, onChange }: {
  id: string; tabs: TabItem[]; value: string; onChange: (tab: string | null) => void;
}) {
  // oxlint-disable-next-line jsx-a11y/control-has-associated-label
  return <Tabs variant="underline" tabs={tabs.map((t) => ({ value: t.value, label: t.label, render: <button type="button" id={`${id}-tab-${t.value}`} /> }))} value={value} onValueChange={(v: string) => onChange(v)} className="max-w-full overflow-x-auto" />;
}

// What the open tab shows, named by its tab for screen readers
export function TabPanel({ id, value, children }: { id: string; value: string; children: ReactNode }) {
  return (
    <div role="tabpanel" id={`${id}-panel-${value}`} aria-labelledby={`${id}-tab-${value}`}>
      <Stack gap={24}>{children}</Stack>
    </div>
  );
}
