import type { JSX } from 'react';
import type { InsightsPagePayload } from '../types.js';
import { HowToRead, InsightsGroup } from './insightsGroup.js';
import { agentTime, dayAndTime, money, share } from './insightsText.js';
import { parts } from './insightsVitals.js';

// → docs/spec/insights.md#across-the-pool

type Pool = NonNullable<InsightsPagePayload['pool']>;
type Page = InsightsPagePayload['page'];
type Spread = Pool['vitals']['askWaitMs'];
type Share = Pool['vitals']['mergedClean'];

const FEATURES_SHOWN = 12;

function fraction(part: number, whole: number): string {
  return whole === 0 ? '—' : share(part / whole);
}

function spreadLine(s: Spread, show: (n: number) => string): string {
  return parts(
    `${s.fleets} ${s.fleets === 1 ? 'fleet' : 'fleets'}`,
    s.low !== null && s.high !== null && s.low !== s.high && `${show(s.low)}–${show(s.high)}`,
    `you ${s.you === null ? 'none' : show(s.you)}`,
  );
}

function shareLine(s: Share, noun: string): string {
  return parts(
    `${s.part} of ${s.whole} ${noun}`,
    `${s.fleets} ${s.fleets === 1 ? 'fleet' : 'fleets'}`,
    `you ${s.you === null || s.you.whole === 0 ? 'none' : fraction(s.you.part, s.you.whole)}`,
  );
}

function Tile({ label, value, line }: { label: string; value: string; line: string }): JSX.Element {
  return (
    <div className="cn-ins-card cn-ins-vital">
      <div className="cn-ins-lb">{label}</div>
      <div className="cn-ins-vl">{value}</div>
      <div className="cn-ins-was">{line}</div>
    </div>
  );
}

function PoolVitals({ vitals }: { vitals: Pool['vitals'] }): JSX.Element {
  const runsOut = vitals.runsOut;
  return (
    <div className="cn-ins-vitals">
      <Tile
        label="Asks wait on you"
        value={vitals.askWaitMs.median === null ? 'none answered' : agentTime(vitals.askWaitMs.median)}
        line={spreadLine(vitals.askWaitMs, agentTime)}
      />
      <Tile
        label="Allowance runs out first"
        value={runsOut.whole === 0 ? 'no reading' : `${runsOut.part} of ${runsOut.whole}`}
        line={parts(
          'fleets out before their reset',
          runsOut.you !== null && (runsOut.you.part === 1 ? 'you do' : 'you don’t'),
        )}
      />
      <Tile
        label="Merged without a send-back"
        value={
          vitals.mergedClean.whole === 0
            ? 'nothing merged'
            : fraction(vitals.mergedClean.part, vitals.mergedClean.whole)
        }
        line={shareLine(vitals.mergedClean, 'merged')}
      />
      <Tile
        label="Agent time per shipped goal"
        value={
          vitals.agentMsPerShippedGoal.median === null
            ? 'nothing merged'
            : agentTime(vitals.agentMsPerShippedGoal.median)
        }
        line={parts(
          spreadLine(vitals.agentMsPerShippedGoal, agentTime),
          vitals.costPerShippedGoalUsd.median !== null && `${money(vitals.costPerShippedGoalUsd.median)} each`,
        )}
      />
      <Tile
        label="Shipped with proof"
        value={
          vitals.shippedChecked.whole === 0
            ? 'nothing due'
            : fraction(vitals.shippedChecked.part, vitals.shippedChecked.whole)
        }
        line={shareLine(vitals.shippedChecked, 'due')}
      />
    </div>
  );
}

