import { useState, type JSX } from 'react';
import type { InsightsKind } from '../cockpit/place.js';
import type { AutonomyPayload, InsightsPagePayload } from '../types.js';
import { AsyncButton } from './AsyncButton.js';
import { InsightsTabs } from './insightsDrill.js';
import { HowToRead, InsightsGroup } from './insightsGroup.js';
import { asksTaken, costPerShipped, heldFirstTime } from './insightsKinds.js';
import {
  KIND_TITLES,
  SIGN_OFF_TITLES,
  type AutonomyHandlers,
  type InsightsNav,
  type KindAutonomy,
} from './insightsQuestion.js';
import { dayMonth } from './insightsText.js';
import { Ref } from './refs.js';
import { relTime } from './util.js';

// → docs/spec/insights.md#a-kind-of-work

type KindStats = InsightsPagePayload['page']['kinds'][number];
type Switch = KindAutonomy['switches'][number];
type Earned = KindAutonomy['earned'][number];
type Pass = AutonomyPayload['sinceSpotCheck'][number];

function newestPass(reading: AutonomyPayload): number | null {
  return reading.sinceSpotCheck.reduce<number | null>((max, p) => (max === null || p.id > max ? p.id : max), null);
}

const NO_GATE = 'Merge lets nothing through without a release-gate script: the project declares none.';

