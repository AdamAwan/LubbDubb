import type { JSX } from 'react';
import type { AutonomyPayload, InsightsPagePayload } from '../types.js';
import { BareButton } from './button.js';
import { agentTime, money, share } from './insightsText.js';
import { HowToRead } from './insightsGroup.js';
import { KIND_TITLES, SIGN_OFF_TITLES, type InsightsNav, type KindAutonomy, type SignOff } from './insightsQuestion.js';

// → docs/spec/insights.md#kinds-of-work

type KindStats = InsightsPagePayload['page']['kinds'][number];
type KindWeek = KindStats['now'];

export function heldFirstTime(week: KindWeek): string {
  return week.shipped === 0 ? '—' : `${share(week.clean / week.shipped)} (${week.clean} of ${week.shipped})`;
}

export function costPerShipped(week: KindWeek): string {
  if (week.agentMsPerShipped === null) return '—';
  return week.costPerShippedUsd === null ? agentTime(week.agentMsPerShipped) : money(week.costPerShippedUsd);
}

export function asksTaken(week: KindWeek): string {
  if (week.asksSettled === 0) return 'none';
  const taken =
    week.asksSuggested === 0 ? 'none suggested' : `${share(week.asksTaken / week.asksSuggested)} as suggested`;
  return `${week.asksSettled} · ${taken}`;
}

function names(signOffs: readonly SignOff[]): string {
  return signOffs.length === 0 ? 'none' : signOffs.map((s) => SIGN_OFF_TITLES[s].toLowerCase()).join(', ');
}

/** What a kind still asks for, what it has let go, and what it has earned and still asks for. */
function signOffSummary(kind: KindAutonomy): { asks: SignOff[]; letGo: SignOff[]; earned: SignOff[] } {
  const asks = kind.switches.filter((s) => s.state === 'ask').map((s) => s.signOff);
  return {
    asks,
    letGo: kind.switches.filter((s) => s.state === 'let_go').map((s) => s.signOff),
    earned: kind.earned.filter((e) => e.earned && asks.includes(e.signOff)).map((e) => e.signOff),
  };
}

function SignOffCell({ kind }: { kind: KindAutonomy | null }): JSX.Element {
  if (kind === null) return <td className="cn-ins-quiet">not read</td>;
  const { asks, letGo, earned } = signOffSummary(kind);
  return (
    <td>
      <div>Asks: {names(asks)}</div>
      {letGo.length > 0 && <div className="cn-ins-quiet">Let go: {names(letGo)}</div>}
      {earned.length > 0 && <div className="cn-ins-good">Earned: {names(earned)}</div>}
    </td>
  );
}

/** A row per kind of work: what it shipped and cost, whether it held, the asks about it, and its sign-offs. */
export function KindsTable({
  kinds,
  autonomy,
  nav,
}: {
  kinds: readonly KindStats[];
  autonomy: AutonomyPayload | null;
  nav: InsightsNav;
}): JSX.Element {
  return (
    <section>
      <HowToRead>
        This week, by the kind of work a goal is. Held first time is merged without a send-back. A kind that holds and
        whose asks you settle as suggested is one you can stop being asked about.
      </HowToRead>
      <div className="cn-ins-card cn-ins-scroll cn-ins-kinds">
        <table className="cn-ins-table">
          <thead>
            <tr>
              <th>Kind</th>
              <th className="num">Shipped</th>
              <th className="num">Cost per shipped goal</th>
              <th className="num">Held first time</th>
              <th>Asks settled</th>
              <th>Sign-offs</th>
            </tr>
          </thead>
          <tbody>
            {kinds.map((k) => (
              <tr key={k.kind}>
                <td>
                  <BareButton usage="insights.open" className="cn-ins-link" onClick={() => nav.openKind(k.kind)}>
                    {KIND_TITLES[k.kind]} ›
                  </BareButton>
                </td>
                <td className="num">{k.now.shipped}</td>
                <td className="num">{costPerShipped(k.now)}</td>
                <td className="num">{heldFirstTime(k.now)}</td>
                <td>{asksTaken(k.now)}</td>
                <SignOffCell kind={autonomy?.kinds.find((a) => a.kind === k.kind) ?? null} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
