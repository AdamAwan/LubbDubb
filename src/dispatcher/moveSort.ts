import { planIssueNumber } from '../plans/parts.js';
import { unsignedCaveat } from '../plans/supervisorSignoff.js';
import type { MenuItem, SupervisorPick } from '../types.js';
import { parseActions } from './actions.js';
import type { DispatchContext, DispatchGate } from './dispatcher.js';
import { goalOfAct, moveKey, moveSummary, withNote } from './moves.js';
import type { OwnStageRuleId } from './rules.js';
import type { Candidate, RawAction, StageContext } from './rules/context.js';

// → docs/spec/03-moves.md#the-arbiter

export interface AdmittedPick {
  pick: SupervisorPick;
  key: string;
}

type Act = Record<string, unknown>;

const FREE_AFTER: OwnStageRuleId = 'plan-part';

/**
 * One cycle's sort of the rule pipeline's output: every act with a goal goes on that goal's menu and is
 * admitted only where a pending pick names its key; the rest pass through. Free dispatches join after
 * `plan-part`.
 */
export class MoveSort implements DispatchGate {
  readonly menus = new Map<number, MenuItem[]>();
  readonly admitted: AdmittedPick[] = [];
  readonly broken: SupervisorPick[] = [];
  private readonly picked = new Map<string, SupervisorPick>();
  private readonly free: SupervisorPick[] = [];
  /** Origins whose answered shelf is queued to resume: a rule's fresh dispatch of one is not offered. */
  private readonly resuming: ReadonlySet<string>;

  constructor(
    private readonly ctx: DispatchContext,
    picks: readonly SupervisorPick[],
    private readonly passThrough: ReadonlySet<string>,
    private readonly containerTypes: readonly string[] | undefined,
    private readonly supervised: (goal: number) => boolean = () => false,
  ) {
    this.resuming = new Set((ctx.shelves ?? []).filter((x) => x.status === 'answered').map((x) => x.originRef));
    for (const pick of picks) {
      if (pick.key === null) this.free.push(pick);
      else this.picked.set(`${pick.goal}\n${pick.key}`, pick);
    }
  }

  afterStage(rule: OwnStageRuleId, s: StageContext): void {
    if (rule !== FREE_AFTER) return;
    for (const pick of this.free) {
      const candidate = freeCandidate(pick);
      if (candidate === null) this.broken.push(pick);
      else {
        s.candidates.push(candidate);
        this.admitted.push({ pick, key: moveKey(candidate.action) });
      }
    }
  }

  admit(s: StageContext): void {
    const raw = s.raw.splice(0);
    for (const act of raw) {
      const kept = this.route(act as Act, null, s);
      if (kept !== null) s.raw.push(kept);
    }
    const candidates = s.candidates.splice(0);
    for (const c of candidates) {
      if (c.rule === 'supervisor-run') {
        s.candidates.push(c);
        continue;
      }
      const kept = this.route(c.action, c, s);
      if (kept !== null) s.candidates.push({ ...c, action: kept as RawAction });
    }
  }

  private passes(act: Act): boolean {
    return act.type === 'propose_plan' || this.passThrough.has(String(act.type));
  }

  private route(act: Act, candidate: Candidate | null, s: StageContext): Act | null {
    if (this.passes(act)) return unsigned(act, this.supervised);
    const goal = goalOfAct(act, this.ctx, this.containerTypes);
    if (goal === null) return act;
    if (candidate !== null && (s.activeOrigins.has(candidate.origin) || this.resuming.has(candidate.origin)))
      return null;
    const key = moveKey(act);
    const menu = this.menus.get(goal) ?? [];
    if (!menu.some((item) => item.key === key))
      menu.push({
        key,
        rule: String(act.rule ?? ''),
        type: String(act.type),
        summary: moveSummary(act, candidate?.held),
        ...(candidate?.held === undefined ? {} : { held: candidate.held }),
        ...(candidate === null ? {} : { origin: candidate.origin }),
      });
    this.menus.set(goal, menu);
    const pick = this.picked.get(`${goal}\n${key}`);
    if (pick === undefined || this.admitted.some((a) => a.pick.id === pick.id)) return null;
    this.admitted.push({ pick, key });
    return withNote(act, pick.note);
  }
}

function unsigned(act: Act, supervised: (goal: number) => boolean): Act {
  if (act.type !== 'propose_plan') return act;
  const goal = planIssueNumber(String(act.originRef ?? ''));
  if (goal === null || !supervised(goal)) return act;
  const caveats = Array.isArray(act.caveats) ? act.caveats : [];
  return { ...act, caveats: [...caveats, unsignedCaveat(goal)] };
}

function freeCandidate(pick: SupervisorPick): Candidate | null {
  const { actions } = parseActions([pick.action]);
  const action = actions[0];
  if (action === undefined) return null;
  if (action.type !== 'dispatch_code_agent' && action.type !== 'dispatch_desk_agent') return null;
  if (action.originRef === null || action.rule !== 'supervisor-run') return null;
  return {
    origin: action.originRef,
    rule: 'supervisor-run',
    title: action.title,
    kind: action.type === 'dispatch_code_agent' ? 'code' : 'desk',
    branch: action.type === 'dispatch_code_agent' ? action.branch : null,
    reason: action.reason,
    action: pick.action as RawAction,
  };
}
