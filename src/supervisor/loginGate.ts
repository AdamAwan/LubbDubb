import { EventEmitter } from 'node:events';
import { supervisorMark } from '../escalation/context.js';
import type { ErrorRecorder } from '../errorLog.js';
import type { TurnOutcome } from '../agents/headlessTurn.js';
import type { Escalation } from '../types.js';
import type { SupervisorDeps } from './deps.js';
import { openCards } from './wakeCards.js';
import { FLEET_GOAL } from './fleet.js';

// → docs/spec/supervisor.md#a-login-that-has-expired

const LOGIN_CARD_KIND = 'login_expired';
const PROBE_EVERY_MS = 5 * 60_000;

interface LoginGateEvents {
  /** A turn may launch again: a probe is due, or the login works. */
  retry: [];
}

interface LoginGateDeps {
  deps: Pick<SupervisorDeps, 'store' | 'feed' | 'escalations' | 'now'>;
  errors: ErrorRecorder;
  probeEveryMs?: number;
}

export const LOGIN_HELD_WHY = 'the Claude login has expired; sign in again and model turns resume';

export function isLoginCard(escalation: Escalation): boolean {
  return supervisorMark(escalation.context)?.kind === LOGIN_CARD_KIND;
}

/**
 * Holds every model turn while the Claude login is refused, lets one probe turn through on a slow
 * cadence or when the operator answers its card, and opens again on the first turn that is not refused.
 */
export class LoginGate extends EventEmitter {
  private held = false;
  private probeAt = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly d: LoginGateDeps) {
    super();
    if (this.openCard() !== null) {
      this.held = true;
      this.probeAt = this.d.deps.now().getTime();
    }
    d.deps.escalations.on('answered', ({ escalation }: { escalation: Escalation }) => this.answered(escalation));
    d.deps.escalations.on('dismissed', (escalation: Escalation) => this.answered(escalation));
  }

  override emit<K extends keyof LoginGateEvents>(event: K, ...args: LoginGateEvents[K]): boolean {
    return super.emit(event, ...args);
  }

  override on<K extends keyof LoginGateEvents>(event: K, listener: (...args: LoginGateEvents[K]) => void): this {
    return super.on(event, listener as (...args: unknown[]) => void);
  }

  /** Whether a turn may launch now; while held, the one probe that is due claims it. */
  mayLaunch(): boolean {
    if (!this.held) return true;
    const now = this.d.deps.now().getTime();
    if (now < this.probeAt) return false;
    this.probeAt = now + this.probeEvery;
    this.arm();
    return true;
  }

  refused(why: string): void {
    const first = !this.held;
    this.held = true;
    this.probeAt = this.d.deps.now().getTime() + this.probeEvery;
    this.arm();
    if (this.openCard() !== null) return;
    this.d.deps.escalations.create({
      type: 'answer_question',
      prompt: 'The Claude login has expired',
      context: {
        supervisor: { goal: FLEET_GOAL, kind: LOGIN_CARD_KIND },
        situation:
          'Every model turn (supervisors, priorities, signals, standup) is refused at sign-in, so all of them are held. ' +
          `The last refusal said: ${why}`,
        expected:
          'Run `claude auth login` on the machine LubbDubb runs on (or `claude setup-token` and set CLAUDE_CODE_OAUTH_TOKEN), then answer this card to try again at once.',
      },
    });
    this.d.deps.feed.append({
      goal: null,
      wakeId: null,
      kind: 'error',
      text: first
        ? `login refused: every model turn is held until the Claude login works again (${why})`
        : `login still refused: model turns stay held (${why})`,
    });
  }

  /** Reports how a turn ended; true where the login was refused. */
  settle(outcome: TurnOutcome): boolean {
    if (outcome.kind === 'unauthenticated') this.refused(outcome.why);
    else if (outcome.kind === 'failed' && outcome.unlaunched === true) this.released();
    else this.accepted();
    return outcome.kind === 'unauthenticated';
  }

  /** A turn that was not refused at sign-in: the login works. */
  accepted(): void {
    if (!this.held) return;
    this.held = false;
    this.disarm();
    const card = this.openCard();
    if (card !== null)
      try {
        this.d.deps.escalations.settleResolved(
          card.id,
          `The login works again: a turn was accepted at ${this.d.deps.now().toISOString()}.`,
        );
      } catch (err) {
        this.d.errors.record({
          source: 'runtime',
          message: 'The expired-login card could not be settled.',
          detail: String(err),
        });
      }
    this.d.deps.feed.append({ goal: null, wakeId: null, kind: 'decided', text: 'login accepted: model turns resume' });
    this.emit('retry');
  }

  /** A probe that ended without saying whether the login works (it never launched): the next may go at once. */
  released(): void {
    if (this.held) this.probeAt = this.d.deps.now().getTime();
  }

  stop(): void {
    this.disarm();
  }

  private get probeEvery(): number {
    return this.d.probeEveryMs ?? PROBE_EVERY_MS;
  }

  private answered(escalation: Escalation): void {
    if (!isLoginCard(escalation) || !this.held) return;
    this.probeAt = this.d.deps.now().getTime();
    this.emit('retry');
  }

  private openCard(): { id: string } | null {
    return openCards(this.d.deps, FLEET_GOAL).find((c) => c.kind === LOGIN_CARD_KIND) ?? null;
  }

  private arm(): void {
    this.disarm();
    const wait = Math.max(0, this.probeAt - this.d.deps.now().getTime());
    this.timer = setTimeout(() => {
      this.timer = null;
      this.emit('retry');
    }, wait);
    this.timer.unref();
  }

  private disarm(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

/** What a desk that runs model turns asks of the gate. */
export type LoginPort = Pick<LoginGate, 'mayLaunch' | 'settle' | 'on'>;
