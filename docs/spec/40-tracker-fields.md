# 40 — Tracker fields

Where the harness writes what it keeps on an Azure DevOps work item. In v1 every one of these was a
comment. A busy ticket's comments became mostly the harness's, which made the thread hard for people
to use, and a skill run by hand, outside the harness, had no fixed place to read a plan from or write
one to. A project that adds custom fields to its process can now name one per **slot**, and the
harness writes there instead. A slot with no field keeps its comment, so nothing changes for a
deployment that sets nothing. This changes where [15](../v1/15-integrations.md) puts these three
comments on Azure DevOps; GitHub has no custom fields and is unchanged.

## Invariants

- **A slot with a field is written to that field, replaced whole, and never comments.** → [§](#writing-a-slot) · `test/azureDevOpsIntegration.test.ts`
- **A slot with no field, and any comment that names no slot, stays a comment.** → [§](#the-slots) · `test/azureDevOpsIntegration.test.ts`
- **A field the tracker refuses falls back to a signed comment, and the refusal is recorded on the error log.** → [§](#writing-a-slot) · `test/azureDevOpsIntegration.test.ts`
- **A field the harness writes to is never read back into a work item's body.** → [§](#reading-a-work-item) · `test/azureWorkItemBody.test.ts`
- **`azureDevOps.fields` takes reference names for known slots, each a different field; a blank name leaves its slot a comment.** → [§](#configuration) · `test/trackerFields.test.ts`

## The slots

| Slot        | Was the comment      | Written by                              | Suggested field             |
| ----------- | -------------------- | --------------------------------------- | --------------------------- |
| `plan`      | `lubbdubb:plan`      | `PlanReconciler` (`src/plans/`)         | `Custom.Plan`               |
| `goalCheck` | `lubbdubb:appraisal` | `AppraisalDesk` (`src/intake/`)         | `Custom.GoalCheck`          |
| `arrival`   | `lubbdubb:arrival`   | `EnvironmentDesk` (`src/environments/`) | `Custom.ReachedEnvironment` |

Each field should be an HTML (multi-line text) field. A caller names its slot on
`IssueCommentInput.slot`; nothing else about the caller changes.

Everything else stays a comment, deliberately:

- **Screen captures** from remote validation carry an image each and are posted one per capture, so
  a field that is replaced whole would keep only the last.
- **Conversations, discussions and lessons** are back-and-forth with people, which is what comments
  are for.
- **The proof plan and watch readings** are not written to the tracker at all; they live in the
  store.

Pull requests are linked through Azure DevOps' own Development links
([15](../v1/15-integrations.md)), so no field holds them.

## Writing a slot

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
([15](../v1/15-integrations.md#where-a-work-items-body-lives)). A harness field read back that way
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
      "arrival": "Custom.ReachedEnvironment"
    }
  }
}
```

`fields` merges per key across config layers, as `filters` does, so a project file can name the
fields its process has and a machine can leave them be. `validateTrackerFields`
(`src/integrations/azure/trackerFields.ts`) refuses an unknown slot, a name that is not a reference
name (`Namespace.Name`), and two slots naming one field. A blank name is a slot left as a comment,
so an upper layer can unset one.

## Not yet built

- Structured fields beside the text: a plan status picklist, the environment reached as a picklist
  with its date, watch status and next reading. These need the harness to write values it today keeps
  only in the store.
- Reading a slot back, so a plan written by hand into the field is picked up by the harness.
