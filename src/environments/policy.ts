import type { EnvironmentGate, RemoteRowKind } from '../types.js';
import { QUERY_URL_TOKENS } from './watchQueryUrl.js';
import { SINCE_TOKEN } from '../appErrors/report.js';
import { FINGERPRINT_TOKEN } from '../appErrors/detailCommand.js';
import { validateAt, validateErrorsExtension, validateTagRelease, validateWatchExtension } from './readingPolicy.js';
import { WATCH_SOURCE_LANGUAGES, WATCH_SOURCE_RUNNERS, type WatchSourceConfig } from './watchSource.js';

// → docs/spec/24-environments.md

export interface EnvironmentConfig {
  name: string;
  at?: string;
  /** The project's extension says which commit this environment is at. → docs/spec/24-environments.md#from-the-projects-extension */
  atExtension?: true;
  group?: string;
  health?: string;
  arrival?: EnvironmentArrival;
  watch?: EnvironmentWatch;
  validate?: EnvironmentValidate;
  errors?: EnvironmentErrors;
}

interface EnvironmentErrors {
  list?: string;
  detail?: string;
  /** The project's extension lists the error groups and answers the detail. → docs/spec/39-app-errors.md#from-the-projects-extension */
  extension?: true;
}

const REMOTE_ROW_KINDS: readonly RemoteRowKind[] = ['check', 'state'];

/**
 * Row kinds a sheet no longer has: the watch's signals and measures are read by the window and drawn on
 * the page, never asked again as sheet rows. Named in a deployment's `permits`, each is dropped with a
 * warning rather than refused, because refusing would stop the harness booting over a word that now
 * means nothing. → docs/spec/36-remote-validation.md#the-watch-is-not-on-the-sheet
 */
const RETIRED_ROW_KINDS: readonly string[] = ['signal', 'measure'];

interface EnvironmentValidate {
  permits: RemoteRowKind[];
  tenant?: string;
  tenantEnv?: string;
  ensureTenant?: string;
  /** The project's extension provisions and reseeds the tenant. → docs/spec/36-remote-validation.md#a-tenant-from-the-projects-extension */
  tenantExtension?: true;
  reseed?: string;
  tenantFreshnessMs?: number;
  instruction?: string;
  browser?: EnvironmentValidateBrowser;
  state?: { run: string };
}

interface EnvironmentValidateBrowser {
  runner: string;
  listSelectors?: string;
  profile?: string;
  publishArtefacts?: string;
}

interface EnvironmentWatch {
  observe?: string;
  /** The project's extension answers this environment's readings and exposure. → docs/spec/29-post-deploy-watch.md#from-the-projects-extension */
  extension?: true;
  sources?: Record<string, WatchSourceConfig>;
  schema?: string;
  describe?: string;
  forMs?: number;
  operatorGraceMs?: number;
  holds?: EnvironmentGate[];
  queryUrl?: string;
  exposure?: EnvironmentWatchExposure;
}

interface EnvironmentWatchExposure {
  command?: string;
  atLeast?: number;
  waitMs?: number;
}

const ENVIRONMENT_GATES: readonly EnvironmentGate[] = ['validate', 'close_out'];

interface EnvironmentArrival {
  opens?: EnvironmentGate[];
  comment?: boolean;
  workItemState?: string;
  tagRelease?: boolean;
}

/**
 * `remoteValidation.tenants`. An entry for an environment that takes no operator tenant would be read
 * by nothing, so it is refused rather than left to look like it works.
 * → docs/spec/36-remote-validation.md#an-operators-own-tenant
 */
export function validateOperatorTenants(tenants: unknown, environments: readonly EnvironmentConfig[]): void {
  if (tenants === undefined) return;
  if (typeof tenants !== 'object' || tenants === null || Array.isArray(tenants))
    throw new Error(
      'remoteValidation.tenants: must be an object naming your own tenant per environment, e.g. { "hallway": "adam" }.',
    );
  for (const [name, tenant] of Object.entries(tenants)) {
    const where = `remoteValidation.tenants["${name}"]`;
    if (isBlank(tenant))
      throw new Error(
        `${where}: must be a non-empty tenant name. The harness never generates or infers a tenant, so an ` +
          'empty one names nothing it could fall back to.',
      );
    const environment = environments.find((e) => e.name === name);
    if (environment === undefined)
      throw new Error(`${where}: no environment is named "${name}", so this tenant would be read by nothing.`);
    if (environment.validate?.tenantEnv === undefined)
      throw new Error(
        `${where}: "${name}" does not take a per-operator tenant — only an environment declaring ` +
          '"validate.tenantEnv" reads one from here, so this entry would be read by nothing.',
      );
  }
}

