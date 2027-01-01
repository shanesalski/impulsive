# Template: agent card

Status: template. One card per agent. Keep it current. A stale card is a stale permission.

Fill in the brackets. This card is read-only input to the recommender. Do not put credentials, tokens, or private keys here.

## Identity

| Field | Value |
| --- | --- |
| Agent id | `<agent-id>` |
| Label | `<short label>` |
| Role | `builder` / `reviewer` / `researcher` / `docs` / `other` |
| Card owner | `<name or team>` |
| Last verified | `YYYY-MM-DD` |
| Status | `active` / `paused` / `retired` |

## Capabilities

| Field | Value |
| --- | --- |
| Task classes it can take | `build`, `fix`, `review`, `research`, `docs` |
| What it must not do | `<write production data, change auth, spend, deploy, etc.>` |
| Systems it can read | `<repo paths, docs, read-only APIs>` |
| Systems it can write | `<exact paths or "none">` |

## Scope and limits

| Field | Value |
| --- | --- |
| Max parallel agents | 1 |
| File lease | `<path: lease owner>` before any write |
| One writer per file | yes |
| Time box | `<duration>` |
| Cost limit | `0` unless approved |
| Model calls | `none` unless approved |
| Access to secrets | none in the card; use the approved runtime path only |

## Verification

| Field | Value |
| --- | --- |
| Checks it must run | `<commands or tests>` |
| Done means | `<observable result>` |
| Independent verifier | `<name or agent id, not the doer>` |
| If a check fails | stop, report, ask. Do not retry silently. |

## Escalation

| Field | Value |
| --- | --- |
| Stop and ask when | scope creep, missing access, ambiguous owner, cost overrun, any gate |
| Who it asks | `<name or channel>` |
| What it must not do | guess an owner, self-approve, write outside the lease, dispatch anyone |

## Handoff

The agent returns:

- Status: `done` / `partial` / `blocked`.
- Changed paths and the lease state.
- Commands run and exact output.
- Verified and unverified items.
- Blocker, if any.
- Next owner.

## Example (builder, short)

- Agent id: `builder-01`. Role: builder. Owner: Shane. Verified: 2026-12-31.
- Classes: build, fix. Must not: deploy, spend, change auth, edit public copy.
- Reads: `projects/` and `docs/`. Writes: one project path at a time, under a lease.
- Limits: one agent at a time, cost 0, no model calls unless approved.
- Checks: the project's existing test command plus a diff review.
- Verifier: `reviewer-01`, not the doer.
- Escalation: Shane, through the Cockpit ticket. Never self-approve.