import type { ValidationCheck, ValidationStep, ValidationStepKind } from '../types.js';
import { harnessReadable } from '../environments/watchSource.js';
import { declaresTenant } from '../environments/policy.js';

// → docs/spec/20-validation.md#the-test-plan

export const STEP_KINDS: readonly ValidationStepKind[] = [
  'browser',
  'suite',
  'screenshot',
  'state',
  'signal',
  'measure',
  'manual',
];

/**
 * What the deployment declares it can drive, folded once across every configured environment. This
 * is the whole of what decides who carries a step: a step whose kind nothing here permits is a step
 * the fleet cannot carry, which is a fact about the configuration rather than a nomination.
 * → docs/spec/20-validation.md#who-carries-a-step
 */
export interface StepCapabilities {
  /** Some environment declares a `validate.browser` block. */
  browser: boolean;
  /** Some environment declares `validate.state.run`. */
  state: boolean;
  /** Some environment declares a watch source the harness runs. */
  observe: boolean;
  /** Some environment names a tenant — a literal, a variable, an `ensureTenant` command or the project's extension. */
  tenant: boolean;
}

/**
 * No environment declares anything, which is every deployment that has not configured one — and the
 * reading a check set authored through a transport that was handed no configuration gets. Every step
 * is a person's, which is the direction this must fail in: a check whose steps are a person's is on
 * the sheet and waiting, where one wrongly assigned to a fleet that cannot carry it is dispatched,
 * held, and blocking nothing.
 */
export const NO_STEP_CAPABILITIES: StepCapabilities = { browser: false, state: false, observe: false, tenant: false };

interface CapabilityEnvironment {
  watch?: Parameters<typeof harnessReadable>[0];
  validate?: {
    tenant?: string;
    tenantEnv?: string;
    ensureTenant?: string;
    tenantExtension?: true;
    browser?: unknown;
    state?: { run?: string };
  };
}

export function stepCapabilities(environments: readonly CapabilityEnvironment[]): StepCapabilities {
  const caps = { ...NO_STEP_CAPABILITIES };
  for (const env of environments) {
    const validate = env.validate;
    if (validate === undefined) continue;
    if (validate.browser !== undefined) caps.browser = true;
    if (typeof validate.state?.run === 'string' && validate.state.run.trim() !== '') caps.state = true;
    if (declaresTenant(validate)) caps.tenant = true;
    if (harnessReadable(env.watch)) caps.observe = true;
  }
  return caps;
}

/**
 * Why a step of this kind is a person's, naming the configuration that would have made it the
 * fleet's — never "unsupported". An operator meeting a check every step of which came back to them
 * is entitled to read which block they have not written. Null is a step the fleet carries.
 */
function stepFault(kind: ValidationStepKind, caps: StepCapabilities): string | null {
  switch (kind) {
    case 'manual':
      return 'a manual step is a person’s by definition — it is the thing the fleet cannot do.';
    case 'browser':
      // It navigates, uploads and clicks, so it acts on the environment; and the harness never
      // generates or infers a tenant, so a step that writes with none has nowhere to write.
      if (!caps.browser)
        return 'no environment declares a "validate.browser" block, so nothing here can drive the application.';
      if (!caps.tenant)
        return (
          'a browser step acts on the environment and no environment names a tenant — a literal "validate.tenant", ' +
          'a "validate.tenantEnv" naming the variable that carries one, or a "validate.ensureTenant" command.'
        );
      return null;
    case 'suite':
    case 'screenshot':
      return caps.browser
        ? null
        : 'no environment declares a "validate.browser" block, so nothing here runs the project’s browser suite.';
    case 'state':
      return caps.state
        ? null
        : 'no environment declares a "validate.state.run" command, so nothing here reads the deployed store.';
    case 'signal':
    case 'measure':
      return caps.observe
        ? null
        : 'no environment declares a watch source the harness runs — a "watch.observe" command, or a "harness" ' +
            'source in "watch.sources" — so nothing here reads logs, error records or metrics.';
  }
}