function FaultsTable({ pool }: { pool: Pool }): JSX.Element {
  if (pool.faults.length === 0) return <p className="cn-ins-quiet">No fleet recorded a fault this week.</p>;
  return (
    <div className="cn-ins-scroll">
      <table className="cn-ins-table">
        <thead>
          <tr>
            <th>Fault code</th>
            <th>What it is</th>
            <th className="num">Times</th>
            <th className="num">Fleets hit</th>
            <th className="num">You</th>
          </tr>
        </thead>
        <tbody>
          {pool.faults.map((f) => (
            <tr key={f.code}>
              <td>
                <code>{f.code}</code>
              </td>
              <td>{f.label}</td>
              <td className="num">{f.times}</td>
              <td className="num">
                {f.fleets} of {pool.fleets}
              </td>
              <td className="num">{f.you}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function FeaturesTable({ pool }: { pool: Pool }): JSX.Element {
  const used = pool.features.filter((f) => f.fleets > 0);
  const nobody = pool.features.filter((f) => f.fleets === 0);
  return (
    <>
      <div className="cn-ins-scroll">
        <table className="cn-ins-table">
          <thead>
            <tr>
              <th>Feature</th>
              <th className="num">Uses</th>
              <th className="num">Fleets using it</th>
              <th className="num">You</th>
            </tr>
          </thead>
          <tbody>
            {used.slice(0, FEATURES_SHOWN).map((f) => (
              <tr key={f.subject}>
                <td>{f.label}</td>
                <td className="num">{f.uses}</td>
                <td className="num">
                  {f.fleets} of {pool.fleets}
                </td>
                <td className="num">{f.you}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {used.length > FEATURES_SHOWN && (
        <p className="cn-ins-quiet">
          Fewest fleets:{' '}
          {used
            .slice(FEATURES_SHOWN)
            .map((f) => `${f.label} (${f.fleets})`)
            .join(', ')}
          .
        </p>
      )}
      {nobody.length > 0 && (
        <p className="cn-ins-quiet">Used by nobody this week: {nobody.map((f) => f.label).join(', ')}.</p>
      )}
    </>
  );
}

function AsksTable({ pool }: { pool: Pool }): JSX.Element {
  if (pool.asks.length === 0) return <p className="cn-ins-quiet">No fleet settled an ask this week.</p>;
  return (
    <div className="cn-ins-scroll">
      <table className="cn-ins-table">
        <thead>
          <tr>
            <th>Kind of ask</th>
            <th className="num">Settled</th>
            <th className="num">As suggested</th>
            <th className="num">You, as suggested</th>
            <th className="num">Typical wait</th>
            <th className="num">You waited</th>
          </tr>
        </thead>
        <tbody>
          {pool.asks.map((a) => (
            <tr key={a.key}>
              <td>{a.label}</td>
              <td className="num">{a.settled}</td>
              <td className="num">{fraction(a.taken, a.suggested)}</td>
              <td className="num">{a.you === null ? '—' : fraction(a.you.taken, a.you.suggested)}</td>
              <td className="num">
                {a.wait.median === null ? '—' : agentTime(a.wait.median)}
                <small className="cn-ins-quiet"> {a.wait.fleets} fleets</small>
              </td>
              <td className="num">{a.wait.you === null ? '—' : agentTime(a.wait.you)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const LEVEL_NAME = { goal: 'Goal', feature: 'Feature', module: 'Module', fleet: 'Fleet' } as const;

function SupervisorsTable({ pool }: { pool: Pool }): JSX.Element {
  if (pool.supervisors.length === 0) return <p className="cn-ins-quiet">No supervisor woke anywhere this week.</p>;
  return (
    <div className="cn-ins-scroll">
      <table className="cn-ins-table">
        <thead>
          <tr>
            <th>Supervisors</th>
            <th className="num">Fleets</th>
            <th className="num">Wakes that acted</th>
            <th className="num">Cost</th>
            <th className="num">Per wake that acted</th>
            <th className="num">Spent idle</th>
            <th className="num">You</th>
          </tr>
        </thead>
        <tbody>
          {pool.supervisors.map((s) => (
            <tr key={s.level}>
              <td>{LEVEL_NAME[s.level]}</td>
              <td className="num">{s.fleets}</td>
              <td className="num">
                {fraction(s.acted, s.wakes)} <small className="cn-ins-quiet">of {s.wakes}</small>
              </td>
              <td className="num">{money(s.costUsd)}</td>
              <td className="num">{s.acted === 0 ? '—' : money(s.costUsd / s.acted)}</td>
              <td className="num">{s.costUsd === 0 ? '—' : share(s.idleCostUsd / s.costUsd)}</td>
              <td className="num">
                {s.you === null ? '—' : money(s.you.costUsd)}
                {s.you !== null && s.you.acted > 0 && (
                  <small className="cn-ins-quiet"> {money(s.you.costUsd / s.you.acted)} per act</small>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SpendTable({ pool }: { pool: Pool }): JSX.Element {
  if (pool.spend.length === 0) return <p className="cn-ins-quiet">Nothing spent anywhere this week.</p>;
  return (
    <div className="cn-ins-scroll">
      <table className="cn-ins-table">
        <thead>
          <tr>
            <th>Phase</th>
            <th className="num">Cost</th>
            <th className="num">Runs</th>
            <th className="num">You</th>
          </tr>
        </thead>
        <tbody>
          {pool.spend.map((p) => (
            <tr key={p.phase}>
              <td>{p.label}</td>
              <td className="num">{money(p.costUsd)}</td>
              <td className="num">{p.runs}</td>
              <td className="num">{p.you === null ? '—' : money(p.you)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function poolBlurb(pool: Pool): string {
  return parts(
    `${pool.fleets} ${pool.fleets === 1 ? 'fleet' : 'fleets'} on ${pool.projects} ${pool.projects === 1 ? 'project' : 'projects'}`,
    pool.behind > 0 && `${pool.behind} on an older build, not counted`,
    pool.ahead > 0 && `${pool.ahead} on a newer build, not counted`,
    pool.stale > 0 && `${pool.stale} silent for a week, not counted`,
  );
}

/** The page's questions answered from every fleet in the pool, this fleet's own figure beside each. */
export function PoolReading({ pool }: { pool: Pool }): JSX.Element {
  return (
    <>
      <InsightsGroup
        title="This week at a glance"
        why="The same five numbers, read from every fleet: the middle fleet's figure, the spread, and yours."
      >
        <PoolVitals vitals={pool.vitals} />
      </InsightsGroup>
      <InsightsGroup
        title="What keeps going wrong?"
        why="Faults grouped by a fixed code rather than by their wording. Many fleets on one code is the product's problem; one fleet is probably its setup."
      >
        <FaultsTable pool={pool} />
      </InsightsGroup>
      <InsightsGroup
        title="What are people using?"
        why="How many people (fleets) reached for each feature this week. A feature nobody uses is ceremony, or hard to find."
      >
        <FeaturesTable pool={pool} />
      </InsightsGroup>
      <InsightsGroup
        title="Are the asks worth anyone's time?"
        why="An ask every fleet settles as suggested may not need asking; one slow everywhere is how it is raised, not who reads it."
      >
        <AsksTable pool={pool} />
      </InsightsGroup>
      <InsightsGroup
        title="Are the supervisors worth it?"
        why="What each level of supervisor cost across the pool, and how much of it went on wakes that did something. Numbers, not a verdict."
      >
        <SupervisorsTable pool={pool} />
      </InsightsGroup>
      <InsightsGroup title="Where the money went" why="Spend by phase, summed across the pool.">
        <HowToRead>
          {pool.unmeasured === 0
            ? 'Every run reported its usage.'
            : `${pool.unmeasured} runs reported no usage and are not in these dollars.`}
        </HowToRead>
        <SpendTable pool={pool} />
      </InsightsGroup>
      <InsightsGroup title="Not shown across the pool" why="The exceptions, each with its reason.">
        <p className="cn-ins-quiet">
          Findings and labels to decide act on this fleet&apos;s own records, and the records are its raw rows, so they
          stay per fleet. Switch to This fleet to see them.
        </p>
      </InsightsGroup>
    </>
  );
}

/** This fleet's own faults and features, the two sections the pool view answers for everyone. */
export function FleetFaultsAndUse({ page }: { page: Page }): JSX.Element {
  return (
    <>
      <InsightsGroup
        title="What keeps going wrong?"
        why="This fleet's faults grouped by a fixed code rather than by their wording, so many messages saying one thing read as one problem. The pool view says whether other fleets hit it too."
      >
        <FaultsSection faults={page.faults} />
      </InsightsGroup>
      <InsightsGroup
        title="What are you using?"
        why="Which features you reached for this week, and which you never did. The pool view says how many people use each."
      >
        <UsageSection usage={page.usage} />
      </InsightsGroup>
    </>
  );
}

/** This fleet's faults by code, each with its newest message: what to look at, and the code the pool knows it by. */
function FaultsSection({ faults }: { faults: Page['faults'] }): JSX.Element {
  if (faults.length === 0) return <p className="cn-ins-quiet">No fault recorded this week.</p>;
  return (
    <div className="cn-ins-scroll">
      <table className="cn-ins-table">
        <thead>
          <tr>
            <th>Fault code</th>
            <th className="num">Times</th>
            <th>Last</th>
            <th>Newest message</th>
          </tr>
        </thead>
        <tbody>
          {faults.map((f) => (
            <tr key={f.code}>
              <td>
                <code>{f.code}</code>
                <div className="cn-ins-quiet">{f.label}</div>
              </td>
              <td className="num">{f.times}</td>
              <td>{dayAndTime(f.lastAt)}</td>
              <td>{f.example}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What this fleet's operator reached for this week, and what they never did. */
function UsageSection({ usage }: { usage: Page['usage'] }): JSX.Element {
  const used = usage.filter((u) => u.uses > 0);
  const unused = usage.filter((u) => u.uses === 0);
  return (
    <>
      {used.length === 0 ? (
        <p className="cn-ins-quiet">Nothing reached for this week.</p>
      ) : (
        <div className="cn-ins-scroll">
          <table className="cn-ins-table">
            <thead>
              <tr>
                <th>Feature</th>
                <th className="num">Uses</th>
                <th>Last used</th>
              </tr>
            </thead>
            <tbody>
              {used.map((u) => (
                <tr key={u.subject}>
                  <td>{u.label}</td>
                  <td className="num">{u.uses}</td>
                  <td>{u.lastAt === null ? '—' : dayAndTime(u.lastAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {unused.length > 0 && (
        <p className="cn-ins-quiet">Not used this week: {unused.map((u) => u.label).join(', ')}.</p>
      )}
    </>
  );
}
