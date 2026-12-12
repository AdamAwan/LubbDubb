# Proposal — video proof for several goals at once

**Status: under discussion.** Recording is built on both channels: a local validation records itself
([validation](../spec/validation.md#the-recording)), and so does a remote validation run
([remote-validation](../spec/remote-validation.md#the-runs-recording)). Videos seek
([http-api](../spec/http-api.md#byte-ranges)) and age out
([store](../spec/store.md#recording-retention)). What follows is not built.

## The problem

There is one dev environment per machine, so local recordings queue one goal at a time. A hosted
environment could take many goals at once, but one live run per `(environment, tenant)` is the lock
([remote-validation](../spec/remote-validation.md#uniqueness-is-environment-tenant-enforced-in-sql)), and a run is
one goal's sheet — so goals that arrived together still record one after another.

## Direction

**Batch goals into one run without loosening the lock.** Goals that arrived in the same environment
share one run — one agent, one video, chaptered by goal and then by check — and a second tenant, where
configured, is a second run in parallel.

## Known problems to settle first

- A batched run's failure must not be read as every goal's failure: readings stay per check, and the
  video is only evidence.
- A run row names one goal (`remote_runs.goal_ref`); a batch needs either a run per goal claimed by one
  agent, or a run that names several. The first keeps every reader of the row as it is.
- Whether the reviewer outside the cockpit sees it. Posting to the pull request reaches outside, so it
  needs an operator's say-so per post, and the provider has no simple way to attach a video.
