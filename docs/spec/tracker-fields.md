---
summary: 'The plan, proof, watch and arrival on Azure DevOps fields, in place of comments, when named'
area: integrations
owns:
  - src/tickets/trackerFieldsDesk.ts
  - src/integrations/azure/trackerFields.ts
---

# Tracker fields

Where the harness writes what it keeps on an Azure DevOps work item. In v1 every one of these was a
comment. A busy ticket's comments became mostly the harness's, which made the thread hard for people
to use, and a skill run by hand, outside the harness, had no fixed place to read a plan from or write
one to. A project that adds custom fields to its process can now name one per **slot**, and the
harness writes there instead. There are two kinds of slot. A **comment slot** replaces a comment
the harness already posted; with no field it keeps its comment, so nothing changes for a deployment
that sets nothing. A **value slot** puts on the ticket something the harness kept only in its store
(the proof plan, its results, the watch), so a skill run by hand can read it; with no field it is
written nowhere, because a comment for it would bring back the clutter this exists to remove. This
changes where [integrations](integrations.md) puts three comments on Azure DevOps; GitHub has no
custom fields and is unchanged.

## Invariants

- **A slot with a field is written to that field, replaced whole, and never comments.** → [§](#writing-a-comment-slot) · `test/azureDevOpsIntegration.test.ts`
- **A slot with no field, and any comment that names no slot, stays a comment.** → [§](#the-comment-slots) · `test/azureDevOpsIntegration.test.ts`
- **A field the tracker refuses falls back to a signed comment, and the refusal is recorded on the error log.** → [§](#writing-a-comment-slot) · `test/azureDevOpsIntegration.test.ts`
- **A field the harness writes to is never read back into a work item's body.** → [§](#reading-a-work-item) · `test/azureWorkItemBody.test.ts`
- **A value slot with a field is written whenever its value changes, and only then, across restarts; with no field it is written nowhere.** → [§](#the-desk) · `test/trackerFieldsDesk.test.ts`
- **A value slot whose value goes away is cleared, not left stale.** → [§](#the-desk) · `test/azureDevOpsIntegration.test.ts`
- **Only a supervisor keyed by a tracker item's number has proof or watch slots; the fleet's, a module's and the environment's are never written.** → [§](#the-value-slots) · `test/trackerFieldsDesk.test.ts`
- **A value slot the tracker refuses is recorded on the error log and tried again on the next pass.** → [§](#the-desk) · `test/trackerFieldsDesk.test.ts`
- **`azureDevOps.fields` takes reference names for known slots, each a different field; a blank name leaves its slot a comment.** → [§](#configuration) · `test/trackerFields.test.ts`

## The comment slots

| Slot        | Was the comment      | Written by                              | Suggested field    |
| ----------- | -------------------- | --------------------------------------- | ------------------ |
| `plan`      | `lubbdubb:plan`      | `PlanReconciler` (`src/plans/`)         | `Custom.Plan`      |
| `goalCheck` | `lubbdubb:appraisal` | `AppraisalDesk` (`src/intake/`)         | `Custom.GoalCheck` |
| `arrival`   | `lubbdubb:arrival`   | `EnvironmentDesk` (`src/environments/`) | `Custom.Arrival`   |

Each field should be an HTML (multi-line text) field. A caller names its slot on
`IssueCommentInput.slot`; nothing else about the caller changes.

Everything else stays a comment, deliberately:

- **Screen captures** from remote validation carry an image each and are posted one per capture, so
  a field that is replaced whole would keep only the last.
- **Conversations, discussions and lessons** are back-and-forth with people, which is what comments
  are for.
- **Sign-off.** Approvals are answers on the harness's own bench and carry no tracker identity, so
  there is no "signed off by" to write.

Pull requests are linked through Azure DevOps' own Development links
([integrations](integrations.md)), so no field holds them.

## The value slots

| Slot                 | Field type      | Value                                                                                   | Suggested field             |
| -------------------- | --------------- | --------------------------------------------------------------------------------------- | --------------------------- |
| `planStatus`         | Picklist        | `Planning`, `Awaiting Approval`, `Building`, `Done`, `Abandoned` — the plan's `status`  | `Custom.PlanStatus`         |
| `proofPlan`          | HTML            | The newest proof plan: its version and status, each item, done-when, cannot-check, note | `Custom.ProofPlan`          |
| `proofResults`       | HTML            | Each item's newest evidence per environment; an item with none reads _not run yet_      | `Custom.ProofResults`       |
| `watchStatus`        | Picklist        | `Not Started`, `Watching`, then the outcome: `Proven`, `Regressed`, `Not Proven`        | `Custom.WatchStatus`        |
| `nextReading`        | Date/Time       | The goal's next supervisor timer; cleared once there is an outcome or none is pending   | `Custom.NextReading`        |
| `reachedEnvironment` | Picklist/String | The environment of the goal's newest arrival                                            | `Custom.ReachedEnvironment` |
| `reachedAt`          | Date/Time       | When it arrived there                                                                   | `Custom.ReachedAt`          |

A picklist's values must include the words above exactly, or Azure DevOps refuses the write.
`watchStatus` reads the outcome from the `outcome` bench row as the Watch tab does (`watchVerdict`,
`src/supervisor/watch.ts`); before one, `Watching` once the supervisor's watch has started, and
`Not Started` while there is a proof plan and no watch. A goal with no supervisor has no proof or
watch slots, and neither has a supervisor whose key is not a tracker item's number (the fleet's `0`,
a module's negative key, the environment's): `isIssueKey` (`src/supervisor/fleet.ts`) decides, and
the desk never writes to, or records a refusal for, an item that does not exist. A goal with no plan has no `planStatus`; none of these is written.

### The desk

`TrackerFieldsDesk` (`src/tickets/trackerFieldsDesk.ts`) runs once a minute in the pulse's reconcile
phase. It asks the connector which value slots have a field (`canSetIssueSlot`) and does nothing if
none do. Otherwise it works out every goal's values from the store (each plan, arrival and
supervisor) and writes each one through `setIssueSlot` whose hash differs from the one recorded in
`tracker_slots_written`. The hash is recorded only after the write lands, so a refused write is
recorded on the error log and tried again on the next pass, and a restart rewrites nothing that has
not changed. A value that becomes null is written as a removal of the field's value.
`CompositeConnector` converts `proofPlan` and `proofResults` from Markdown to HTML; the rest are
written as given, unsigned.

## Writing a comment slot

`AzureDevOpsWorkItemsIntegration.upsertIssueComment` (`src/integrations/azure/workItems.ts`) looks
the slot up in its field map. With a field, it writes the body to it through `setWorkItemField` and
answers the ref `field:<name>`, which the caller stores where it stored the comment's id. That ref is
not a number, so if the field is later unset the next write creates a fresh comment rather than
editing a stale one.

`CompositeConnector` converts the body to HTML as for a comment, but does **not** sign it: the
robot footer says a comment was automated, and a field is the harness's own slot, not a remark in a
thread.

If the tracker refuses the write (the field is not on this work item type's process, say) the body
goes to a comment instead, signed there, and the refusal is recorded on the error log. Losing the
plan from the ticket because a field is missing would be worse than a messy thread. A comment the
harness posted before the field was set is left where it is; it is not deleted.

## Reading a work item

The world reads an Azure work item's body from every rich-text field it carries
([integrations](integrations.md#where-a-work-items-body-lives)). A harness field read back that way
would put the plan into the story the agents work from, and a goal check that changed the body would
be re-run against its own output. `composeWorkItemBody` therefore skips every field named in
`azureDevOps.fields`; `RestAzureDevOpsApi.create` takes the set from the config.

## Configuration

```json
{
  "azureDevOps": {
    "fields": {
      "plan": "Custom.Plan",
      "goalCheck": "Custom.GoalCheck",
      "arrival": "Custom.Arrival",
      "planStatus": "Custom.PlanStatus",
      "proofPlan": "Custom.ProofPlan",
      "proofResults": "Custom.ProofResults",
      "watchStatus": "Custom.WatchStatus",
      "nextReading": "Custom.NextReading",
      "reachedEnvironment": "Custom.ReachedEnvironment",
      "reachedAt": "Custom.ReachedAt"
    }
  }
}
```

`fields` merges per key across config layers, as `filters` does, so a project file can name the
fields its process has and a machine can leave them be. `validateTrackerFields`
(`src/integrations/azure/trackerFields.ts`) refuses an unknown slot, a name that is not a reference
name (`Namespace.Name`), and two slots naming one field. A blank name leaves its slot unset, so an
upper layer can unset one.

## Not yet built

- Reading a slot back, so a plan or proof plan written by hand into its field is picked up by the
  harness. Until then the harness writes these fields and does not read them: an edit made in Azure
  DevOps stands until the harness's own value next changes, and is then overwritten.
