import { join } from 'node:path';
import type { Config } from '../../config/config.js';
import type { EnvironmentConfig } from '../../environments/policy.js';
import type { RemoteTenant, TenantCall, TenantLaunch, TenantStanding } from '../../types.js';
import { firstLine } from '../../primitives.js';
import {
  launchDir,
  readExit,
  readTail,
  runnerAlive,
  startRunner,
  type TenantExit,
  type TenantTail,
} from './tenantLog.js';

// → docs/spec/36-remote-validation.md#tenants

export interface TenantRequest {
  environment: string;
  command: string;
  /** What the command receives as `LUBBDUBB_TENANT`. Null where nothing has supplied one yet. */
  tenant: string | null;
}

export interface TenantOutcome {
  /** The name the command answered with, or the one it was handed back. Null means it did not say. */
  tenant: string | null;
  /** Why it did not work, in the words an operator is told. Null on success. */
  detail: string | null;
}

/**
 * What runs each tenant step for an environment, in the words the gate shows, and how a failed
 * provisioning names what failed. Null is a step it does not have.
 */
export interface TenantSteps {
  ensure: string | null;
  reseed: string | null;
  ensureName: string;
}

/** The steps an environment's own commands answer. */
export function commandSteps(validate: EnvironmentConfig['validate']): TenantSteps {
  return {
    ensure: validate?.ensureTenant ?? null,
    reseed: validate?.reseed ?? null,
    ensureName: 'the "ensureTenant" command',
  };
}

/**
 * `ensureTenant` and `reseed`, the two project-supplied commands that touch a tenant. Both are
 * operator-invoked and neither runs per arrival: provisioning is possibly very slow, and reseeding
 * is destructive to the residue an operator may still be reading.
 *
 * A command outlives the harness that started it, so each launch is named by a `TenantLaunch` the
 * caller records, and a later process `follow`s it by that record.
 * → docs/spec/36-remote-validation.md#what-the-gate-shows-while-it-runs
 */
export interface TenantKeeper {
  ensure(request: TenantRequest, launched?: (launch: TenantLaunch) => void): Promise<TenantOutcome>;
  reseed(request: TenantRequest, launched?: (launch: TenantLaunch) => void): Promise<TenantOutcome>;
  /** A launch an earlier process started. Null where it is gone and left no outcome behind. */
  follow(call: TenantCall, request: TenantRequest, launch: TenantLaunch): Promise<TenantOutcome | null>;
  /** The tail of what a launch has printed, stdout and stderr together. */
  tail(environment: string, launch: TenantLaunch): TenantTail;
  /** What answers each step for this environment, as the gate draws it. */
  steps(environment: EnvironmentConfig): TenantSteps;
}

/**
 * `remoteValidation.tenantTimeoutMs`. Not the 30 seconds every other command gets: provisioning or
 * reseeding a tenant is a job of tens of minutes — this document's own account of `ensureTenant` is
 * "possibly very slow, so it is an operator-invoked setup step" — so the ordinary kill would end both
 * commands on every invocation, and the failure presents as a tenant command that will not answer.
 */
const DEFAULT_TENANT_TIMEOUT_MS = 60 * 60 * 1000;
const FOLLOW_POLL_MS = 2_000;

export class CommandTenantKeeper implements TenantKeeper {
  private readonly timeoutMs: number;
  private readonly followPollMs: number;

  constructor(private readonly opts: { repoRoot: string; logRoot: string; timeoutMs?: number; followPollMs?: number }) {
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TENANT_TIMEOUT_MS;
    this.followPollMs = opts.followPollMs ?? FOLLOW_POLL_MS;
  }

  steps(environment: EnvironmentConfig): TenantSteps {
    return commandSteps(environment.validate);
  }

  ensure(request: TenantRequest, launched?: (launch: TenantLaunch) => void): Promise<TenantOutcome> {
    return this.run('ensure', request, launched);
  }

  reseed(request: TenantRequest, launched?: (launch: TenantLaunch) => void): Promise<TenantOutcome> {
    return this.run('reseed', request, launched);
  }

  async follow(call: TenantCall, request: TenantRequest, launch: TenantLaunch): Promise<TenantOutcome | null> {
    const dir = launchDir(this.opts.logRoot, request.environment, launch.id);
    let missed = 0;
    for (;;) {
      const exit = readExit(dir);
      if (exit !== null) return outcome(call, request, exit);
      missed = runnerAlive(dir, launch.pid, Date.now()) ? 0 : missed + 1;
      // Twice, a poll apart: one stale heartbeat can be a machine waking from sleep.
      if (missed >= 2) {
        const late = readExit(dir);
        return late === null ? null : outcome(call, request, late);
      }
      await new Promise((r) => setTimeout(r, this.followPollMs));
    }
  }

