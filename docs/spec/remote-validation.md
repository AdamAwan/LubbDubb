---
summary: 'A tenant is named by its value everywhere it is drawn; cancelling a run ends the named goal’s own run'
area: integrations
owns:
  - src/validation/remote/{tenants,extensionTenants,tenantLog,fakeTenantKeeper,run}.ts
---

# Remote validation

What v2 specifies about remote validation: what a tenant is called, and what a cancel ends. The rest
of [v1 36](../v1/36-remote-validation.md) still holds, the other three tenant shapes and the
`(environment, tenant)` lock included.

What this replaces in [v1 36](../v1/36-remote-validation.md):

- The **second half** of the tenant invariant in [Invariants](../v1/36-remote-validation.md#invariants)
  — "and a `tenantEnv`'s value goes into the spawn env and nowhere else". Its first half holds: the
  harness generates and infers no tenant identifier.
- The `tenantEnv` row of the shapes table in [Tenants](../v1/36-remote-validation.md#tenants).
- "**It is a name, and surfaces draw it**" in
  [An operator's own tenant](../v1/36-remote-validation.md#an-operators-own-tenant): a key the
  operator wrote and a variable's value are both names.
- The tenant paragraph of
  [The browser the run drives](../v1/36-remote-validation.md#the-browser-the-run-drives) and the
  `tenantEnv` sentence in [The prompts](../v1/36-remote-validation.md#the-prompts).
- The **`RemoteTenantView`** paragraph in
  [Setting one up by hand](../v1/36-remote-validation.md#setting-one-up-by-hand).
- Two passages in [Tests](../v1/36-remote-validation.md#tests): of "a `tenantEnv`'s **value reaches
  neither a prompt, the cockpit, nor a committed project layer**" only the committed project layer
  holds, and "a `tenantEnv`'s value reaching neither the prompt nor the brief while its variable's
  name does" does not hold.
- How [The desk](../v1/36-remote-validation.md#the-desk) finds the run a cancel ends.

And in [v1 11](../v1/11-mcp-tools.md): "**The tenant is drawn by name, never by value**" in
[Remote validation from the desktop](../v1/11-mcp-tools.md#remote-validation-from-the-desktop). The
read carries `TenantStanding.tenant`, as the gate does; a `tenantEnv` puts its value in it.

## Invariants

- **Every tenant shape resolves to one string, used as both the lock's key and the `LUBBDUBB_TENANT` a project command receives.** A `tenantEnv`'s value is trimmed and used as the tenant's own name. → [§](#one-string-not-two) · `test/remoteValidationTenants.test.ts`
- **A `tenantEnv` nobody set still blocks the press naming both the variable and the config key that would supply one, and the harness invents no tenant name.** → [§](#nothing-set) · `test/remoteValidationTenants.test.ts`
- **A run's brief names the tenant the run is locked on, read off the run row rather than resolved again.** → [§](#the-brief-names-the-runs-own-tenant) · `test/remoteValidationPress.test.ts`
- **No per-operator tenant reaches a committed project layer or a prompt note built from the environment list.** → [§](#a-per-operator-tenant-stays-out-of-shared-files) · `test/remoteValidationTenants.test.ts`
- **Cancelling a goal's remote run ends that goal's own live run on the named environment, and never any other goal's.** → [§](#cancel-is-by-goal-not-by-tenant) · `test/remoteValidationPress.test.ts`
- **Cancel finds the goal's run whatever the environment's tenant resolves to now, or resolved to when the run started.** → [§](#cancel-is-by-goal-not-by-tenant) · `test/remoteValidationPress.test.ts`
- **`RemoteRunDesk.cancel` takes `(goalRef, environment)`; there is no tenant parameter anywhere on the path.** → [§](#no-tenant-on-the-cancel-path) · `test/desktopRemoteValidation.test.ts`
- **A goal with no live run on an environment is refused — a 404 at the route, a worded refusal on the desktop tool — and nothing is written.** → [§](#cancel-is-by-goal-not-by-tenant) · `test/remoteValidationOff.test.ts`

## A tenant's name is its name

A `tenantEnv` names an environment variable; the variable's trimmed value is the tenant's name, and
every surface — the lock, the cockpit and the agent's brief — carries it.

### One string, not two

`resolveTenant` (`src/validation/remote/tenants.ts`) answers in four shapes, and each passes the same
string as both the standing's `tenant` and the spawn env's `value`: a literal `validate.tenant`, the
operator's own `remoteValidation.tenants` entry, a provisioned tenant's printed name, and a
`tenantEnv`'s value.

`tenant` is the field every surface draws, so a failed row on a `tenantEnv` environment names the
tenant the run went against, something that exists and can be opened — the same footing v1 36 gives
a literal `tenant`, the shape it says to prefer.

It is also the right lock. The key is enforced per `(environment, tenant)`, so two operators
validating one environment against two different tenants hold two keys rather than queueing
silently behind each other's run.

The trim is on both fields together, deliberately. Two names for one tenant differing only by
whitespace is how a freshness stamp comes to match nothing, so a variable set to `' tenant-9 '`
resolves to `tenant-9` for the lock and for the command alike. The operator's own
`remoteValidation.tenants` entry is trimmed on the same ground: it is the _same_ per-operator tenant
from the other of its two sources, and `" tenant-9 "` in the file beside `tenant-9` in the variable
would otherwise be two lock keys and two stamp rows for one tenant. A literal `validate.tenant` and a
provisioned name are the project's own strings and are left as they are written.

A reseed is confirmed by typing the tenant back (`confirmTenant` on the desktop tool, the gate's own
confirm control in the cockpit), so on a `tenantEnv` environment the operator types the tenant's
name. That is what the confirmation is for: it makes you look at what you are about to wipe.

### The brief names the run's own tenant

The brief draws `remote_runs.tenant` — the key the press locked on — and does not resolve the tenant
again. A `tenantEnv` variable can be changed or unset while a run is still `pending`, so a brief
built from a fresh resolve could name a tenant the run is not locked on, or fall into the blocked
branch and print `LUBBDUBB_TENANT=$VALIDATION_TENANT` to the agent. The run row is the one record of
what the run is against, and `''` on it is the absence rather than a name.

### Nothing set

A variable that is unset, or set to whitespace alone, falls through to the operator's own
`remoteValidation.tenants` entry; with neither set the press is refused, naming both the variable and
the config key. That refusal is the reason the harness invents nothing: environments reap tenants
matching a name pattern past a short age, so an invented name survives about an hour and its
disappearance presents as mysterious mass failure.

The refusal is the one place a `$VARIABLE` is drawn, and correctly — there is no value to draw, and
the variable's name is what an operator needs in order to set one.

### A per-operator tenant stays out of shared files

A per-operator tenant never reaches a committed project layer: `lubbdubb.project.json` setting
`remoteValidation.tenants` refuses to boot, naming `lubbdubb.config.json`, because a tenant in the
shared file is one person's handed to everyone. Nor does it reach a prompt note built from the
environment list. A tenant's name is not a secret, but a tenant belonging to one person is not the
project's to commit.

## Cancel is by goal, not by tenant

An operator's cancel asks "stop **my** goal's run", not "is anything running under this tenant".
`RemoteRunDesk.cancel(goalRef, environmentName)` looks the run up with
`RemoteValidationStore.liveRemoteRunForGoal(goalRef, environment)` — `SELECT ... WHERE goal_ref=?
AND environment=? AND status IN (pending, dispatched)` — rather than `liveRemoteRun(environment,
tenant)`. A goal with no live run on that environment gets `null` back and nothing is written.

A tenant-keyed lookup would let a goal's cancel abandon a _different_ goal's run that has since taken
the same environment's tenant, and, once the tenant resolved for that environment changed, leave the
goal's own run `pending` forever with cancel always 404ing.

### No tenant on the cancel path

There is no tenant parameter anywhere on the path: not on `cancel`, not on the HTTP route, not on
the desktop tool. The HTTP route reads `params.number` (`issueOrigin(params.number)`, as every
sibling route in the file does), and the desktop tool's `remote_validation_run` computes `goalRef`
once for the whole switch and uses it for `ok`, `press` and `cancel`.

`liveRemoteRun(environment, tenant)` keeps its two tenant-scoped callers: the press's own refusal
when something is already running under the tenant it is about to use (`RemoteRunDesk.press`), and
`waitReason` reporting the same lock to a queued OK before it spawns a probe.