function StatsTable({ stats }: { stats: KindStats }): JSX.Element {
  const rows: [string, (w: KindStats['now']) => string][] = [
    ['Shipped', (w) => String(w.shipped)],
    ['Held first time', heldFirstTime],
    ['Cost per shipped goal', costPerShipped],
    ['Asks settled', asksTaken],
  ];
  return (
    <section>
      <h3 className="cn-ins-h">This week</h3>
      <HowToRead>Goals of this kind merged this week against the week before, and the asks they raised.</HowToRead>
      <div className="cn-ins-card cn-ins-scroll">
        <table className="cn-ins-table">
          <thead>
            <tr>
              <th />
              <th className="num">This week</th>
              <th className="num">The week before</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, cell]) => (
              <tr key={label}>
                <td>{label}</td>
                <td className="num">{cell(stats.now)}</td>
                <td className="num">{cell(stats.before)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function switchLine(sw: Switch): string {
  const state = sw.state === 'let_go' ? 'Let go' : 'Asks you';
  if (sw.since === null) return `${state}, as it always has.`;
  const by = sw.by === 'harness' ? 'taken back by LubbDubb' : 'by you';
  return `${state} since ${dayMonth(sw.since)}, ${by}${sw.reason === null ? '' : `: ${sw.reason}`}`;
}

function earnedLine(earned: Earned | undefined): string {
  if (earned === undefined) return 'Nothing counted yet.';
  const record = `${earned.asSuggested} of ${earned.counted} as suggested over six weeks`;
  return earned.earned ? `Earned: ${record}.` : `Not earned: ${earned.short ?? record}`;
}

function SwitchRow({
  kind,
  sw,
  earned,
  releaseGate,
  handlers,
}: {
  kind: InsightsKind;
  sw: Switch;
  earned: Earned | undefined;
  releaseGate: boolean;
  handlers: AutonomyHandlers;
}): JSX.Element {
  const blocked = sw.signOff === 'merge' && !releaseGate;
  return (
    <div className="cn-ins-label cn-ins-switch">
      <div className="hdr">
        <b>{SIGN_OFF_TITLES[sw.signOff]}</b>
        <span className={sw.state === 'let_go' ? 'cn-ins-tag' : 'cn-ins-quiet'}>{switchLine(sw)}</span>
      </div>
      <div className={earned?.earned === true ? 'cn-ins-good' : 'cn-ins-quiet'}>{earnedLine(earned)}</div>
      {blocked && sw.state === 'ask' && <div className="cn-ins-quiet">{NO_GATE}</div>}
      <div className="hdr cn-ins-acts">
        {sw.state === 'ask' ? (
          <AsyncButton
            size="small"
            tone={earned?.earned === true ? 'primary' : undefined}
            usage="autonomy.edit"
            disabled={blocked}
            title={blocked ? NO_GATE : 'Only you can let it go; LubbDubb can only take it back'}
            onClick={() => handlers.setSwitch(kind, sw.signOff, 'let_go')}
          >
            Let it go
          </AsyncButton>
        ) : (
          <AsyncButton size="small" usage="autonomy.edit" onClick={() => handlers.setSwitch(kind, sw.signOff, 'ask')}>
            Ask me again
          </AsyncButton>
        )}
      </div>
    </div>
  );
}

function PassRow({ pass, now, handlers }: { pass: Pass; now: number; handlers: AutonomyHandlers }): JSX.Element {
  const [note, setNote] = useState('');
  return (
    <div className="cn-ins-label">
      <div className="hdr">
        <span className="cn-refs">
          <Ref to={`issue:${pass.goal}`} />
        </span>
        <b>{SIGN_OFF_TITLES[pass.signOff]}</b>
        <span className="cn-ins-quiet">
          {relTime(pass.at, now)} · {pass.note}
        </span>
      </div>
      {pass.sentBackAt !== null ? (
        <div className="cn-ins-quiet">Sent back {relTime(pass.sentBackAt, now)}.</div>
      ) : (
        <div className="hdr cn-ins-acts">
          <input
            className="cn-ins-note-in"
            placeholder="Why it goes back"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
          <AsyncButton
            size="small"
            usage="autonomy.reject"
            disabled={note.trim() === ''}
            onClick={() => handlers.sendBack(pass.id, note.trim())}
          >
            Send back
          </AsyncButton>
        </div>
      )}
    </div>
  );
}

function SpotCheck({
  kind,
  autonomy,
  now,
  handlers,
}: {
  kind: InsightsKind;
  autonomy: AutonomyPayload;
  now: number;
  handlers: AutonomyHandlers;
}): JSX.Element {
  const passes = autonomy.sinceSpotCheck.filter((p) => p.kind === kind);
  return (
    <section>
      <h3 className="cn-ins-h">
        Spot-check now{' '}
        <small>
          {autonomy.lastSpotCheckAt === null
            ? 'never spot-checked'
            : `since the last spot-check, ${relTime(autonomy.lastSpotCheckAt, now)}`}
        </small>
      </h3>
      <HowToRead>
        What went through for this kind without a click. Leave a row, or send it back: the same send-back a click on the
        original would have been, and the switch goes back to asking.
      </HowToRead>
      <div className="cn-ins-card">
        {passes.length === 0 && <p className="cn-ins-none">Nothing went through without a click.</p>}
        {passes.map((pass) => (
          <PassRow key={pass.id} pass={pass} now={now} handlers={handlers} />
        ))}
        <div className="hdr cn-ins-acts cn-ins-label">
          <AsyncButton
            size="small"
            usage="autonomy.accept"
            title="Marks what went through for every kind as read, as the daily card does"
            onClick={() => handlers.spotChecked(newestPass(autonomy))}
          >
            Mark checked
          </AsyncButton>
        </div>
      </div>
    </section>
  );
}

function SignOffs({
  kind,
  autonomy,
  handlers,
}: {
  kind: InsightsKind;
  autonomy: AutonomyPayload | null;
  handlers: AutonomyHandlers;
}): JSX.Element {
  const mine = autonomy?.kinds.find((k) => k.kind === kind) ?? null;
  return (
    <section>
      <h3 className="cn-ins-h">Sign-offs</h3>
      <HowToRead>
        Each sign-off this kind can let go, with what the record says of it. Earned is a suggestion: only you let one
        go. LubbDubb takes one back on its own when work of this kind is sent back, and tells you why.
      </HowToRead>
      <div className="cn-ins-card">
        {mine === null && <p className="cn-ins-none">The sign-offs could not be read.</p>}
        {autonomy !== null &&
          mine?.switches.map((sw) => (
            <SwitchRow
              key={sw.signOff}
              kind={kind}
              sw={sw}
              earned={mine.earned.find((e) => e.signOff === sw.signOff)}
              releaseGate={autonomy.releaseGate}
              handlers={handlers}
            />
          ))}
      </div>
    </section>
  );
}

/** One kind of work: its week, its sign-off switches and what went through since the last spot-check. */
export function KindPage({
  kind,
  page,
  autonomy,
  now,
  nav,
  handlers,
}: {
  kind: InsightsKind;
  page: InsightsPagePayload['page'];
  autonomy: AutonomyPayload | null;
  now: number;
  nav: InsightsNav;
  handlers: AutonomyHandlers;
}): JSX.Element {
  const stats = page.kinds.find((k) => k.kind === kind);
  return (
    <>
      <InsightsTabs current={null} nav={nav} />
      <InsightsGroup
        title={KIND_TITLES[kind]}
        why="How this kind of work ships, and which of your sign-offs it still waits on."
      >
        {stats !== undefined && <StatsTable stats={stats} />}
        <SignOffs kind={kind} autonomy={autonomy} handlers={handlers} />
        {autonomy !== null && <SpotCheck kind={kind} autonomy={autonomy} now={now} handlers={handlers} />}
      </InsightsGroup>
    </>
  );
}