interface DeclaredStep {
  kind: ValidationStepKind;
  do: string;
  area?: string | undefined;
  expects?: string[] | undefined;
  when?: 'inline' | 'deferred' | undefined;
  script?: string | undefined;
}

/**
 * The authored steps with their assignment resolved. `when` is the author's for a `manual` step —
 * inline and deferred read identically in a list and are not the same thing — and is `inline` for
 * every other kind, which is what "in order" means for a step that runs.
 */
export function resolveSteps(declared: readonly DeclaredStep[], caps: StepCapabilities): ValidationStep[] {
  return declared.map((step) => {
    const fault = stepFault(step.kind, caps);
    return {
      kind: step.kind,
      do: step.do,
      area: step.kind === 'suite' ? (step.area ?? null) : null,
      expects: step.kind === 'suite' ? (step.expects ?? null) : null,
      when: step.kind === 'manual' ? (step.when ?? 'inline') : 'inline',
      script: step.kind === 'browser' ? (step.script ?? null) : null,
      scriptSweptAt: null,
      actor: fault === null ? ('fleet' as const) : ('human' as const),
      why: fault,
    };
  });
}

/**
 * The check's area: the first `suite` step that names one, and nothing else. It is no longer
 * inherited from the `coverage` of a test part the check happens to `covers` — inheritance made a
 * check automatable by accident, a `covers` entry being a bibliography rather than a decision about
 * what runs. → docs/spec/36-remote-validation.md#how-a-check-comes-to-have-an-area
 */
export function stepArea(steps: readonly ValidationStep[]): string | null {
  for (const step of steps) {
    if (step.kind === 'suite' && step.area !== null && step.area !== '') return step.area;
  }
  return null;
}

/**
 * The concrete spec names the check expects its area to run: the first `suite` step that names any.
 * An empty list normalises to null, because an author who wrote `expects: []` named no expectation
 * and did not say the area runs nothing — the two readings are a pass and a block apart.
 * → docs/spec/36-remote-validation.md#an-expected-spec-the-runner-does-not-offer
 */
export function stepExpects(steps: readonly ValidationStep[]): string[] | null {
  for (const step of steps) {
    const expects = step.expects ?? null;
    if (step.kind === 'suite' && expects !== null && expects.length > 0) return expects;
  }
  return null;
}

/**
 * The check's one-off script: the first `browser` step that carries one. It is the browser-shaped
 * member of the query column — unreviewed, tenant-scoped, written for this check and never in a pull
 * request — and it is the reason a check with **no** `area` can still be run by the fleet: a suite
 * area selects reviewed code, and this is the other instrument entirely.
 *
 * It is never folded with the area. A check may declare both, and they are two different pieces of
 * evidence about the same goal rather than one that stands in for the other.
 * → docs/spec/36-remote-validation.md#the-one-off-script
 */
export function stepScript(steps: readonly ValidationStep[]): string | null {
  for (const step of steps) {
    if (step.kind === 'browser' && step.script !== null && step.script !== '') return step.script;
  }
  return null;
}

/**
 * Whether the fleet's own agent is the instrument here: a `browser` step it carries, with no `suite`
 * area and no one-off script. The precedence is the report fold's, exactly — an area is a `spec`
 * reading and a script is a `script` one, and a check declaring either is that instrument's rather
 * than this one's — because two copies of it would count one thing at the press and write another at
 * the report.
 *
 * A `browser` step is only the fleet's where `resolveSteps` gave it to them; with no `validate.browser`
 * block, or no tenant to act inside, it is already a person's and names the declaration that would
 * have carried it. → docs/spec/20-validation.md#who-carries-a-step
 */
export function stepDriven(steps: readonly ValidationStep[]): boolean {
  if (stepArea(steps) !== null || stepScript(steps) !== null) return false;
  return steps.some((step) => step.kind === 'browser' && step.actor === 'fleet');
}