export function validateEnvironments(environments: EnvironmentConfig[]): void {
  if (!Array.isArray(environments))
    throw new Error('environments: must be a list of {name, at} entries — one per environment to probe.');
  const seen = new Set<string>();
  environments.forEach((env, i) => {
    const where = `environments[${i}]`;
    if (typeof env.name !== 'string' || env.name.trim() === '')
      throw new Error(`${where}: "name" must be a non-empty name — it is the key every reading is stored against.`);
    if (seen.has(env.name))
      throw new Error(
        `${where}: "${env.name}" is declared twice. Readings are keyed on the name, so the second command would ` +
          "overwrite the first's answers rather than adding an environment.",
      );
    seen.add(env.name);
    if ('command' in env)
      throw new Error(
        `${where} ("${env.name}"): "command" is no longer read. An environment now names the commit it is *at* — ` +
          'replace it with "at", a command printing the deployed commit, and the harness answers every landing from it.',
      );
    validateAt(env, `${where} ("${env.name}")`);
    if (env.health !== undefined && (typeof env.health !== 'string' || env.health.trim() === ''))
      throw new Error(
        `${where} ("${env.name}"): "health" must be a non-empty command printing a {"state": …} report, ` +
          'or be left out — with none, this environment is observed for reach and draws no health row.',
      );
    if (env.group !== undefined && (typeof env.group !== 'string' || env.group.trim() === ''))
      throw new Error(
        `${where} ("${env.name}"): "group" must be a non-empty name — the one place these environments are ` +
          'read as, or be left out, and this environment stands on its own.',
      );
    validateErrors(env.errors, `${where} ("${env.name}")`);
    validateTagRelease(env, `${where} ("${env.name}")`);
    validateArrival(env.arrival, `${where} ("${env.name}")`);
    validateWatch(env, `${where} ("${env.name}")`);
    validateValidate(env.validate, `${where} ("${env.name}")`);
  });
  validateGroups(environments);
}

/**
 * A group is one place made of several environments, so the two things that make an arrival
 * *mean* something have to agree across it — otherwise the group opens a gate the operator
 * thinks the whole of it guards. Both checks are loud because both failures are silent.
 * → docs/spec/24-environments.md#groups
 */
function validateGroups(environments: EnvironmentConfig[]): void {
  const names = new Set(environments.map((e) => e.name));
  const arrivals = new Map<string, { name: string; arrival: string }>();
  for (const env of environments) {
    const group = env.group;
    if (group === undefined) continue;
    if (names.has(group))
      throw new Error(
        `environments ("${env.name}"): "group" is "${group}", which is also an environment's own name. ` +
          'A band is drawn and gated under its name, so the two would be one row standing for two different ' +
          'things — name the group something no environment is called.',
      );
    const arrival = JSON.stringify(env.arrival ?? null);
    const first = arrivals.get(group);
    if (first === undefined) {
      arrivals.set(group, { name: env.name, arrival });
      continue;
    }
    if (first.arrival !== arrival)
      throw new Error(
        `environments ("${env.name}"): group "${group}" is declared by "${first.name}" with a different ` +
          '"arrival" block. A group arrives when every one of its environments holds the work, so one member ' +
          'opening a gate the others do not is the gate opening on part of the place — every member of a ' +
          'group declares the same "arrival".',
      );
  }
}

function validateErrors(errors: EnvironmentConfig['errors'], where: string): void {
  if (errors === undefined) return;
  if (typeof errors !== 'object' || errors === null || Array.isArray(errors))
    throw new Error(`${where}: "errors" must be an object — {"list": "./scripts/errors.sh {since}"}.`);
  if (errors.extension !== undefined) {
    validateErrorsExtension(errors, where);
    return;
  }
  if (typeof errors.list !== 'string' || errors.list.trim() === '')
    throw new Error(
      `${where}: "errors.list" must be a non-empty command printing a JSON list of error groups, or "errors" ` +
        'must be left out — with none, nobody is asked what has gone wrong here.',
    );
  if (!errors.list.includes(SINCE_TOKEN))
    throw new Error(
      `${where}: "errors.list" carries no ${SINCE_TOKEN}. Every read is bounded by the instant the last one ` +
        'reached, and a command that ignores it counts old errors as new on every read.',
    );
  validateErrorDetail(errors.detail, where);
}