  tail(environment: string, launch: TenantLaunch): TenantTail {
    return readTail(launchDir(this.opts.logRoot, environment, launch.id));
  }

  private async run(
    call: TenantCall,
    request: TenantRequest,
    launched?: (launch: TenantLaunch) => void,
  ): Promise<TenantOutcome> {
    const env: NodeJS.ProcessEnv = { ...process.env, LUBBDUBB_ENVIRONMENT: request.environment };
    if (request.tenant !== null) env['LUBBDUBB_TENANT'] = request.tenant;
    const now = Date.now();
    const runner = startRunner({
      root: this.opts.logRoot,
      environment: request.environment,
      command: request.command,
      cwd: this.opts.repoRoot,
      env,
      timeoutMs: this.timeoutMs,
      now,
    });
    launched?.({ id: runner.id, pid: runner.pid, startedAt: new Date(now).toISOString() });
    await runner.exited;
    const exit = readExit(runner.dir);
    if (exit === null)
      return { tenant: null, detail: 'the runner that holds the command ended without recording how it finished.' };
    return outcome(call, request, exit);
  }
}

/**
 * The command names the tenant it provisioned, on the first line of stdout. The harness reads that
 * name and never invents one: environments commonly reap tenants matching a pattern past a short age,
 * so a harness-invented name survives about an hour and its disappearance presents as mysterious mass
 * failure.
 */
function outcome(call: TenantCall, request: TenantRequest, exit: TenantExit): TenantOutcome {
  if (exit.error !== null) return { tenant: null, detail: `the command could not start: ${exit.error}` };
  if (exit.timedOut) return { tenant: null, detail: 'the command was killed after timeout' };
  if (exit.signal !== null) return { tenant: null, detail: `the command was killed after ${exit.signal}` };
  if (exit.code !== 0)
    return {
      tenant: null,
      detail: `the command exited ${String(exit.code ?? 'unknown')}: ${firstLine(exit.stderrHead) ?? 'it printed nothing on stderr'}`,
    };
  if (call === 'reseed') return { tenant: request.tenant, detail: null };
  const named = firstLine(exit.stdoutHead);
  return named === null
    ? {
        tenant: null,
        detail:
          'the command exited 0 and named no tenant. It has to print the tenant it provisioned, ' +
          'because the harness never generates or infers one.',
      }
    : { tenant: named, detail: null };
}

/** Where a deployment's tenant-command logs live: beside the validation resources, which the harness owns. */
export function tenantLogRoot(validationRoot: string): string {
  return join(validationRoot, 'tenant-commands');
}

/** What a `tenantEnv`'s value is read out of. Injected so a test never reads the machine's own. */
export type TenantEnvironment = Record<string, string | undefined>;

/**
 * `remoteValidation.tenants` — an operator's own tenant per environment, read only from the operator
 * layer. It answers only where the environment declares `tenantEnv`.
 * → docs/spec/36-remote-validation.md#an-operators-own-tenant
 */
export type OperatorTenants = NonNullable<Config['remoteValidation']['tenants']>;

interface ResolvedTenant {
  standing: TenantStanding;
  /**
   * The identifier a project-supplied command receives as `LUBBDUBB_TENANT`. It is the same string as
   * `standing.tenant` wherever a shape supplied one, and it never reaches a committed project layer.
   * → docs/spec/30-remote-validation.md
   */
  value: string | null;
}

/**
 * Which tenant this environment has, in whichever of the three shapes it declared, and how old it is.
 *
 * Whichever shape answers, the `key` a run is locked on is the tenant's own name — a `tenantEnv`'s
 * trimmed value included, because a tenant's name is its name. An environment declaring no shape at
 * all locks on the empty string, which is the absence rather than a name the harness made up.
 * → docs/spec/30-remote-validation.md
 */
export function resolveTenant(input: {
  environment: EnvironmentConfig;
  stamped: readonly RemoteTenant[];
  now: number;
  env?: TenantEnvironment;
  operatorTenants?: OperatorTenants;
}): ResolvedTenant {
  const validate = input.environment.validate;
  const freshnessMs = validate?.tenantFreshnessMs ?? null;
  const stamps = input.stamped.filter((t) => t.environment === input.environment.name);

  if (validate?.tenant !== undefined)
    return dated({ tenant: validate.tenant, value: validate.tenant, stamps, freshnessMs, now: input.now });

  if (validate?.tenantEnv !== undefined)
    return fromTenantEnv({ ...input, variable: validate.tenantEnv, stamps, freshnessMs });

  if (validate?.ensureTenant !== undefined || validate?.tenantExtension === true) {
    const provisioned = stamps.find((t) => t.ensuredAt !== null) ?? stamps[0];
    const by =
      validate.ensureTenant === undefined
        ? 'the project\'s extension, through its "ensureTenant" slot,'
        : `its "validate.ensureTenant" command — \`${validate.ensureTenant}\` —`;
    if (provisioned === undefined)
      return {
        value: null,
        standing: noStanding({
          freshnessMs,
          blockedReason:
            `"${input.environment.name}" provisions its tenant on demand and nothing has provisioned one yet. ` +
            `Run ${by} from this goal's sheet, and it will name the tenant every row here is put to.`,
        }),
      };
    return dated({ tenant: provisioned.tenant, value: provisioned.tenant, stamps, freshnessMs, now: input.now });
  }

  return {
    value: null,
    standing: noStanding({ freshnessMs }),
  };
}

