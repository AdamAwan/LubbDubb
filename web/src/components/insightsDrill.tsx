import type { JSX, ReactNode } from 'react';
import type { InsightsQuestion } from '../cockpit/place.js';
import type { InsightsPagePayload } from '../types.js';
import { AdviceSection } from './insightsAdvice.js';
import { AsksSection } from './insightsAsks.js';
import { BareButton } from './button.js';
import { EffortSection } from './insightsEffort.js';
import { FindingsSection, type FindingActHandler } from './insightsFindings.js';
import { HowToRead, InsightsGroup } from './insightsGroup.js';
import { heldFirstTime } from './insightsKinds.js';
import { LabelsSection, type LabelDecideHandler } from './insightsLabels.js';
import { LayersSection } from './insightsLayers.js';
import { OwnersSection } from './insightsOwners.js';
import { FaultsSection, UsageSection } from './insightsPool.js';
import { PrototypeSection } from './insightsPrototype.js';
import {
  KIND_TITLES,
  QUESTION_ORDER,
  QUESTION_TITLES,
  QUESTION_VITALS,
  QUESTION_WHY,
  type InsightsNav,
} from './insightsQuestion.js';
import { ReviewSplitSection } from './insightsReview.js';
import { RightWorkSection } from './insightsRightWork.js';
import { SupervisorsSection } from './insightsSupervisors.js';
import { TimeSection } from './insightsTime.js';
import { AskWaitTrend, GoalTimeTrend, KindTrend, MergedCleanTrend, TrendSection } from './insightsTrends.js';
import { TriageSection } from './insightsTriage.js';
import { VitalTiles } from './insightsVitals.js';

// → docs/spec/insights.md#the-drill-downs

type Page = InsightsPagePayload['page'];
type PoolData = InsightsPagePayload['pool'];

/** ← Insights and the four questions: the bar every drill-down and kind page shares. */
export function InsightsTabs({ current, nav }: { current: InsightsQuestion | null; nav: InsightsNav }): JSX.Element {
  return (
    <nav className="cn-ins-tabs" aria-label="Insights questions">
      <BareButton usage="insights.open" className="cn-ins-tab" onClick={() => nav.openQuestion(null)}>
        ← Insights
      </BareButton>
      {QUESTION_ORDER.map((q) => (
        <BareButton
          key={q}
          usage="insights.open"
          logs={q !== current}
          aria-current={q === current ? 'page' : undefined}
          className={q === current ? 'cn-ins-tab is-on' : 'cn-ins-tab'}
          onClick={() => nav.openQuestion(q)}
        >
          {QUESTION_TITLES[q]}
        </BareButton>
      ))}
    </nav>
  );
}

/** Held first time by kind of work: the same count the landing's table draws, for the question it answers. */
function HeldByKind({ kinds }: { kinds: Page['kinds'] }): JSX.Element {
  return (
    <section>
      <h3 className="cn-ins-h">Held the first time, by kind</h3>
      <HowToRead>
        Of the goals of each kind merged this week, how many merged without a send-back, against the week before.
      </HowToRead>
      <div className="cn-ins-card cn-ins-scroll">
        <table className="cn-ins-table">
          <thead>
            <tr>
              <th>Kind</th>
              <th className="num">This week</th>
              <th className="num">The week before</th>
            </tr>
          </thead>
          <tbody>
            {kinds.map((k) => (
              <tr key={k.kind}>
                <td>{KIND_TITLES[k.kind]}</td>
                <td className="num">{heldFirstTime(k.now)}</td>
                <td className="num">{heldFirstTime(k.before)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

interface DrillProps {
  page: Page;
  now: number;
  onDecide: LabelDecideHandler;
}

function RightWorkBody({ page }: DrillProps): ReactNode {
  return (
    <>
      <RightWorkSection work={page.rightWork} />
      <EffortSection effort={page.effort} />
      <TrendSection>
        <KindTrend trend={page.trends.effortByKind} />
      </TrendSection>
    </>
  );
}

function DoneRightBody({ page }: DrillProps): ReactNode {
  return (
    <>
      <TrendSection>
        <MergedCleanTrend trend={page.trends.mergedClean} />
      </TrendSection>
      <HeldByKind kinds={page.kinds} />
      <ReviewSplitSection split={page.reviewSplit} />
      <TriageSection triage={page.triage} />
      <PrototypeSection prototype={page.prototype} />
    </>
  );
}

function TimeBody({ page, now, onDecide }: DrillProps): ReactNode {
  return (
    <>
      <AsksSection asks={page.asks} />
      <LabelsSection
        labels={page.labels}
        asked={page.findings.some((f) => f.actions.some((a) => a.kind === 'labels'))}
        now={now}
        onDecide={onDecide}
      />
      <OwnersSection owners={page.owners} />
      <AdviceSection advice={page.advice} />
      <section>
        <h3 className="cn-ins-h">What are you using?</h3>
        <HowToRead>Which features you reached for this week, and which you never did.</HowToRead>
        <UsageSection usage={page.usage} />
      </section>
      <TrendSection>
        <AskWaitTrend trend={page.trends.askWaitMs} />
      </TrendSection>
    </>
  );
}

function CapacityBody({ page }: DrillProps): ReactNode {
  return (
    <>
      <TimeSection time={page.time} />
      <EffortSection effort={page.effort} />
      <LayersSection layers={page.layers} />
      <SupervisorsSection levels={page.supervisors} />
      <section>
        <h3 className="cn-ins-h">What keeps going wrong?</h3>
        <HowToRead>
          This fleet&rsquo;s faults grouped by a fixed code rather than by their wording, so many messages saying one
          thing read as one problem.
        </HowToRead>
        <FaultsSection faults={page.faults} />
      </section>
      <TrendSection>
        <GoalTimeTrend trend={page.trends.agentMsPerShippedGoal} />
      </TrendSection>
    </>
  );
}

const BODIES: Readonly<Record<InsightsQuestion, (props: DrillProps) => ReactNode>> = {
  right_work: RightWorkBody,
  done_right: DoneRightBody,
  time: TimeBody,
  capacity: CapacityBody,
};

/** One question's drill-down: its vitals, its findings, then what is behind them. */
export function QuestionPage({
  question,
  page,
  pool,
  now,
  nav,
  onAct,
  onDecide,
}: DrillProps & {
  question: InsightsQuestion;
  pool: PoolData;
  nav: InsightsNav;
  onAct: FindingActHandler;
}): JSX.Element {
  const Body = BODIES[question];
  const vitals = QUESTION_VITALS[question];
  return (
    <>
      <InsightsTabs current={question} nav={nav} />
      <InsightsGroup title={QUESTION_TITLES[question]} why={QUESTION_WHY[question]}>
        {vitals.length > 0 && <VitalTiles vitals={page.vitals} pool={pool?.vitals ?? null} only={vitals} />}
        <FindingsSection findings={page.findings.filter((f) => f.question === question)} now={now} onAct={onAct} />
        <Body page={page} now={now} onDecide={onDecide} />
      </InsightsGroup>
    </>
  );
}
