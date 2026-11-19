// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
// The console shell: Oxygen theme, header, sidebar, and the page for the selected item.
import {
  AppShell, ColorSchemeToggle, Header, OxygenTheme, OxygenUIThemeProvider, Sidebar, UserMenu,
} from '@wso2/oxygen-ui';
import { Boxes, Database, LayoutDashboard, ScrollText, Search, ShieldCheck } from '@wso2/oxygen-ui-icons-react';
import { useEffect, useState } from 'react';
import { session } from './api';
import Audit from './pages/Audit';
import Guardrails from './pages/Guardrails';
import Modules from './pages/Modules';
import Overview from './pages/Overview';
import SearchPage from './pages/Search';
import SignIn from './pages/SignIn';
import Spaces from './pages/Spaces';

const PAGES = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard, page: Overview },
  { id: 'spaces', label: 'Spaces', icon: Database, page: Spaces },
  { id: 'search', label: 'Try search', icon: Search, page: SearchPage },
  { id: 'guardrails', label: 'Guardrails', icon: ShieldCheck, page: Guardrails },
  { id: 'modules', label: 'Modules', icon: Boxes, page: Modules },
  { id: 'audit', label: 'Audit log', icon: ScrollText, page: Audit },
];

export default function App() {
  const [signedIn, setSignedIn] = useState(!!session.token());
  useEffect(() => {
    const out = () => setSignedIn(false);
    window.addEventListener('cx:signout', out);
    return () => window.removeEventListener('cx:signout', out);
  }, []);
  return (
    <OxygenUIThemeProvider theme={OxygenTheme}>
      {signedIn ? <Console /> : <SignIn onSignedIn={() => setSignedIn(true)} />}
    </OxygenUIThemeProvider>
  );
}

function Console() {
  const [collapsed, setCollapsed] = useState(false);
  const [active, setActive] = useState('overview');
  const Current = PAGES.find((p) => p.id === active)!.page;
  return (
    <AppShell>
      <AppShell.Navbar>
        <Header>
          <Header.Toggle collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
          <Header.Brand>
            <Header.BrandTitle>Context Gateway</Header.BrandTitle>
          </Header.Brand>
          <Header.Spacer />
          <Header.Actions>
            <ColorSchemeToggle />
            <UserMenu>
              <UserMenu.Trigger name="Administrator" />
              <UserMenu.Logout label="Sign out" onClick={session.signOut} />
            </UserMenu>
          </Header.Actions>
        </Header>
      </AppShell.Navbar>
      <AppShell.Sidebar>
        <Sidebar collapsed={collapsed} activeItem={active} onSelect={setActive}>
          <Sidebar.Nav>
            <Sidebar.Category>
              {PAGES.map(({ id, label, icon: Icon }) => (
                <Sidebar.Item key={id} id={id}>
                  <Sidebar.ItemIcon><Icon size={20} /></Sidebar.ItemIcon>
                  <Sidebar.ItemLabel>{label}</Sidebar.ItemLabel>
                </Sidebar.Item>
              ))}
            </Sidebar.Category>
          </Sidebar.Nav>
        </Sidebar>
      </AppShell.Sidebar>
      <AppShell.Main>
        <Current />
      </AppShell.Main>
    </AppShell>
  );
}
