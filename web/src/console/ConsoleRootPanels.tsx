import { useState } from 'react';
import type { JSX, ReactNode } from 'react';
import { Text } from '@mantine/core';
import { Crumb } from './Crumb.js';
import { Page } from '../components/Page.js';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions, ConsolePanel } from '../cockpit/actions.js';
import type { NeedRow } from '../view/needsYou.js';
import { holdingLabel, subjectLabel } from './askRows.js';
import { KIND_LABEL, KIND_SYMBOL, KIND_TONE } from '../view/askKinds.js';
import { needBody } from './NeedsBand.js';
import { openGoalForAsk } from './jump.js';
import { projectName } from '../view/updateAsks.js';
import { EnvironmentsPanel } from './EnvironmentsPanel.js';
import { RecordPanel } from '../components/RecordPanel.js';
import { RoadmapPanel } from '../components/RoadmapPanel.js';
import { LaunchPanel } from '../components/LaunchPanel.js';
import { SetupPanel } from '../components/SetupPanel.js';
import { BuildPanel } from '../components/BuildPanel.js';
import { LocalRunPanel } from '../components/LocalRunPanel.js';
import { TenantCommandsPanel } from '../components/TenantCommandsPanel.js';
import { SchedulePanel } from '../components/SchedulePanel.js';
import { ConfirmButton } from '../components/ConfirmButton.js';
import { Modal } from '../components/Modal.js';
import { FaultReportModal } from '../components/FaultReportModal.js';
import { BareButton, Button } from '../components/button.js';
import { Card, CardHead } from '../components/kit.js';
import { panelClose } from '../cockpit/usage.js';
import { relTime } from '../components/util.js';
import { Ref } from '../components/refs.js';

// → docs/spec/cockpit.md

const PANEL_TITLE: Record<Exclude<ConsolePanel, null | { ask: string }>, string> = {
  faults: 'Faults',
  launch: 'Launch',
  build: 'Build',
  localRun: 'Running locally',
  tenants: 'Tenant commands',
  setup: 'Setup',
  record: 'The record',
  roadmap: 'Roadmap',
  environments: 'Environments',
};

/** A panel is a page: drawn in the console's place, with a crumb back to where it was opened. → docs/spec/cockpit.md#how-a-surface-opens */
export function panelPage(view: CockpitView, actions: CockpitActions, back: string): JSX.Element | null {
  const panel = view.consolePanel;
  if (panel === null || typeof panel === 'object') return null;
  const title = PANEL_TITLE[panel];
  return (
    <>
      <Crumb trail={[{ label: back, usage: panelClose(panel), go: () => actions.openPanel(null) }]} here={title} />
      <Page title={title} className="cn-panelpage">
        {panelBody(panel, view, actions)}
      </Page>
    </>
  );
}

/** An ask is answered, so it opens as a modal wherever it is opened from. */
export function askModal(view: CockpitView, actions: CockpitActions): JSX.Element | null {
  const panel = view.consolePanel;
  if (panel === null || typeof panel !== 'object') return null;
  const row = view.needsYou.find((r) => r.id === panel.ask);
  if (!row) return null;
  const body = needBody(row, view, actions);
  if (body === null) return null;
  return <AskShell row={row} view={view} actions={actions} onClose={() => actions.openPanel(null)} body={body} />;
}

/**
 * One ask, alone and in front.
 *
 * The head is chrome and says so: the kind, where the ask came from and how old
 * it is, in one line of small type. It was two stacked bars — a title spelling
 * `Needs you · Escalation` at the panel's largest size, and a subject line under
 * it — which spent the top of the surface, and all of its weight, on the category
 * the operator had just clicked. The ask's own sentence then arrived below them at
 * body size, indistinguishable from the evidence under it. What the panel is for
 * is that sentence, so the body leads with it at headline size and the head gives
 * way. → docs/spec/feed.md#navigation
 */
function AskShell({
  row,
  view,
  actions,
  onClose,
  body,
}: {
  row: NeedRow;
  view: CockpitView;
  actions: CockpitActions;
  onClose: () => void;
  body: ReactNode;
}): JSX.Element {
  const age = [
    row.raisedAt === '' ? null : relTime(row.raisedAt, view.now),
    row.holding > 0 ? holdingLabel(row.holding) : null,
  ]
    .filter((part) => part !== null)
    .join(' · ');
  return (
    <Modal
      face="panel"
      className={`cn-ask cn-t-${KIND_TONE[row.kind]}`}
      label={`Needs you · ${KIND_LABEL[row.kind]}`}
      closeUsage="escalation.close"
      onClose={onClose}
    >
      <header className="cn-panel-head cn-askhead">
        <h2>
          <span className="cn-sym" aria-hidden="true">
            {KIND_SYMBOL[row.kind]}
          </span>
          {KIND_LABEL[row.kind]}
        </h2>
        <AskSubject row={row} actions={actions} />
        {age !== '' && <span className="cn-askage">{age}</span>}
        <Button ghost size="small" usage="escalation.close" onClick={onClose}>
          Close
        </Button>
      </header>
      <div className="cn-pbody cn-askbody">{body}</div>
    </Modal>
  );
}