/**
 * A per-operator tenant: the variable where it is set, else the operator's own config entry. Either
 * way the name is drawn as itself. A variable set to whitespace alone falls through to the config
 * entry rather than resolving to a blank tenant.
 * → docs/spec/30-remote-validation.md
 */
function fromTenantEnv(input: {
  environment: EnvironmentConfig;
  variable: string;
  stamps: readonly RemoteTenant[];
  freshnessMs: number | null;
  now: number;
  env?: TenantEnvironment;
  operatorTenants?: OperatorTenants;
}): ResolvedTenant {
  const { variable, stamps, freshnessMs, now } = input;
  const tenant = (input.env ?? process.env)[variable]?.trim() ?? '';
  if (tenant !== '') return dated({ tenant, value: tenant, stamps, freshnessMs, now });
  const named = input.operatorTenants?.[input.environment.name]?.trim();
  if (named !== undefined && named !== '') return dated({ tenant: named, value: named, stamps, freshnessMs, now });
  return {
    value: null,
    standing: noStanding({
      tenant: `$${variable}`,
      freshnessMs,
      blockedReason:
        `"${input.environment.name}" takes a tenant each operator names for themselves, and nothing names one ` +
        `here. Set "remoteValidation.tenants": { "${input.environment.name}": "<your tenant's name>" } in ` +
        `lubbdubb.config.json, or export ${variable} — the harness never invents a tenant name, because an ` +
        'invented one is reaped within the hour and its disappearance reads as mass failure.',
    }),
  };
}

function dated(input: {
  tenant: string;
  value: string;
  stamps: readonly RemoteTenant[];
  freshnessMs: number | null;
  now: number;
}): ResolvedTenant {
  const stamp = input.stamps.find((t) => t.tenant === input.tenant);
  const reseededAt = stamp?.reseededAt ?? null;
  const launchedAt = stamp?.reseedLaunchedAt ?? null;
  const ageMs = reseededAt === null ? null : Math.max(0, input.now - Date.parse(reseededAt));
  return {
    value: input.value,
    standing: {
      tenant: input.tenant,
      reseededAt,
      ageMs,
      freshnessMs: input.freshnessMs,
      stale: input.freshnessMs !== null && (ageMs === null || ageMs > input.freshnessMs),
      halfSeeded: launchedAt !== null && (reseededAt === null || launchedAt > reseededAt),
      blockedReason: null,
    },
  };
}

/** A standing with no tenant behind it, or none usable — every qualifier off. */
export function noStanding(over: Partial<TenantStanding> = {}): TenantStanding {
  return {
    tenant: null,
    reseededAt: null,
    ageMs: null,
    freshnessMs: null,
    stale: false,
    halfSeeded: false,
    blockedReason: null,
    ...over,
  };
}

/**
 * What a stale or half-seeded tenant adds to a reading, and all it adds. Staleness is a **qualifier**, never a
 * fourth outcome: a fourth state multiplies against every row kind and every environment and needs
 * teaching to every consumer, where "failed, against a tenant 19 days old, beyond the declared 7-day
 * window" tells the reader everything without touching the state machine.
 */
export function tenantNote(standing: TenantStanding): string | null {
  const said: string[] = [];
  if (standing.halfSeeded) said.push('whose last reseed did not finish, so its data may be half-seeded');
  if (standing.stale) {
    const window = standing.freshnessMs === null ? null : days(standing.freshnessMs);
    const age = standing.ageMs === null ? 'never reseeded' : `${days(standing.ageMs)} old`;
    said.push(`${age}${window === null ? '' : `, beyond the declared ${window} window`}`);
  }
  return standing.tenant === null || said.length === 0 ? null : `against \`${standing.tenant}\`, ${said.join('; ')}`;
}

function days(ms: number): string {
  const n = Math.max(1, Math.round(ms / 86_400_000));
  return `${String(n)} day${n === 1 ? '' : 's'}`;
}
