# Proposal — CI on the v2 branch

**Status: agreed, waiting.** Do this once `v2` is merged into `main`.

## The problem

`.github/workflows/ci.yml` runs only on pushes and pull requests to `main`. Pull requests into `v2`
get no CI, so the `Owning specs (report only)` step
([development](../spec/development.md#what-holds-the-documentation-honest)) never runs on them.

## Direction

Leave the trigger alone while `v2` is a branch: widening it would turn on the whole of CI for `v2`
pull requests. Once `v2` is merged into `main`, the report runs on every pull request with no change.
Then check it does, and delete this proposal.
