# Plain words

The writing rules for anything a person reads from the harness: cards, questions, the standup,
pull request answers. They borrow the parts of Simplified Technical English (ASD-STE100) that help
a reader on a phone, and leave out its fixed dictionary.

Agents reading prompts do not need these rules. People reading what agents wrote do.

## Rules

1. **One word for one thing.** Use the term in the table below. Do not swap in a synonym for variety.
2. **Short sentences.** Aim for 20 words or fewer. Split a sentence that has two ideas.
3. **Active voice.** Say who does it: "The supervisor files the ticket", not "The ticket is filed".
4. **One instruction per step.** In a list of steps, each item asks for one action.
5. **Say what the reader does.** End an ask with the action needed, not with background.
6. **No harness internals.** Say "waiting for review", not "pick", "wake" or "menu".

## Terms

| Say        | Means                                                              | Do not say              |
| ---------- | ------------------------------------------------------------------ | ----------------------- |
| goal       | One tracker issue the fleet is working on, with its own supervisor | task, job, objective    |
| story      | A unit of agreed work in the tracker                               | ticket item, card       |
| feature    | A group of stories with one owner                                  | epic, area              |
| operator   | The person who runs LubbDubb and approves its work                 | user, admin, owner      |
| supervisor | The agent that owns one goal                                       | manager, lead agent     |
| proof plan | The tests and readings that show a goal works                      | test plan, checklist    |
| merged     | The pull request is in the main branch                             | done, shipped           |
| released   | The merge is running on the operator's instance                    | deployed, live          |
| proven     | Every item in the proof plan passed on the instance                | done, verified, working |
| blocked    | Nothing moves until a named person acts                            | stuck, pending          |