function validateErrorDetail(detail: unknown, where: string): void {
  if (detail === undefined) return;
  if (typeof detail !== 'string' || detail.trim() === '')
    throw new Error(
      `${where}: "errors.detail" must be a non-empty command printing what more the telemetry holds on one error ` +
        'group, or be left out — with none, the triage agent reads only the stored sample.',
    );
  if (detail.includes(FINGERPRINT_TOKEN))
    throw new Error(
      `${where}: "errors.detail" carries ${FINGERPRINT_TOKEN}, and the fingerprint is never put into a command's ` +
        'text — it comes from telemetry, and a shell would read it. Read it from the LUBBDUBB_ERROR_FINGERPRINT ' +
        'environment variable instead.',
    );
}

function validateArrival(arrival: EnvironmentArrival | undefined, where: string): void {
  if (arrival === undefined) return;
  if (typeof arrival !== 'object' || arrival === null || Array.isArray(arrival))
    throw new Error(`${where}: "arrival" must be an object — {"opens": [...], "comment": true}.`);
  if (arrival.comment !== undefined && typeof arrival.comment !== 'boolean')
    throw new Error(`${where}: "arrival.comment" must be true or false.`);
  if (
    arrival.workItemState !== undefined &&
    (typeof arrival.workItemState !== 'string' || arrival.workItemState.trim() === '')
  )
    throw new Error(
      `${where}: "arrival.workItemState" must be a non-empty tracker state — the column a work item moves to ` +
        'when its goal arrives here — or be left out.',
    );
  if (arrival.opens !== undefined) validateArrivalOpens(arrival.opens, where);
  if (
    arrival.opens === undefined &&
    arrival.comment !== true &&
    arrival.workItemState === undefined &&
    arrival.tagRelease !== true
  )
    throw new Error(
      `${where}: "arrival" declares nothing. Name what arriving here opens, set "comment": true, name the ` +
        '"workItemState" a work item moves to, or set "tagRelease": true — or drop it, and the environment is ' +
        'observed and nothing more.',
    );
}

function validateArrivalOpens(opens: NonNullable<EnvironmentArrival['opens']>, where: string): void {
  if (!Array.isArray(opens))
    throw new Error(`${where}: "arrival.opens" must be a list of ${ENVIRONMENT_GATES.join(' / ')}.`);
  if (opens.length === 0)
    throw new Error(
      `${where}: "arrival.opens" is empty. It reads as a gate and opens nothing — drop it, or name ` +
        `${ENVIRONMENT_GATES.join(' / ')}.`,
    );
  for (const gate of opens)
    if (!ENVIRONMENT_GATES.includes(gate))
      throw new Error(
        `${where}: "${String(gate)}" is not an obligation the harness files. ` +
          `"arrival.opens" names ${ENVIRONMENT_GATES.join(' / ')}.`,
      );
}

function validateWatch(env: EnvironmentConfig, where: string): void {
  const watch = env.watch;
  if (watch === undefined) {
    if ('describe' in env)
      throw new Error(
        `${where}: "describe" belongs inside "watch", beside the "observe" command it describes the schema for.`,
      );
    return;
  }
  if (typeof watch !== 'object' || watch === null || Array.isArray(watch))
    throw new Error(`${where}: "watch" must be an object — {"observe": "...", "schema": "..."}.`);
  validateWatchAnswers(watch, where);
  if (watch.describe !== undefined && (typeof watch.describe !== 'string' || watch.describe.trim() === ''))
    throw new Error(`${where}: "watch.describe" must be a non-empty command, or be left out.`);
  if (watch.forMs !== undefined && !isPositiveMs(watch.forMs))
    throw new Error(
      `${where}: "watch.forMs" must be a positive number of milliseconds — how long a window stays open.`,
    );
  if (watch.operatorGraceMs !== undefined && !isPositiveMs(watch.operatorGraceMs))
    throw new Error(
      `${where}: "watch.operatorGraceMs" must be a positive number of milliseconds — how long a reading only a ` +
        'person can take stays asked for after its window closes.',
    );
  validateWatchQueryUrl(watch.queryUrl, where);
  if (watch.holds !== undefined) validateWatchHolds(watch.holds, where);
  if (watch.exposure !== undefined) validateWatchExposure(watch.exposure, where, watch.extension === true);
}