/**
 * The steps with every one-off script removed, each stamped where its source was. The stamp is the
 * whole of what makes this reversible to read: a `browser` step that reads *its script was swept on
 * the 3rd* is not the same row as one a person always drove, and a sweep that simply nulled the
 * field would rewrite how a green row was earned. Returns null where there was nothing to remove, so
 * the caller writes nothing.
 * → docs/spec/36-remote-validation.md#the-one-off-script
 */
export function sweptScripts(steps: readonly ValidationStep[], at: string): ValidationStep[] | null {
  if (!steps.some((step) => step.script !== null)) return null;
  return steps.map((step) => (step.script === null ? step : { ...step, script: null, scriptSweptAt: at }));
}

/**
 * Whether this check hands a screen back — a `screenshot` step, which captures and asserts nothing.
 * Where the check asserts nothing else it reaches `captured`, and a person says what it becomes;
 * where it also asserts, the assertion decides and the screen rides as evidence.
 * → docs/spec/36-remote-validation.md#handing-a-screen-back-to-look-at
 */
export function handsBackAScreen(steps: readonly ValidationStep[]): boolean {
  return steps.some((step) => step.kind === 'screenshot');
}

/**
 * Where a fleet dispatch stops. An **inline** person's step segments the check: no agent holds a
 * browser session across a person's day, so a check carrying one is really two runs with a wait
 * between them, and the dispatch runs as far as the boundary and hands back with what it has.
 *
 * A **deferred** person's step costs the sequence nothing and is not a boundary — the run completes
 * and somebody looks afterwards.
 * → docs/spec/20-validation.md#an-inline-person-and-a-deferred-one-are-not-the-same-step
 */
export function segmentBoundary(steps: readonly ValidationStep[]): number | null {
  const at = steps.findIndex((step) => step.actor === 'human' && step.when === 'inline');
  return at === -1 ? null : at;
}

/**
 * Whether the fleet can carry this check's first segment at all, and so whether dispatching it means
 * anything. A check with **no** steps answers null — there is nothing but the planner's nomination
 * to go on there, which is `fleetCandidate`'s remaining meaning and the operator's press to settle.
 *
 * A first step that is already a person's is the check that can never execute: dispatched, held,
 * blocking nothing. It is the quietest way for a check to be lost, so it answers false and the
 * dispatch rule declines rather than sending an agent to sit in front of it.
 */
export function fleetCanStart(steps: readonly ValidationStep[]): boolean | null {
  if (steps.length === 0) return null;
  return steps[0]?.actor === 'fleet';
}

/**
 * Whether the planner's own nomination makes the check the fleet's when it is written: it nominated
 * it, and every step it declares is one the configuration gives to the fleet. A check with no steps
 * never qualifies — there is only prose to go on, and the operator's press still settles it.
 * → docs/spec/20-validation.md#who-runs-a-check
 */
export function plannerAssignsFleet(check: Pick<ValidationCheck, 'fleetCandidate' | 'steps'>): boolean {
  return check.fleetCandidate && check.steps.length > 0 && check.steps.every((step) => step.actor === 'fleet');
}

/**
 * Whether a remote sheet run carries this check: one of its steps names an instrument the
 * environment's runner holds. Rule `validate-check`'s agent has no browser, so a check the sheet
 * carries is never sent to it. → docs/spec/36-remote-validation.md#a-row-no-press-can-read
 */
export function sheetCarries(steps: readonly ValidationStep[]): boolean {
  return stepArea(steps) !== null || stepScript(steps) !== null || handsBackAScreen(steps) || stepDriven(steps);
}

/** Whether the fleet holds this check, unrun, so no person owes it a reading. */
export function fleetHolds(check: Pick<ValidationCheck, 'actor' | 'state' | 'steps'>): boolean {
  return check.actor === 'fleet' && check.state === 'unrun' && fleetCanStart(check.steps) !== false;
}

/** Whether rule `validate-check` will take this check, so the bench does not have to. */
export function fleetWillRun(check: Pick<ValidationCheck, 'actor' | 'state' | 'steps'>): boolean {
  return fleetHolds(check) && !sheetCarries(check.steps.filter((step) => step.actor === 'fleet'));
}
