import type { JSX } from 'react';
import { plural } from '../view/plural.js';
import { INSIGHTS_QUESTIONS, type InsightsQuestion } from '../cockpit/place.js';
import type { AutonomyPayload, InsightsPagePayload } from '../types.js';
import { BareButton } from './button.js';
import { FindingView, type FindingActHandler } from './insightsFindings.js';
import { FineSection } from './insightsFine.js';
import { HowToRead, InsightsGroup } from './insightsGroup.js';
import { KindsTable } from './insightsKinds.js';
import { QUESTION_TITLES, questionWorse, type InsightsNav } from './insightsQuestion.js';
import { RecordsSection } from './insightsRecords.js';
import { agentTime, money, share } from './insightsText.js';

// → docs/spec/insights.md#the-landing

type Page = InsightsPagePayload['page'];

const TOP_FINDINGS = 3;

interface Headline {
  value: string;
  label: string;
  sub: string | null;
}

/** What `rightWork` says when there is no tree to trace through: the ranking's share, never a zero for the tree. */
function rightWorkHeadline(work: Page['rightWork']): Headline {
  if (work.trace === 'read' && work.traced !== null)
    return {
      value: share(work.traced),
      label: 'of agent time on goals that trace to an opportunity',
      sub: work.top === null ? null : `${share(work.top)} on the top five ranked goals`,
    };
  const why = work.trace === 'off' ? 'Outcomes is off' : 'no reading of the Outcomes page yet';
  if (work.top === null) return { value: 'no goal time', label: 'nothing ran on a goal this week', sub: why };
  return { value: share(work.top), label: 'of agent time on the top five ranked goals', sub: why };
}

function headline(question: InsightsQuestion, page: Page): Headline {
  const { vitals } = page;
  switch (question) {
    case 'right_work':
      return rightWorkHeadline(page.rightWork);
    case 'done_right':
      return {
        value: vitals.mergedClean.now === null ? 'nothing merged' : share(vitals.mergedClean.now),
        label: 'merged without a send-back',
        sub:
          vitals.shippedChecked.now === null
            ? null
            : `${vitals.shippedChecked.checked} of ${vitals.shippedChecked.due} shipped with proof`,
      };
    case 'time':
      return {
        value: vitals.askWaitMs.now === null ? 'none answered' : agentTime(vitals.askWaitMs.now),
        label: 'median wait of an ask on you',
        sub: vitals.askWaitMs.oldestOpenMs === null ? null : `oldest open ${agentTime(vitals.askWaitMs.oldestOpenMs)}`,
      };
    case 'capacity': {
      const goal = vitals.agentMsPerShippedGoal;
      if (goal.now === null) return { value: 'nothing merged', label: 'cost per shipped goal', sub: null };
      return {
        value: goal.costUsd === null ? agentTime(goal.now) : money(goal.costUsd),
        label: goal.costUsd === null ? 'agent time per shipped goal' : 'cost per shipped goal',
        sub: goal.costUsd === null ? null : `${agentTime(goal.now)} agent time`,
      };
    }
  }
}

function QuestionTile({
  question,
  page,
  nav,
}: {
  question: InsightsQuestion;
  page: Page;
  nav: InsightsNav;
}): JSX.Element {
  const head = headline(question, page);
  const worse = questionWorse(question, page.vitals);
  const findings = page.findings.filter((f) => f.question === question).length;
  return (
    <BareButton usage="insights.open" className="cn-ins-card cn-ins-q" onClick={() => nav.openQuestion(question)}>
      <span className="cn-ins-q-head">
        <span className="cn-ins-q-title">{QUESTION_TITLES[question]}</span>
        <span className={worse ? 'cn-ins-verdict cn-ins-v-worse' : 'cn-ins-verdict cn-ins-v-better'}>
          {worse ? 'Worse' : 'Fine'}
        </span>
      </span>
      <span className={worse ? 'cn-ins-vl cn-ins-attn' : 'cn-ins-vl'}>{head.value}</span>
      <span className="cn-ins-was">{head.label}</span>
      {head.sub !== null && <span className="cn-ins-was">{head.sub}</span>}
      <span className="cn-ins-q-foot">{findings === 0 ? 'no finding' : plural(findings, 'finding')} ›</span>
    </BareButton>
  );
}

function TopFindings({ page, now, onAct }: { page: Page; now: number; onAct: FindingActHandler }): JSX.Element {
  const top = page.findings.slice(0, TOP_FINDINGS);
  return (
    <section>
      <h3 className="cn-ins-h">
        Findings <small>the {TOP_FINDINGS} that cost the most agent time</small>
      </h3>
      <HowToRead>
        Each is a problem LubbDubb counted, then what you can do about it, tagged with the question it answers. The rest
        are on each question&rsquo;s page.
      </HowToRead>
      <div className="cn-ins-card cn-ins-findings">
        {top.length === 0 && <p className="cn-ins-none">Nothing to change this week.</p>}
        {top.map((finding) => (
          <FindingView
            key={finding.subject}
            finding={finding}
            now={now}
            onAct={onAct}
            tag={QUESTION_TITLES[finding.question]}
          />
        ))}
      </div>
    </section>
  );
}

export function InsightsLanding({
  page,
  autonomy,
  now,
  nav,
  onAct,
}: {
  page: Page;
  autonomy: AutonomyPayload | null;
  now: number;
  nav: InsightsNav;
  onAct: FindingActHandler;
}): JSX.Element {
  return (
    <>
      <InsightsGroup
        title="Four questions"
        why="Each answers one thing you would ask of the fleet, with its number this week. Worse marks a question whose numbers slipped against the week before; open one for what is behind it."
      >
        <div className="cn-ins-qs">
          {INSIGHTS_QUESTIONS.map((q) => (
            <QuestionTile key={q} question={q} page={page} nav={nav} />
          ))}
        </div>
      </InsightsGroup>
      <InsightsGroup
        title="Kinds of work"
        why="How each kind of work ships, and which of your sign-offs it still asks for. A kind that has earned a sign-off can be let go on its page."
      >
        <KindsTable kinds={page.kinds} autonomy={autonomy} nav={nav} />
      </InsightsGroup>
      <InsightsGroup
        title="What to change"
        why="Problems LubbDubb counted from its own records, ranked by what they cost."
      >
        <TopFindings page={page} now={now} onAct={onAct} />
      </InsightsGroup>
      <InsightsGroup
        title="Nothing to do here"
        why="What was checked and held, and the raw rows behind every number on these pages."
      >
        <FineSection fine={page.fine} beforeAfter={page.beforeAfter} />
        <RecordsSection records={page.records} />
      </InsightsGroup>
    </>
  );
}
