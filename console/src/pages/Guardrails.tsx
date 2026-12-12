// Copyright 2026 CXT2. SPDX-License-Identifier: Apache-2.0
import { Badge, Button, Grid, Stack } from '@mantine/core';
import { Lock, Pencil } from '../icons';
import { type ReactNode, useEffect, useState } from 'react';
import { type GuardrailLayer, type GuardrailTemplate, type Guardrails as View, useApi } from '../api';
import { ErrorBlock, Page, Summary } from '../ui';
import { PluginIcon } from '../ui/PluginIcon';
import { Loading } from '../ui/Loading';
import { LAYER_ICONS, settingLabel } from './guardrails/shared';
import { Catalogue } from './guardrails/Catalogue';
import { ContentChain } from './guardrails/ContentChain';
import { LayerForm } from './guardrails/LayerForm';
import { TemplateMenu, Preview } from './guardrails/Templates';
import { TryPanel } from './guardrails/TryPanel';

export default function Guardrails({ id }: { id?: string }) {
  const view = useApi<View>('/admin/console/guardrails');
  const [editing, setEditing] = useState<string | null>(id?.startsWith('edit:') ? id.slice(5) : null);
  const [adding, setAdding] = useState(id === 'add');
  const [trying, setTrying] = useState<GuardrailTemplate | null>(null);

  const saved = view.data?.active ?? [];
  const [chain, setChain] = useState<string[]>([]);
  useEffect(() => setChain(view.data?.active ?? []), [view.data]);
  const dirty = JSON.stringify(chain) !== JSON.stringify(saved);
  const about = (name: string) => view.data?.available.find((g) => g.name === name)?.description || 'A custom content guardrail.';
  const layers = view.data?.layers ?? [];
  const checksOn = layers.reduce((n, l) => n + l.guardrails.filter((g) => g.on).length, 0) + saved.length;

  const target = id?.startsWith('edit:') ? id.slice(5) : id === 'add' ? 'content' : id;
  useEffect(() => {
    if (view.data && target) document.getElementById(`stage-${target}`)?.scrollIntoView();
  // Scrolls once, when the data first arrives; later reloads must not move the page
  // oxlint-disable-next-line react/exhaustive-deps
  }, [!!view.data]);

  return (
    <Page title="Guardrails" description="Every request passes these layers in order. A check that cannot run denies the request.">
      {view.error && <ErrorBlock error={view.error} />}
      {!view.data ? (!view.error && <Loading />) : (
        <>
          <Summary items={[
            { label: 'Checks on', info: 'Guardrails running now, across every layer and the content chain.', value: checksOn },
            { label: 'In the chain', info: 'Content guardrails that run on every response.', value: saved.length },
            { label: 'Layers', info: 'Stages a request passes before content is checked.', value: layers.length + 1 },
          ]} />
          <ol className="stages">
            {layers.map((layer, i) => (
              <Stage key={layer.id} id={layer.id} n={i + 1}>
                {editing === layer.id ? (
                  <LayerForm layer={layer} settings={view.data!.settings}
                    onDone={(changed) => { setEditing(null); if (changed) view.reload(); }} />
                ) : <LayerView layer={layer} onEdit={layer.id === 'authorization' || layer.id === 'request'
                  ? () => setEditing(layer.id) : undefined} />}
              </Stage>
            ))}
            <Stage id="content" n={layers.length + 1} last>
              <Stack gap="md">
                {trying && <Preview template={trying} saved={saved} onApplied={() => { setTrying(null); view.reload(); }} onClose={() => setTrying(null)} />}
                <Grid gap="xl" align="flex-start">
                  <Grid.Col span={{ base: 12, lg: 7 }}>
                    <ContentChain chain={chain} setChain={setChain} saved={saved} dirty={dirty} about={about}
                      onAdd={() => setAdding(true)} onSaved={view.reload}
                      templates={<TemplateMenu templates={view.data.templates ?? []} saved={saved} onTry={setTrying} onChanged={view.reload} />} />
                  </Grid.Col>
                  <Grid.Col span={{ base: 12, lg: 5 }} style={{ position: 'sticky', top: 16 }}>
                    <TryPanel chainSaved={saved.length} dirty={dirty} trying={trying} onStopTrying={() => setTrying(null)} />
                  </Grid.Col>
                </Grid>
              </Stack>
            </Stage>
          </ol>
        </>
      )}

      <Catalogue open={adding} onClose={() => setAdding(false)} available={view.data?.available ?? []} chain={chain}
        onAdd={(name) => setChain([...chain, name])} />
    </Page>
  );
}

// One step of the request's path: a numbered marker on a line, then the step's card
function Stage({ id, n, last, children }: { id: string; n: number; last?: boolean; children: ReactNode }) {
  return (
    <li className="stage" id={`stage-${id}`} data-last={last || undefined}>
      <span className="stage-rail" aria-hidden="true"><i>{String(n).padStart(2, '0')}</i></span>
      <div className="stage-body">{children}</div>
    </li>
  );
}

function LayerView({ layer, onEdit }: { layer: GuardrailLayer; onEdit?: () => void }) {
  return (
    <section className="gr-card beam" aria-label={layer.title}>
      <header className="gr-head">
        <div>
          <h2>{layer.title}</h2>
          <p>{layer.description}</p>
        </div>
        {onEdit && <Button variant="default" leftSection={<Pencil size={13} />} onClick={onEdit}>Edit settings</Button>}
      </header>
      <ul className="gr-list">
        {layer.guardrails.map((g) => (
          <li key={g.name} className="gr-row" data-off={!g.on || undefined}>
            <PluginIcon name={LAYER_ICONS[layer.id] ?? 'chip'} size={36} />
            <div style={{ minWidth: 0 }}>
              <b>{g.title}</b>
              <p>{g.description}</p>
              {Object.keys(g.settings).length > 0 && (
                <dl className="gr-facts">
                  {Object.entries(g.settings).map(([key, value]) => (
                    <div key={key} className="gr-fact" title={value}>
                      <dt>{settingLabel(key)}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
            {g.always ? <Badge color="gray" variant="light" leftSection={<Lock size={11} />}>Always on</Badge>
              : <Badge color={g.on ? 'green' : 'gray'} variant="light">{g.on ? 'On' : 'Off'}</Badge>}
          </li>
        ))}
      </ul>
    </section>
  );
}
