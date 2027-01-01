import type { JSX } from 'react';
import type { CockpitView } from '../view/viewModel.js';
import type { CockpitActions } from '../cockpit/actions.js';
import type { GoalPageView } from '../view/goalPage.js';
import { GOAL_ANCHOR } from '../view/goalPage.js';
import type { Issue } from '../types.js';
import { AsyncButton } from '../components/AsyncButton.js';
import { Button } from '../components/button.js';
import { Card, CardHead } from '../components/kit.js';
import { renderRichText } from '../components/richText.js';
import { fmtUsd } from '../components/util.js';
import { Ref } from '../components/refs.js';
import { waitingOnThis, waitsOn, waveOf, wavesOf } from '../view/sequence.js';
import { WorkRecord } from '../components/WorkRecord.js';
import { Disclosure, GoalCard, type Fold } from './goalFold.js';

// → docs/spec/cockpit.md

export function Instructions({ issue, actions }: { issue: Issue; actions: CockpitActions }): JSX.Element | null {
  if (issue.instructions.length === 0) return null;
  return (
    <GoalCard>
      <CardHead
        title="What you’ve asked for"
        count={issue.instructions.length}
        note="standing until an agent concludes this goal"
      />
      <div className="cn-rows">
        {issue.instructions.map((instruction) => (
          <div className="cn-row" key={instruction.id}>
            <span className="cn-grow">
              <b className="cn-name">{instruction.text}</b>
              <span className="cn-sub">{instruction.createdAt}</span>
            </span>
            <AsyncButton
              size="small"
              usage="goal.undo"
              onClick={() => actions.withdrawInstruction(issue.number, instruction.id)}
              title="Take this back — it stops being sent to the next agent"
            >
              Withdraw
            </AsyncButton>
          </div>
        ))}
      </div>
    </GoalCard>
  );
}

export function Ticket({ issue, refUrls }: { issue: Issue; refUrls: Record<string, string> }): JSX.Element {
  return (
    <GoalCard id="cn-ticket">
      <CardHead title="The ticket" note="as it stood at pickup" />
      <div className="cn-tick">
        {issue.body.trim() === '' ? <p className="cn-empty">The ticket has no description.</p> : null}
        {renderRichText(issue.body, refUrls)}
      </div>
    </GoalCard>
  );
}

export function Sequence({ page, fold }: { page: GoalPageView; fold: Fold }): JSX.Element | null {
  const sequence = page.sequence;
  const parent = page.issue.parent?.number;
  if (sequence === null || parent === undefined) return null;
  const me = page.issue.number;
  const waves = wavesOf([...new Set([me, ...sequence.edges.flatMap((e) => [e.issue, e.dependsOn])])], sequence.edges);
  const mine = waveOf(me, sequence.edges);
  const behind = waitsOn(me, sequence.edges);
  const ahead = waitingOnThis(me, sequence.edges);
  return (
    <GoalCard>
      <CardHead
        title={<Disclosure subject="goal" open={fold.open} onToggle={fold.onToggle} label="Sequence" />}
        note={`wave ${mine + 1} of ${waves.length}${ahead.length === 0 ? '' : ` · ${ahead.length} waiting on this`}`}
      >
        <span className="cn-refs">
          <Ref to={`issue:${parent}`} />
        </span>
      </CardHead>
      {fold.open && (
        <div className="cn-rows">
          {/* Either side of this goal, and nothing else: the whole order belongs
              on the Feature, and repeating it here would be a second list of the
              same stories with no way to act on it. */}
          <SequenceSide label="This waits on" issues={behind} empty="nothing — it is in the first wave" />
          <SequenceSide label="Waiting on this" issues={ahead} empty="nothing" />
        </div>
      )}
    </GoalCard>
  );
}

function SequenceSide({
  label,
  issues,
  empty,
}: {
  label: string;
  issues: readonly number[];
  empty: string;
}): JSX.Element {
  return (
    <div className="cn-row">
      <span className="cn-grow">
        <b className="cn-name">{label}</b>
        {issues.length === 0 ? (
          <span className="cn-sub">{empty}</span>
        ) : (
          <span className="cn-refs">
            {issues.map((n) => (
              <Ref key={n} to={`issue:${n}`} />
            ))}
          </span>
        )}
      </span>
    </div>
  );
}

