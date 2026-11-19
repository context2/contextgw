// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import {
  Alert, Chip, IconButton, LinearProgress, Table, TableBody, TableCell, TableHead, TableRow, Tooltip,
} from '@wso2/oxygen-ui';
import { Download } from '@wso2/oxygen-ui-icons-react';
import { useState } from 'react';
import { api, type Modules as View, useApi } from '../api';
import { Loaded, Page, Section, useNotice } from '../ui';

const GROUPS = ['providers', 'guardrails', 'models', 'extensions', 'core'];

/** Which module parts exist, which are installed and in use, and installing the optional ones. */
export default function Modules() {
  const view = useApi<View>('/admin/console/modules');
  const [installing, setInstalling] = useState<string | null>(null);
  const { notify, element } = useNotice();

  const install = async (extra: string) => {
    setInstalling(extra);
    await notify(api('/admin/console/modules/install', 'POST', { extra }), `Installed the ${extra} module`);
    setInstalling(null);
    view.reload();
  };

  return (
    <Page title="Modules" subtitle="Providers, guardrails, models and extensions: what is installed and what is in use.">
      <Loaded state={view}>
        {(v) => (
          <>
            {!v.install_enabled && (
              <Alert severity="info">
                Installing from the console is off. Set <code>console.allow_install: true</code> in cx.yaml to turn it
                on, or install on the server with <code>pip install "context-gateway[name]"</code>.
              </Alert>
            )}
            <Section title="Optional modules">
              {installing && <LinearProgress sx={{ mb: 2 }} />}
              <Table>
                <TableHead>
                  <TableRow>
                    <TableCell>Module</TableCell><TableCell>Packages</TableCell><TableCell>Status</TableCell>
                    <TableCell align="right">Actions</TableCell>
                  </TableRow>
                </TableHead>
                <TableBody>
                  {v.extras.map((x) => (
                    <TableRow key={x.name}>
                      <TableCell>{x.name}</TableCell>
                      <TableCell sx={{ color: 'text.secondary' }}>{x.packages.join(', ')}</TableCell>
                      <TableCell>
                        <Chip size="small" color={x.installed ? 'success' : 'default'}
                          label={x.installed ? 'Installed' : 'Not installed'} />
                      </TableCell>
                      <TableCell align="right">
                        {!x.installed && (
                          <Tooltip title={v.install_enabled ? 'Install' : 'Installing is off'}>
                            <span>
                              <IconButton aria-label={`Install ${x.name}`} disabled={!v.install_enabled || !!installing}
                                onClick={() => install(x.name)}>
                                <Download size={18} />
                              </IconButton>
                            </span>
                          </Tooltip>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Section>
            {GROUPS.map((group) => (
              <Section key={group} title={group[0].toUpperCase() + group.slice(1)}>
                <Table size="small">
                  <TableBody>
                    {v.modules.filter((m) => m.module === group).map((m) => (
                      <TableRow key={`${m.kind}/${m.name}`}>
                        <TableCell sx={{ width: '30%' }}>{m.name}</TableCell>
                        <TableCell sx={{ width: '25%', color: 'text.secondary' }}>{m.kind}</TableCell>
                        <TableCell>
                          {m.active && <Chip size="small" color="primary" label="In use" sx={{ mr: 1 }} />}
                          {!m.installed && <Chip size="small" variant="outlined" label={`Needs the ${m.extra} module`} />}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Section>
            ))}
          </>
        )}
      </Loaded>
      {element}
    </Page>
  );
}
