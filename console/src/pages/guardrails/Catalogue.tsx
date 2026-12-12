// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Button, Drawer, Text, TextInput } from '@mantine/core';
import { Check, Search } from '../../icons';
import { useState } from 'react';
import { type Guardrails as View } from '../../api';
import { matches } from '../../ui';
import { displayName } from '../../ui/names';
import { PluginIcon } from '../../ui/PluginIcon';
import { settingLabel } from './shared';

export function Catalogue({ open, onClose, available, chain, onAdd }: {
  open: boolean; onClose: () => void; available: View['available']; chain: string[]; onAdd: (name: string) => void;
}) {
  const [search, setSearch] = useState('');
  const shown = available.filter((g) => matches(search, g.name, displayName(g.name), g.description))
    .sort((x, y) => Number(chain.includes(x.name)) - Number(chain.includes(y.name)));
  return (
    <Drawer opened={open} onClose={onClose} size="md" title={<span className="dialog-head"><span><b>Add guardrail</b><small>Joins the end of the chain</small></span></span>}>
      <div className="cat">
        <TextInput leftSection={<Search size={14} />} placeholder="Search guardrails" value={search} aria-label="Search guardrails"
          rightSection={<span className="cat-count">{shown.length}/{available.length}</span>} rightSectionWidth={56}
          onChange={(e) => setSearch(e.currentTarget.value)} />
        {shown.length === 0 ? <Text size="sm" c="dimmed" ta="center" py="xl">No matches.</Text> : (
          <ul className="cat-list">
            {shown.map((g) => {
              const added = chain.includes(g.name);
              const blocked = !g.installed || !!g.requires?.length;
              return (
                <li key={g.name} className="cat-item" data-added={added || undefined}>
                  <PluginIcon name={g.name} size={32} />
                  <div className="cat-text">
                    <b>{displayName(g.name)}</b>
                    <span>{g.description}</span>
                    {!g.installed && <code className="cat-note">needs the {g.extra} module, from the Marketplace</code>}
                    {g.installed && !!g.requires?.length && (
                      <code className="cat-note">set {g.requires.map(settingLabel).join(' and ')} in values.yaml first</code>
                    )}
                  </div>
                  {added ? <span className="gr-lock"><Check size={12} />Added</span> : (
                    <Button variant="default" size="xs" disabled={blocked} onClick={() => onAdd(g.name)}
                      aria-label={`Add ${displayName(g.name)}`}>Add</Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Drawer>
  );
}