export function Reference({ page, view, fold }: { page: GoalPageView; view: CockpitView; fold: Fold }): JSX.Element {
  const ref = `issue:${page.issue.number}`;
  return (
    <>
      {/* Embedded exactly as the work tree and the launch desk are: it reaches its
          own route, which `console/` may not, but rendering a component that does
          is not reaching — the import ban is on `api.js` and still holds.

          Its disclosure is *its own* rather than one of ours, because the count in
          its heading is: only it knows how many nodes there are, and a heading
          drawn out here would either carry no count or carry a stale one. Folded
          away it also fetches nothing, which is what keeps "on open, never polled"
          true now that the card no longer opens with the page. */}
      <Card className="cn-gcard">
        <WorkRecord goalRef={ref} now={view.now} open={fold.open} onToggle={fold.onToggle} />
      </Card>
    </>
  );
}

export function Spend({ issue }: { issue: Issue }): JSX.Element | null {
  const spend = issue.spend;
  if (spend === null) return null;
  return (
    <GoalCard>
      <CardHead title="Spend" />
      <div className="cn-rows">
        <div className="cn-kv">
          <span>Total</span>
          <b>{fmtUsd(spend.costUsd)}</b>
        </div>
        <div className="cn-kv">
          <span>Agents</span>
          <b>{spend.agents}</b>
        </div>
        {/* Named separately because the row above says "Agents" and a local run is
            not one. The total already holds its money. */}
        {spend.localRuns > 0 && (
          <div className="cn-kv">
            <span>Local runs</span>
            <b>{spend.localRuns}</b>
          </div>
        )}
        <div className="cn-kv">
          <span>Tokens</span>
          <b>
            {spend.inputTokens}→{spend.outputTokens}
          </b>
        </div>
      </div>
    </GoalCard>
  );
}

export function Tail({ issue, actions, fold }: { issue: Issue; actions: CockpitActions; fold: Fold }): JSX.Element {
  const check = issue.delivery?.summary ?? issue.shortfall?.summary ?? null;
  return (
    <GoalCard id={GOAL_ANCHOR.tail}>
      <CardHead
        title={<Disclosure subject="goal" open={fold.open} onToggle={fold.onToggle} label="The tail" />}
        note={issue.state === 'open' ? 'ticket open' : issue.state}
      />
      {fold.open && <TailRows issue={issue} check={check} actions={actions} />}
    </GoalCard>
  );
}

function TailRows({
  issue,
  check,
  actions,
}: {
  issue: Issue;
  check: string | null;
  actions: CockpitActions;
}): JSX.Element {
  const ref = `issue:${issue.number}`;
  return (
    <div className="cn-rows">
      <div className="cn-row">
        <i className={`cn-lamp ${check === null ? 'cn-off' : issue.delivery ? 'cn-run' : 'cn-wait'}`} />
        <span className="cn-grow">
          <b className="cn-name">Goal check</b>
          <span className="cn-sub">{check ?? 'has not run'}</span>
        </span>
      </div>
      <div className="cn-row">
        <i className={`cn-lamp ${issue.retrospective === null ? 'cn-off' : 'cn-run'}`} />
        <span className="cn-grow">
          <b className="cn-name">Write-up</b>
          <span className="cn-sub">{issue.retrospective?.summary ?? 'not written'}</span>
        </span>
        {issue.retrospective !== null && (
          <Button size="small" usage={{ counted: 'retro.view' }} onClick={() => actions.viewRetro(ref)}>
            Read
          </Button>
        )}
      </div>
      <div className="cn-row">
        <i className={`cn-lamp ${issue.state === 'open' ? 'cn-off' : 'cn-run'}`} />
        <span className="cn-grow">
          <b className="cn-name">Close the ticket</b>
          <span className="cn-sub">{issue.state === 'open' ? 'still open' : issue.state}</span>
        </span>
      </div>
      <div className="cn-row">
        <i className={`cn-lamp ${issue.scratchpad === null ? 'cn-off' : 'cn-run'}`} />
        <span className="cn-grow">
          <b className="cn-name">Notes</b>
          <span className="cn-sub">
            {issue.scratchpad === null ? 'nothing written' : `${issue.scratchpad.entries} entries`}
          </span>
        </span>
        {issue.scratchpad !== null && (
          <Button size="small" usage={{ counted: 'scratchpad.view' }} onClick={() => actions.viewScratchpad(ref)}>
            Open
          </Button>
        )}
      </div>
    </div>
  );
}
