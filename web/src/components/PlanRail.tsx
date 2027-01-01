import type { JSX } from 'react';
import type { PlanHistory } from '../types.js';
import { proofCounts } from './ProofBand.js';
import { isPick, isTick } from '../planCaveats.js';
import { BareButton, Button } from './button.js';
import type { Derived, PlanModalProps, SheetView } from './planModalShared.js';

export function PlanRail({
  plan,
  checks,
  watches,
  queries,
  onRegroupView,
  live,
  decidable,
  caveats,
  ack,
  jump,
  regroupable,
  regroup,
  history,
  view,
  setView,
}: PlanModalProps &
  Derived & {
    jump: (key: string) => void;
    regroupable: boolean;
    regroup: boolean;
    history: PlanHistory | null;
    view: SheetView;
    setView: (view: SheetView) => void;
  }) {
  const liveChecks = checks.filter((c) => c.supersededReason === null);
  const settledChecks = liveChecks.filter((c) => c.state === 'passed' || c.state === 'waived').length;
  return (
    <div className="pm-rail">
      {plan.card && <CardJump ack={ack} jump={jump} />}
      <BareButton usage="plan.filter" className="pm-jump" onClick={() => jump('verdict')}>
        Verdict
      </BareButton>
      <BareButton usage="plan.filter" className="pm-jump" onClick={() => jump('proof')}>
        Proof{' '}
        <i className="k">
          {proofCounts(checks, live, watches, queries)
            .map((c) => c.count)
            .join(' · ')}
        </i>
      </BareButton>
      {live.length > 0 && (
        <BareButton usage="plan.filter" className="pm-jump" onClick={() => jump('shape')}>
          The shape
        </BareButton>
      )}
      <BareButton usage="plan.filter" className="pm-jump" onClick={() => jump('parts')}>
        Parts <i className="k">{live.length > 0 ? live.length : 'one PR'}</i>
      </BareButton>
      <BareButton usage="plan.filter" className="pm-jump" onClick={() => jump('validation')}>
        Validation <i className="k">{liveChecks.length > 0 ? `${settledChecks}/${liveChecks.length}` : 'none'}</i>
      </BareButton>
      <CaveatsJump caveats={caveats} ack={ack} decidable={decidable} jump={jump} />
      <BareButton usage="plan.filter" className="pm-jump" onClick={() => jump('writeup')}>
        Write-up
      </BareButton>
      <span className="spacer" />
      <ViewToggles
        onRegroupView={onRegroupView}
        regroupable={regroupable}
        regroup={regroup}
        history={history}
        view={view}
        setView={setView}
      />
    </div>
  );
}

function CardJump({ ack, jump }: Pick<PlanModalProps & Derived, 'ack'> & { jump: (key: string) => void }): JSX.Element {
  const picks = ack.outstanding.filter(isPick).length;
  return (
    <BareButton usage="plan.filter" className={`pm-jump${picks > 0 ? ' waiting' : ''}`} onClick={() => jump('card')}>
      In short {picks > 0 && <i className="k">{picks} to answer</i>}
    </BareButton>
  );
}

/**
 * The one tab that can be asking for something. The checklist lives in the section below now, so an operator
 * who reaches for a held Approve without having scrolled that far has nothing on the sheet telling them where
 * the boxes are — the rail is where they are already looking, and the count is the way back. Amber while any
 * box is outstanding, plain the moment the last one is ticked.
 */
function CaveatsJump({
  caveats,
  ack,
  decidable,
  jump,
}: Pick<PlanModalProps & Derived, 'caveats' | 'ack' | 'decidable'> & { jump: (key: string) => void }): JSX.Element {
  const boxes = caveats.filter(isTick);
  const left = ack.outstanding.filter(isTick).length;
  return (
    <BareButton usage="plan.filter" className={`pm-jump${left > 0 ? ' waiting' : ''}`} onClick={() => jump('caveats')}>
      Caveats
      {decidable && boxes.length > 0 && (
        <i className="k">
          {boxes.length - left}/{boxes.length}
        </i>
      )}
    </BareButton>
  );
}

function ViewToggles({
  onRegroupView,
  regroupable,
  regroup,
  history,
  view,
  setView,
}: {
  onRegroupView: ((on: boolean) => void) | undefined;
  regroupable: boolean;
  regroup: boolean;
  history: PlanHistory | null;
  view: SheetView;
  setView: (view: SheetView) => void;
}) {
  return (
    <>
      {/* A view, not a jump — a different document, so it reads as a different
            control. Absent until there is a second revision to be a change from,
            or a change waiting on the operator to be asked about. */}
      {regroupable && (
        <Button
          size="small"
          ghost={!regroup}
          usage="plan.filter"
          aria-pressed={regroup}
          title="Move an atom from one part to another — the work is the same, the merge boundaries are not"
          onClick={() => onRegroupView?.(!regroup)}
        >
          {regroup ? 'Back to the plan' : 'Regroup'}
        </Button>
      )}
      {history !== null && (history.revisions.length > 1 || history.pending !== null) && (
        <Button
          size="small"
          ghost={view !== 'history'}
          usage={view === 'history' ? 'plan.close' : 'plan.expand'}
          aria-pressed={view === 'history'}
          className={history.pending ? 'pm-waiting' : undefined}
          onClick={() => setView(view === 'history' ? 'plan' : 'history')}
        >
          {/* A change waiting on the operator outranks the history it would
                become: it is the one thing on this sheet that is asking them
                something, and it is why the control is offered at all on a plan
                with a single revision. */}
          {history.pending ? 'Change waiting' : history.diff === null ? 'History' : 'What changed'}{' '}
          <span className="k">v{history.revisions.length}</span>
        </Button>
      )}
    </>
  );
}