function validateWatchAnswers(watch: EnvironmentWatch, where: string): void {
  if (watch.extension !== undefined) validateWatchExtension(watch, where);
  if (watch.sources !== undefined) {
    validateWatchSources(watch, where);
    return;
  }
  if (watch.extension === true) return;
  if (typeof watch.observe !== 'string' || watch.observe.trim() === '')
    throw new Error(
      `${where}: "watch.observe" must be a non-empty command that answers a declared query, or "watch.sources" ` +
        'must name the sources this environment answers from. An empty one leaves every check on this ' +
        'environment unanswerable forever.',
    );
}

function validateWatchSources(watch: EnvironmentWatch, where: string): void {
  if (watch.observe !== undefined)
    throw new Error(
      `${where}: "watch" declares both "observe" and "sources". "observe" is the shorthand for one source, so ` +
        'the two are two answers to one question — move the command into a source and drop "observe".',
    );
  if (watch.queryUrl !== undefined)
    throw new Error(
      `${where}: "watch.queryUrl" beside "watch.sources" is read by nothing — a link is a source's own, so put ` +
        'it on the source whose queries it runs.',
    );
  const sources = watch.sources;
  if (typeof sources !== 'object' || sources === null || Array.isArray(sources))
    throw new Error(`${where}: "watch.sources" must be an object naming each source — {"logs": {...}}.`);
  const names = Object.keys(sources);
  if (names.length === 0)
    throw new Error(
      `${where}: "watch.sources" is empty. It reads as a watch and can answer nothing — name a source, or drop ` +
        'the "watch" block.',
    );
  for (const name of names)
    validateWatchSource(name, sources[name]!, `${where} "watch.sources.${name}"`, watch.extension === true);
}

function validateWatchSource(name: string, source: WatchSourceConfig, where: string, extension: boolean): void {
  if (name.trim() === '' || /\s/.test(name))
    throw new Error(`${where}: a source name must be a non-empty word — it is what a check names.`);
  if (typeof source !== 'object' || source === null || Array.isArray(source))
    throw new Error(`${where}: must be an object — {"language": "kql", "runBy": "harness", "observe": "..."}.`);
  if (!WATCH_SOURCE_LANGUAGES.includes(source.language))
    throw new Error(
      `${where}: "language" is ${JSON.stringify(source.language)}, and a source's language is one of ` +
        `${WATCH_SOURCE_LANGUAGES.join(' / ')} — it is what the refusals on a query's shape read.`,
    );
  if (!WATCH_SOURCE_RUNNERS.includes(source.runBy))
    throw new Error(`${where}: "runBy" must be ${WATCH_SOURCE_RUNNERS.join(' or ')} — who can put a query to it.`);
  if (!extension && source.runBy === 'harness' && (typeof source.observe !== 'string' || source.observe.trim() === ''))
    throw new Error(
      `${where}: a source the harness runs needs a non-empty "observe" command. Without one every check that ` +
        'names it is unanswerable forever.',
    );
  if (source.runBy === 'operator' && source.observe !== undefined)
    throw new Error(
      `${where}: a source run by the operator declares no "observe" — the harness never spawns anything for ` +
        'it, so the command would be read by nothing. Make it "runBy": "harness", or drop the command.',
    );
  validateWatchQueryUrl(source.queryUrl, where, 'queryUrl');
}

function validateWatchExposure(exposure: EnvironmentWatchExposure, where: string, extension: boolean): void {
  if (typeof exposure !== 'object' || exposure === null || Array.isArray(exposure))
    throw new Error(`${where}: "watch.exposure" must be an object — {"command": "...", "atLeast": 0.9}.`);
  if (!extension && (typeof exposure.command !== 'string' || exposure.command.trim() === ''))
    throw new Error(
      `${where}: "watch.exposure.command" must be a non-empty command that says what share of traffic runs a ` +
        'build carrying the commits in LUBBDUBB_WATCH_COMMITS.',
    );
  const floor = exposure.atLeast;
  if (floor !== undefined && (typeof floor !== 'number' || !Number.isFinite(floor) || floor <= 0 || floor > 1))
    throw new Error(
      `${where}: "watch.exposure.atLeast" must be a share above 0 and at most 1 — the exposure below which a ` +
        'reading is unknown.',
    );
  if (exposure.waitMs !== undefined && !isPositiveMs(exposure.waitMs))
    throw new Error(
      `${where}: "watch.exposure.waitMs" must be a positive number of milliseconds — how long a window waits ` +
        'for the rollout before it settles unread.',
    );
}

