// Copyright 2026 CXT2. SPDX-License-Identifier: LicenseRef-CXT2-Proprietary
import { Badge, Box, Button } from '../ui/kit';
import { Pencil } from '../icons';
import { type ReactNode, useEffect, useState } from 'react';
import { type GuardrailLayer, type Guardrails as View, useApi, session } from '../api';
import { EmptyBlock, ErrorBlock, Page, Section, Summary, useGo } from '../ui';
import { CheckList, CheckRow, StageTitle } from '../ui/CheckRows';
import { PluginIcon } from '../ui/PluginIcon';
import { Loading } from '../ui/Loading';
import { PageTabs, type TabItem, useTab } from '../ui/PageTabs';
import { CONTENT_DESCRIPTION, LAYER_ICONS, settingLabel } from './guardrails/shared';
import { displayName } from '../ui/names';
import ManageGuardrails from './guardrails/Manage';
import { LimitsPage, type Usage } from './Limits';
import { LayerForm } from './guardrails/LayerForm';
import { ORG_PATH, type OrgGuardrails } from './guardrails/org';
import { OrgOverview } from './guardrails/OrgOverview';
import { OrgChain } from './guardrails/OrgChain';

const BASE_TABS: TabItem[] = [{ value: 'overview', label: 'Overview' }, { value: 'chain', label: 'Content Chain' }];
const LIMIT_TABS: TabItem[] = [{ value: 'limits', label: 'Request Limits' }];
const USAGE_TAB: TabItem = { value: 'usage', label: 'Usage' };
const TABS_ID = 'guardrails-tabs';
const CHAIN_IDS = ['manage', 'add', 'chain'];

export default function Guardrails({ id }: { id?: string }) {
  if (id === 'skills') return <MovedToSkillSecurity />;  // the old address
  return session.saas() ? <ForOrganization id={id} /> : <Standalone id={id} />;
}

function Standalone({ id }: { id?: string }) {
  const [tab, setTab] = useTab(BASE_TABS, CHAIN_IDS.includes(id ?? '') ? 'chain' : 'overview');
  const tabs = <PageTabs id={TABS_ID} tabs={BASE_TABS} value={tab} onChange={setTab} />;
  return tab === 'chain' ? <ManageGuardrails tabs={tabs} /> : <Overview id={id} tabs={tabs} openChain={() => setTab('chain')} />;
}

// A customer's organization sets its own limits and chain; a gateway without organizations keeps the pages below
function ForOrganization({ id }: { id?: string }) {
  const view = useApi<OrgGuardrails>(ORG_PATH);
  const usage = useApi<Usage>('/admin/console/usage');
  const hasLimits = !!view.data?.enabled && session.can('guardrails:view');
  const list = hasLimits ? [...BASE_TABS, ...LIMIT_TABS, ...(usage.data?.stats.length ? [USAGE_TAB] : [])] : BASE_TABS;
  const initial = CHAIN_IDS.includes(id ?? '') ? 'chain' : id === 'limits' ? 'limits' : 'overview';
  const [tab, setTab] = useTab(list, initial);
  const tabs = <PageTabs id={TABS_ID} tabs={list} value={tab} onChange={setTab} />;
  const openChain = () => setTab('chain');
  if (view.error) return <Page title="Guardrails" tabs={tabs}><ErrorBlock error={view.error} onRetry={view.reload} /></Page>;
  if (!view.data) return <Page title="Guardrails" tabs={tabs}><Loading /></Page>;
  if (!view.data.enabled) return tab === 'chain' ? <ManageGuardrails tabs={tabs} /> : <Overview id={id} tabs={tabs} openChain={openChain} />;
  if (tab === 'limits' || tab === 'usage') return <LimitsPage data={view.data} usage={usage.data} tabs={tabs} tab={tab} onSaved={view.reload} />;
  if (tab === 'chain') return <OrgChain data={view.data} onSaved={view.reload} tabs={tabs} />;
  return <OrgOverview data={view.data} tabs={tabs} openChain={openChain} />;
}

