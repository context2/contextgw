// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Button } from '@mantine/core';
import { Lock, Pencil } from '../icons';
import { type ReactNode, useEffect, useState } from 'react';
import { type GuardrailLayer, type Guardrails as View, useApi, session } from '../api';
import { EmptyBlock, ErrorBlock, Page, Summary, useGo } from '../ui';
import { PluginIcon } from '../ui/PluginIcon';
import { Loading } from '../ui/Loading';
import { CONTENT_DESCRIPTION, LAYER_ICONS, settingLabel } from './guardrails/shared';
import { displayName } from '../ui/names';
import ManageGuardrails from './guardrails/Manage';
import { LayerForm } from './guardrails/LayerForm';
import { ORG_PATH, type OrgGuardrails } from './guardrails/org';
import { OrgOverview } from './guardrails/OrgOverview';
import { OrgChain } from './guardrails/OrgChain';

export default function Guardrails({ id }: { id?: string }) {
  if (id === 'skills') return <MovedToSkillSecurity />;  // the old address
  if (session.saas()) return <ForOrganization id={id} />;
  return id === 'manage' || id === 'add' ? <ManageGuardrails /> : <Overview id={id} />;
}

// A customer's organization sets its own limits and chain; a gateway without organizations keeps the pages below
function ForOrganization({ id }: { id?: string }) {
  const view = useApi<OrgGuardrails>(ORG_PATH);
  const go = useGo();
  useEffect(() => { if (id === 'limits') go('limits'); }, [id, go]);  // request limits have their own page now
  if (view.error) return <Page title="Guardrails"><ErrorBlock error={view.error} onRetry={view.reload} /></Page>;
  if (!view.data) return <Page title="Guardrails"><Loading /></Page>;
  if (!view.data.enabled) return id === 'manage' || id === 'add' ? <ManageGuardrails /> : <Overview id={id} />;
  if (id === 'limits') return <Page title="Guardrails"><Loading /></Page>;
  if (id === 'chain') return <OrgChain data={view.data} onSaved={view.reload} />;
  return <OrgOverview data={view.data} />;
}

function Overview({ id }: { id?: string }) {
  const view = useApi<View>('/admin/console/guardrails');
  const go = useGo();
  const [editing, setEditing] = useState<string | null>(id?.startsWith('edit:') ? id.slice(5) : null);

  const saved = view.data?.active ?? [];
  const about = (name: string) => view.data?.available.find((g) => g.name === name)?.description || 'A custom content guardrail.';
  const layers = view.data?.layers ?? [];
  const checksOn = layers.reduce((n, l) => n + l.guardrails.filter((g) => g.on).length, 0) + saved.length;

  const target = id?.startsWith('edit:') ? id.slice(5) : id;
  useEffect(() => {
    if (view.data && target) document.getElementById(`stage-${target}`)?.scrollIntoView();
  // Scrolls once, when the data first arrives; later reloads must not move the page
  // oxlint-disable-next-line react/exhaustive-deps
  }, [!!view.data]);

  return (
    <Page title="Guardrails" description="Checks every request passes, in order."
      actions={<Button variant="default" onClick={() => go('skill-security')}>Skill Security</Button>}>
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      {!view.data ? (!view.error && <Loading />) : (
        <>
          <Summary items={[
            { label: 'Checks on', info: 'Checks running now.', value: checksOn },
            { label: 'In the Chain', info: 'Content guardrails that run on every response.', value: saved.length },
            { label: 'Layers', info: 'Stages a request passes before content is checked.', value: layers.length + 1 },
          ]} />
          <ol className="stages">
            {layers.map((layer, i) => (
              <Stage key={layer.id} id={layer.id} n={i + 1}>
                {editing === layer.id ? (
                  <LayerForm layer={layer} settings={view.data!.settings}
                    onDone={(changed) => { setEditing(null); if (changed) view.reload(); }} />
                ) : <LayerView layer={layer} onEdit={session.can('guardrails:edit') && (layer.id === 'authorization' || layer.id === 'request')
                  ? () => setEditing(layer.id) : undefined} />}
              </Stage>
            ))}
            <Stage id="content" n={layers.length + 1} last>
              <ChainView chain={saved} about={about} onManage={() => go('guardrails', 'manage')} />
            </Stage>
          </ol>
        </>
      )}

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

// The Content Chain as it runs now. It is changed on its own page.
function ChainView({ chain, about, onManage }: { chain: string[]; about: (name: string) => string; onManage: () => void }) {
  return (
    <section className="gr-card beam" aria-label="Content Chain">
      <header className="gr-head">
        <div>
          <h2>Content Chain<span>{chain.length}</span></h2>
          <p>{CONTENT_DESCRIPTION}</p>
        </div>
        {session.can('guardrails:edit') && <Button leftSection={<Pencil size={13} />} onClick={onManage}>Manage Guardrails</Button>}
      </header>
      {chain.length === 0 ? (
        <div className="gr-body">
          <EmptyBlock art="guardrails" title="No guardrails on" description="Responses leave unchecked today."
            action={session.can('guardrails:edit') ? <Button variant="default" onClick={onManage}>Manage guardrails</Button> : undefined} />
        </div>
      ) : (
        <ol className="gr-steps">
          {chain.map((name, index) => (
            <li key={name} className="gr-step">
              <span className="gr-n" aria-label={`Step ${index + 1}`}>{index + 1}</span>
              <PluginIcon name={name} size={40} />
              <div className="gr-step-text">
                <b>{displayName(name)}</b>
                <p>{about(name)}</p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function MovedToSkillSecurity() {
  const go = useGo();
  useEffect(() => { go('skill-security'); }, [go]);
  return <Page title="Guardrails"><Loading /></Page>;
}