function validateWatchHolds(holds: NonNullable<EnvironmentWatch['holds']>, where: string): void {
  if (!Array.isArray(holds))
    throw new Error(`${where}: "watch.holds" must be a list of ${ENVIRONMENT_GATES.join(' / ')}.`);
  for (const gate of holds)
    if (!ENVIRONMENT_GATES.includes(gate))
      throw new Error(
        `${where}: "${String(gate)}" is not an obligation the harness files, so holding it holds nothing. ` +
          `"watch.holds" names ${ENVIRONMENT_GATES.join(' / ')}.`,
      );
}

function isPositiveMs(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function validateWatchQueryUrl(queryUrl: string | undefined, where: string, field = 'watch.queryUrl'): void {
  if (queryUrl === undefined) return;
  if (typeof queryUrl !== 'string' || queryUrl.trim() === '')
    throw new Error(`${where}: "${field}" must be a non-empty URL template, or be left out.`);
  if (!QUERY_URL_TOKENS.some((token) => queryUrl.includes(token)))
    throw new Error(
      `${where}: "${field}" carries none of ${QUERY_URL_TOKENS.join(' / ')}, so every check would link to ` +
        'the same page with nothing of its own query in it.',
    );
}

const TENANT_SHAPES = ['tenant', 'tenantEnv', 'ensureTenant', 'tenantExtension'] as const;

/** Whether a `validate` block names a tenant in any of its shapes. */
export function declaresTenant(validate: Partial<Record<(typeof TENANT_SHAPES)[number], unknown>>): boolean {
  return TENANT_SHAPES.some((shape) => validate[shape] !== undefined);
}

function commandFields(validate: EnvironmentValidate): { path: string; value: unknown }[] {
  return [
    { path: 'ensureTenant', value: validate.ensureTenant },
    { path: 'reseed', value: validate.reseed },
    { path: 'browser.runner', value: validate.browser?.runner },
    { path: 'browser.listSelectors', value: validate.browser?.listSelectors },
    { path: 'browser.profile', value: validate.browser?.profile },
    { path: 'browser.publishArtefacts', value: validate.browser?.publishArtefacts },
    { path: 'state.run', value: validate.state?.run },
  ];
}

function validateValidate(validate: EnvironmentValidate | undefined, where: string): void {
  if (validate === undefined) return;
  if (typeof validate !== 'object' || validate === null || Array.isArray(validate))
    throw new Error(`${where}: "validate" must be an object — {"permits": ["state"], "state": {"run": "..."}}.`);

  validatePermits(validate.permits, where);
  validate.permits = withoutRetiredKinds(validate.permits, where);
  validateValidateStrings(validate, where);
  validateRunnable(validate, where);
  validateTenantShape(validate, where);
}

function withoutRetiredKinds(permits: RemoteRowKind[], where: string): RemoteRowKind[] {
  const retired = permits.filter((kind) => RETIRED_ROW_KINDS.includes(kind));
  if (retired.length === 0) return permits;
  console.warn(
    `[lubbdubb] ${where}: "validate.permits" names ${retired.join(', ')}, which a sheet no longer has — the ` +
      'watch reads them and the page draws its readings. Ignoring it; delete the name.',
  );
  return permits.filter((kind) => !RETIRED_ROW_KINDS.includes(kind));
}

function validatePermits(permits: RemoteRowKind[], where: string): void {
  if (!Array.isArray(permits))
    throw new Error(
      `${where}: "validate.permits" must be a list of ${REMOTE_ROW_KINDS.join(' / ')} — the row kinds this ` +
        'environment may be asked for.',
    );
  if (permits.length === 0)
    throw new Error(
      `${where}: "validate.permits" is empty. It reads as a configuration and permits nothing, so every row ` +
        `would come back blocked forever — name ${REMOTE_ROW_KINDS.join(' / ')}, or drop the "validate" block.`,
    );
  for (const kind of permits)
    if (!REMOTE_ROW_KINDS.includes(kind) && !RETIRED_ROW_KINDS.includes(kind))
      throw new Error(
        `${where}: "${String(kind)}" is not a row kind a sheet has. ` +
          `"validate.permits" names ${REMOTE_ROW_KINDS.join(' / ')}.`,
      );
}

function validateValidateStrings(validate: EnvironmentValidate, where: string): void {
  for (const path of ['tenant', 'tenantEnv'] as const) {
    if (isBlank(validate[path]))
      throw new Error(
        `${where}: "validate.${path}" must be a non-empty name, or be left out. The harness never generates ` +
          'or infers a tenant identifier, so an empty one names nothing it could fall back to.',
      );
  }

  if (isBlank(validate.instruction))
    throw new Error(
      `${where}: "validate.instruction" must be non-empty text, or be left out — what a run agent is told ` +
        'about reaching this environment: which account to sign in as, and how.',
    );

  for (const { path, value } of commandFields(validate))
    if (isBlank(value))
      throw new Error(
        `${where}: "validate.${path}" must be a non-empty command, or be left out. An empty one answers ` +
          'nothing, and the row it would have run is blocked with no way to say why.',
      );
}

/** Set, and not a non-empty string. Left out is not blank. */
function isBlank(value: unknown): boolean {
  return value !== undefined && (typeof value !== 'string' || value.trim() === '');
}

function validateRunnable(validate: EnvironmentValidate, where: string): void {
  if (validate.permits.includes('check') && validate.browser === undefined)
    throw new Error(
      `${where}: "validate.permits" names "check" and there is no "validate.browser" block. A kind permitted ` +
        'with nothing able to run it is every row of that kind blocked, forever — declare the runner, or drop ' +
        '"check" from "permits".',
    );
  if (validate.permits.includes('state') && (validate.state === undefined || typeof validate.state.run !== 'string'))
    throw new Error(
      `${where}: "validate.permits" names "state" and there is no "validate.state.run" command. A kind ` +
        'permitted with nothing able to run it is every row of that kind blocked, forever — declare the ' +
        'command, or drop "state" from "permits".',
    );
  if (validate.browser !== undefined && validate.browser.listSelectors === undefined)
    throw new Error(
      `${where}: "validate.browser" declares a runner and no "listSelectors". The run's own listing step ` +
        'asks the deployed runner which selectors it offers, from a checkout pinned to the commit that ' +
        'environment is running, and without it no row can be read against what the runner actually holds.',
    );
}

function validateTenantShape(validate: EnvironmentValidate, where: string): void {
  validateTenantExtension(validate, where);
  const shapes = TENANT_SHAPES.filter((shape) => validate[shape] !== undefined);
  if (shapes.length > 1)
    throw new Error(
      `${where}: "validate" declares ${shapes.map((s) => `"${s}"`).join(' and ')} — two answers to one ` +
        'question. A tenant is a literal "tenant", a "tenantEnv" naming the variable that carries one, an ' +
        '"ensureTenant" command that provisions one, or "tenantExtension": true. Name exactly one.',
    );
  if (shapes.length === 0) {
    if (validate.reseed !== undefined)
      throw new Error(
        `${where}: "validate.reseed" reseeds a tenant and no tenant of any shape is declared. Name a ` +
          '"tenant", a "tenantEnv" or an "ensureTenant" — or drop the reseed.',
      );
    if (validate.tenantFreshnessMs !== undefined)
      throw new Error(
        `${where}: "validate.tenantFreshnessMs" is freshness about nothing — no tenant of any shape is ` +
          'declared here. Name a "tenant", a "tenantEnv" or an "ensureTenant", or drop it.',
      );
  }
  if (validate.tenantFreshnessMs !== undefined && !isPositiveMs(validate.tenantFreshnessMs))
    throw new Error(
      `${where}: "validate.tenantFreshnessMs" must be a positive number of milliseconds — how old a tenant ` +
        'may be before a reading against it is drawn as stale.',
    );
}

function validateTenantExtension(validate: EnvironmentValidate, where: string): void {
  const value: unknown = validate.tenantExtension;
  if (value !== undefined && value !== true)
    throw new Error(
      `${where}: "validate.tenantExtension" must be true, or be left out — true hands this tenant to the project's extension.`,
    );
  if (value === true && validate.reseed !== undefined)
    throw new Error(
      `${where}: "validate.reseed" and "validate.tenantExtension" both reseed this tenant — the extension reseeds ` +
        'through its "reseedTenant" slot, so drop the "reseed" command.',
    );
}
