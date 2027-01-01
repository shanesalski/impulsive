# Template: task contract

Status: template. Use before work starts. A contract with a missing required field is not ready.

Fill in the brackets. Delete rows that do not apply, but keep the reason. If a required field is unknown, stop and ask the owner.

## Task

| Field | Value |
| --- | --- |
| Task id | `TASK-___` |
| Project | `<project-key>` |
| Title | `<short readable title>` |
| Owner (one accountable) | `<name or team>` |
| Doer (proposed) | `<agent or team>` |
| Verifier (not the doer) | `<name or team>` |
| Approver (if a gate applies) | `<name>` |
| Status | `not started` / `in progress` / `blocked` / `done` / `needs owner` |

## Outcome

One sentence. What must be true when this is done.

`<Outcome>`

## In scope

- `<path or system>`
- `<path or system>`

## Out of scope

- `<what the doer must not touch>`
- `<what needs a separate task>`

## Done criteria

Observable checks. Not "works well".

1. `<check 1, e.g. command or test>`
2. `<check 2>`
3. `<manual check, if any>`

## Evidence required

- `<diff or file list>`
- `<test or command output>`
- `<report or exact result>`

If evidence is unavailable, the handoff says "unverified" and names why. Do not mark done on hope.

## Approval gates

| Gate | Applies? | Approver | Record |
| --- | --- | --- | --- |
| Deploy / release / push / merge | yes / no | `<name>` | `<where recorded>` |
| Spend / payment / refund | yes / no | `<name>` | `<where recorded>` |
| Auth / permissions / roles | yes / no | `<name>` | `<where recorded>` |
| Privacy / legal / patient data | yes / no | `<name>` | `<where recorded>` |
| Destructive / delete / migrate | yes / no | `<name>` | `<where recorded>` |
| Outside contract paths | yes / no | `<name>` | `<where recorded>` |

If a gate applies and has no approver, the task is not ready.

## Limits

| Limit | Value |
| --- | --- |
| Max parallel agents | 1 |
| Files / paths | `<list or "contract paths only">` |
| Time box | `<duration or "until blocked">` |
| Cost limit | `0` unless the owner approves a number |
| Model calls | `none` unless approved |

## Handoff

Return:

- Status: `done` / `partial` / `blocked`.
- Changed paths, one writer per file.
- Checks run and their exact result.
- Verified and unverified items.
- Any blocker and who must decide.
- Next owner, if the task is not done.

## Rules

- One accountable owner per step. Two owners means split the step.
- No self-approval. The doer is not the verifier or the approver.
- A scope change needs a new approval. It is not a silent edit.
- If the live queue conflicts with this contract, the live queue wins for status. The contract wins for scope, until the owner changes it.

## Example (short)

- Task: `TASK-___` — fix the pickup approval message.
- Owner: Shane. Doer: builder agent. Verifier: reviewer agent.
- In scope: `apps/<path>/PickupsView*` only.
- Out of scope: payment flows, auth, public copy.
- Done: the message shows the real approval state; the existing view test passes.
- Evidence: diff, test output, one manual screenshot description.
- Gates: none. No spend, no deploy, no auth change.
- Limits: one file set, one session, cost 0.