function AskSubject({ row, actions }: { row: NeedRow; actions: CockpitActions }): JSX.Element {
  const subject = subjectLabel(row);
  if (row.goalRef !== null) {
    const ref = row.goalRef;
    const read = () => {
      actions.openPanel(null);
      openGoalForAsk(actions, ref, row.kind);
    };
    return (
      <span className="cn-psub">
        on{' '}
        <BareButton usage={{ counted: 'goal.view' }} className="cn-goto" onClick={read}>
          {subject} — read it in context →
        </BareButton>
      </span>
    );
  }
  const pr = /^pr:(\d+)/.exec(row.originRef ?? '');
  return (
    <span className="cn-psub cn-noGoal">
      No linked goal ·{' '}
      {pr ? (
        <>
          raised on <Ref to={`pr:${pr[1]}`} />, a pull request no ticket owns
        </>
      ) : (
        'this ask stands on its own — nothing in the tracker is waiting on it'
      )}
    </span>
  );
}

function panelBody(
  panel: Exclude<ConsolePanel, null | { ask: string }>,
  view: CockpitView,
  actions: CockpitActions,
): ReactNode {
  const { state } = view;
  switch (panel) {
    case 'faults':
      return <FaultLog view={view} actions={actions} />;
    case 'environments':
      return <EnvironmentsPanel view={view} />;
    case 'localRun':
      return <LocalRunBody view={view} actions={actions} />;
    case 'tenants':
      return (
        <TenantCommandsPanel
          commands={state.tenantCommands}
          fetchOutput={(environment) => actions.tenantCommandOutput(environment)}
        />
      );
    case 'setup':
      return <SetupPanel onClose={() => actions.openPanel(null)} />;
    case 'record':
      return <RecordPanel now={view.now} />;
    case 'roadmap':
      return <RoadmapPanel />;
    case 'build':
      return (
        <BuildPanel
          build={state.build}
          project={projectName(state)}
          now={view.now}
          onUpgrade={(action, opts) => actions.upgrade(action, opts)}
          onCheck={() => actions.checkBuild()}
          onPull={() => actions.pullProject()}
        />
      );
    case 'launch':
      return <LaunchBody view={view} actions={actions} />;
  }
}

const FAULT_ROWS = 40;

function FaultLog({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { errors } = view.state;
  const [reporting, setReporting] = useState(false);
  return (
    <>
      <Card>
        <CardHead title="Recorded faults" count={errors.length}>
          {errors.length > 0 && (
            <Button
              size="small"
              usage="fault.expand"
              title="Scrub these faults down to what is safe to send LubbDubb’s author, then open or copy them"
              onClick={() => setReporting(true)}
            >
              Report to LubbDubb…
            </Button>
          )}
          <ConfirmButton
            ghost
            size="small"
            label="Clear"
            usage="fault.waive"
            confirmLabel="Delete every recorded fault?"
            title={`Delete all ${errors.length} recorded faults — this cannot be undone, for any cockpit`}
            onConfirm={() => actions.clearErrors()}
          />
        </CardHead>
        {errors.length === 0 && <p className="pn-note">No fault has been recorded.</p>}
        {errors.slice(0, FAULT_ROWS).map((err) => (
          <div className="pn-row" key={err.id}>
            <span className="pn-body">
              <Text span fz="md" fw={600}>
                {err.source}
              </Text>
              <Text span fz="sm" c="dimmed" className="pn-said">
                {err.message}
              </Text>
              {err.detail !== null && (
                <Text span fz="sm" c="dimmed" className="pn-said">
                  {err.detail}
                </Text>
              )}
            </span>
            <Text span fz="sm" c="dimmed">
              {relTime(err.createdAt, view.now)}
            </Text>
          </div>
        ))}
        {errors.length > FAULT_ROWS && <p className="pn-row">…{errors.length - FAULT_ROWS} older</p>}
      </Card>
      {reporting && <FaultReportModal load={actions.loadFaultReports} onClose={() => setReporting(false)} />}
    </>
  );
}

function LocalRunBody({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { state } = view;
  return (
    <LocalRunPanel
      run={state.localRun}
      configured={state.config.localRunConfigured}
      stopConfigured={state.config.localRunStopConfigured}
      refreshConfigured={state.config.localRunRefreshConfigured}
      goals={state.world.issues}
      targets={state.localRunTargets}
      now={view.now}
      onStart={(issueNumber, ref) => actions.startLocalRun(issueNumber, ref)}
      onStop={() => actions.stopLocalRun()}
      onMessage={(text) => actions.messageLocalRun(text)}
      onRefresh={() => actions.refreshLocalRun()}
      onValidate={(issueNumber, opts) => actions.validateLocally(issueNumber, opts)}
      validation={
        state.localRun === null
          ? null
          : (state.world.issues.find((i) => `issue:${String(i.number)}` === state.localRun?.originRef)
              ?.localValidation ?? null)
      }
      validationConfigured={state.config.localRunConfigured}
      fetchOutput={() => actions.localRunOutput()}
    />
  );
}

function LaunchBody({ view, actions }: { view: CockpitView; actions: CockpitActions }): JSX.Element {
  const { state } = view;
  return (
    <>
      <LaunchPanel
        jobs={state.jobs}
        attachments={state.attachments}
        attachmentUrls={state.attachmentUrls}
        onChanged={() => void actions.refresh()}
      />
      <SchedulePanel schedules={state.schedules} onChanged={() => void actions.refresh()} />
    </>
  );
}
