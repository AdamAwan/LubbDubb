---
summary: "A `tenantEnv`'s value is the tenant's name: the lock, the cockpit and the brief all carry it"
owns:
  - src/validation/remote/{tenants,extensionTenants,tenantLog,fakeTenantKeeper}.ts
---

# 30 — A tenant's name is its name

v1 treated a `tenantEnv`'s value as too private to draw. Config named an environment variable, the
harness read it into the spawn env, and the lock, the cockpit and the agent's brief all carried the
**variable's own name** — `$VALIDATION_TENANT` — instead. This reverses that: the variable's trimmed
value is the tenant's name, and every surface carries it. The rest of
[v1 36](../v1/36-remote-validation.md) still holds, the other three tenant shapes included.

What this replaces in [v1 36](../v1/36-remote-validation.md):

- The **second half** of the tenant invariant in [Invariants](../v1/36-remote-validation.md#invariants)
  — "and a `tenantEnv`'s value goes into the spawn env and nowhere else". Its first half survives
  unchanged: the harness still generates and infers no tenant identifier.
- The `tenantEnv` row of the shapes table in [Tenants](../v1/36-remote-validation.md#tenants).
- "**It is a name, and surfaces draw it**" in
  [An operator's own tenant](../v1/36-remote-validation.md#an-operators-own-tenant), which drew the
  distinction between a key the operator wrote and a variable's value. There is no longer a
  distinction: both are names.
- The tenant paragraph of
  [The browser the run drives](../v1/36-remote-validation.md#the-browser-the-run-drives) and the
  `tenantEnv` sentence in [The prompts](../v1/36-remote-validation.md#the-prompts).
- The **`RemoteTenantView`** paragraph in
  [Setting one up by hand](../v1/36-remote-validation.md#setting-one-up-by-hand).
- Two passages in [Tests](../v1/36-remote-validation.md#tests) describing what the suite asserts: "a
  `tenantEnv`'s **value reaches neither a prompt, the cockpit, nor a committed project layer**" — of
  which only the committed project layer survives — and "a `tenantEnv`'s value reaching neither the
  prompt nor the brief while its variable's name does".

And in [v1 11](../v1/11-mcp-tools.md): "**The tenant is drawn by name, never by value**" in
[Remote validation from the desktop](../v1/11-mcp-tools.md#remote-validation-from-the-desktop). The
read still carries `TenantStanding.tenant`, exactly as the gate does — that is unchanged. What
changed is what a `tenantEnv` puts in it.

## Invariants

- **Every tenant shape resolves to one string, used as both the lock's key and the `LUBBDUBB_TENANT` a project command receives.** A `tenantEnv`'s value is trimmed and used as the tenant's own name. → [§](#one-string-not-two) · `test/remoteValidationTenants.test.ts`
- **A `tenantEnv` nobody set still blocks the press naming both the variable and the config key that would supply one, and the harness invents no tenant name.** → [§](#nothing-set-is-untouched) · `test/remoteValidationTenants.test.ts`
- **A run's brief names the tenant the run is locked on, read off the run row rather than resolved again.** → [§](#the-brief-names-the-runs-own-tenant) · `test/remoteValidationPress.test.ts`
- **No per-operator tenant reaches a committed project layer or a prompt note built from the environment list.** → [§](#what-did-not-change) · `test/remoteValidationTenants.test.ts`

## One string, not two

`resolveTenant` (`src/validation/remote/tenants.ts`) answers in four shapes. Three of them always
passed the same string as both the standing's `tenant` and the spawn env's `value`: a literal
`validate.tenant`, the operator's own `remoteValidation.tenants` entry, and a provisioned tenant's
printed name. The `tenantEnv` branch was the one place those differed, and it is now a fourth of
the same kind.

The consequence an operator sees is the one the ticket was raised for. `tenant` is the field every
surface draws, so a failed row on a `tenantEnv` environment used to be labelled `$VALIDATION_TENANT`
— which says only that config named a variable, not which tenant the run went against. It now names
the tenant, so a failed row points at something that exists and can be opened: the same footing v1 36
gives a literal `tenant`, the shape it says to prefer.

It is also the right lock. The key is enforced per `(environment, tenant)`, so under the old rule two
operators validating one environment against two different tenants collided on a single
`$VALIDATION_TENANT` key and each silently queued behind the other's run. Keying on the value
separates them.

The trim is on both fields together, deliberately. Two names for one tenant differing only by
whitespace is how a freshness stamp comes to match nothing, so a variable set to `' tenant-9 '`
resolves to `tenant-9` for the lock and for the command alike. The operator's own
`remoteValidation.tenants` entry is trimmed on the same ground: it is the _same_ per-operator tenant
from the other of its two sources, and `" tenant-9 "` in the file beside `tenant-9` in the variable
would otherwise be two lock keys and two stamp rows for one tenant. A literal `validate.tenant` and a
provisioned name are the project's own strings and are left as they are written.

## The brief names the run's own tenant

The brief draws `remote_runs.tenant` — the key the press locked on — and does not resolve the tenant
again. A `tenantEnv` variable can be changed or unset while a run is still `pending`, so a brief
built from a fresh resolve can name a tenant the run is not locked on, or fall into the blocked
branch and print `LUBBDUBB_TENANT=$VALIDATION_TENANT` to the agent. The run row is the one record of
what the run is against, and `''` on it is the absence rather than a name.

## Nothing set is untouched

The blank-value guard and the fall-through below it are unchanged. A variable that is unset, or set
to whitespace alone, still falls through to the operator's own `remoteValidation.tenants` entry; with
neither set the press is still refused in the same words, naming both the variable and the config
key. That refusal is the reason the harness invents nothing: environments reap tenants matching a
name pattern past a short age, so an invented name survives about an hour and its disappearance
presents as mysterious mass failure.

The refusal is the one place a `$VARIABLE` is still drawn, and correctly — there is no value to draw,
and the variable's name is what an operator needs in order to set one.

## What did not change

A per-operator tenant still never reaches a committed project layer: `lubbdubb.project.json` setting
`remoteValidation.tenants` still refuses to boot, naming `lubbdubb.config.json`, because a tenant in
the shared file is one person's handed to everyone. Nor does it reach a prompt note built from the
environment list. What the old rule got wrong was treating a tenant's name as a secret; a tenant
belonging to one person is still not the project's to commit.

## Upgrading

The resolver looks a tenant's freshness stamp up **by** its key, so stamps already written under
`$VARIABLE` stop matching the moment the key becomes the value. On a `tenantEnv` environment, after
this change:

- The tenant reads **never reseeded**, and `stale` where `validate.tenantFreshnessMs` is configured,
  until the next reseed. Cosmetic and self-healing: one reseed stamps the row under the new key.
- A run **live** at the moment of upgrade stops holding its lock, because `liveRemoteRun` asks under
  the new key. A second press is no longer refused while it finishes.

No migration backfills the old rows. A stamp under `$VARIABLE` is not the same tenant's stamp in any
useful sense — it was one row shared by however many tenants that environment's operators had set —
so there is nothing to rename it to.

One more thing changes for an operator: a reseed is confirmed by typing the tenant back
(`confirmTenant` on the desktop tool, the gate's own confirm control in the cockpit). On a
`tenantEnv` environment that used to mean typing `$VALIDATION_TENANT`; it now means typing the
tenant's name. That is what the confirmation was for — it is meant to make you look at what you are
about to wipe, and a variable's name does not tell you that.