function Overview({ id, tabs, openChain }: { id?: string; tabs: ReactNode; openChain: () => void }) {
  const view = useApi<View>('/admin/console/guardrails');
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
    <Page title="Guardrails" description="Checks every request passes, in order." tabs={tabs}>
      {view.error && <ErrorBlock error={view.error} onRetry={view.reload} />}
      {!view.data ? (!view.error && <Loading />) : (
        <>
          <Summary items={[
            { label: 'Checks on', info: 'Checks running now.', value: checksOn },
            { label: 'In the chain', info: 'Content guardrails that run on every response.', value: saved.length },
            { label: 'Layers', info: 'Stages a request passes before content is checked.', value: layers.length + 1 },
          ]} />
          {layers.map((layer, i) => (
            <div key={layer.id} id={`stage-${layer.id}`} className="gr-stage">
              {editing === layer.id ? (
                <LayerForm layer={layer} step={i + 1} settings={view.data!.settings}
                  onDone={(changed) => { setEditing(null); if (changed) view.reload(); }} />
              ) : <LayerView layer={layer} step={i + 1} onEdit={session.can('guardrails:edit') && (layer.id === 'authorization' || layer.id === 'request')
                ? () => setEditing(layer.id) : undefined} />}
            </div>
          ))}
          <div id="stage-content" className="gr-stage">
            <ChainView chain={saved} step={layers.length + 1} about={about} onManage={openChain} />
          </div>
        </>
      )}

    </Page>
  );
}

// One stage of the request's path: its checks in order, each with what it does and whether it runs
function LayerView({ layer, step, onEdit }: { layer: GuardrailLayer; step: number; onEdit?: () => void }) {
  return (
    <Section title={<StageTitle step={step}>{layer.title}</StageTitle>} description={layer.description}
      actions={onEdit && <Button variant="default" leftSection={<Pencil size={14} />} onClick={onEdit}>Edit Settings</Button>}>
      <CheckList label={layer.title} ordered={false}>
        {layer.guardrails.map((g) => (
          <CheckRow key={g.name} icon={<PluginIcon name={LAYER_ICONS[layer.id] ?? 'chip'} size={36} />} title={g.title} description={g.description} dim={!g.on}
            end={g.always ? <Badge color="gray">Always on</Badge> : <Badge color={g.on ? 'green' : 'gray'}>{g.on ? 'On' : 'Off'}</Badge>}>
            {Object.keys(g.settings).length > 0 && (
              <Box component="dl" sx={{ display: 'flex', flexWrap: 'wrap', gap: '4px 16px', m: 0, mt: 0.75, fontSize: '0.75rem', color: 'text.secondary' }}>
                {Object.entries(g.settings).map(([key, value]) => (
                  <Box key={key} sx={{ display: 'flex', gap: 0.5, minWidth: 0 }} title={value}>
                    <Box component="dt">{settingLabel(key)}:</Box>
                    <Box component="dd" sx={{ m: 0, color: 'text.primary', overflowWrap: 'anywhere' }}>{value}</Box>
                  </Box>
                ))}
              </Box>
            )}
          </CheckRow>
        ))}
      </CheckList>
    </Section>
  );
}

// The Content chain as it runs now. It is changed on its own page.
function ChainView({ chain, step, about, onManage }: { chain: string[]; step: number; about: (name: string) => string; onManage: () => void }) {
  return (
    <Section title={<StageTitle step={step}>Content chain</StageTitle>} description={CONTENT_DESCRIPTION}
      actions={session.can('guardrails:edit') && <Button leftSection={<Pencil size={14} />} onClick={onManage}>Manage Guardrails</Button>}>
      {chain.length === 0 ? (
        <EmptyBlock art="guardrails" title="No guardrails on" description="Responses leave unchecked today."
          action={session.can('guardrails:edit') ? <Button variant="default" onClick={onManage}>Manage Guardrails</Button> : undefined} />
      ) : (
        <CheckList label="Content chain">
          {chain.map((name, index) => (
            <CheckRow key={name} step={index + 1} icon={<PluginIcon name={name} size={36} />} title={displayName(name)} description={about(name)}
              end={<Badge color="green">On</Badge>} />
          ))}
        </CheckList>
      )}
    </Section>
  );
}

function MovedToSkillSecurity() {
  const go = useGo();
  useEffect(() => { go('skill-security'); }, [go]);
  return <Page title="Guardrails"><Loading /></Page>;
}
