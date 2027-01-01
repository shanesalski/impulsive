# Ownership and pairing design (builder prototype)

Status: prototype. Date: 2026-12-31.
Scope: documentation plus one read-only recommender. This design does not change the live queue, dispatch agents, change permissions, spend money, or add credentials.

## Why this exists

The live queue has 433 rows and no owner field. The ownership guide exists, but there is no rule for choosing a doer, and no record of who decides. That gap causes three problems: work starts without an accountable owner, the wrong agent gets the task, and nobody can tell whether a recommendation was good.

This design adds a small, inspectable layer on top of what already exists.

- The live Cockpit stays the task authority.
- The repo stays a source of leads, never authority.
- The recommender is shadow-only. It proposes. It does not dispatch.

## Roles

Use five roles. Do not collapse them.

| Role | Means | Examples |
| --- | --- | --- |
| Owner | One accountable person or team for the outcome. | Shane for a human decision. A named team for a project outcome. |
| Doer | The agent or team that performs the work. | A builder agent, a docs writer, a reviewer. |
| Verifier | An independent checker. It must not be the doer. | A reviewer agent, a human spot-check. |
| Approver | The person who says yes to a gate. | Shane, or a named delegate with written scope. |
| Informed | Anyone who should know, but does not decide. | The project channel, a stakeholder. |

Rules:

- One owner per task step. A task can have several steps with different owners.
- The doer is not automatically the owner. "Slip builds" still needs a human owner for approval-class work.
- The verifier is never the doer. No self-approval.
- "Unassigned" and "unknown" are valid states. Guessing an owner is not.

## RACI for tasks

RACI: Responsible, Accountable, Consulted, Informed.

For a task, fill one row per step.

| Letter | Meaning | Rule for this workspace |
| --- | --- | --- |
| R | Does the work. | May be one agent or team. Must have access and a file lease. |
| A | Accountable for the outcome. | Exactly one per step. A human for approval-class work. |
| C | Gives input before work. | Keep short. Ask only when the answer changes the plan. |
| I | Told after work. | Default for the project channel. |

Rules:

- A task with no A is not ready. The recommender must report `needs_owner`.
- A task with two A's is ambiguous. Split the step or pick one and record why.
- Reversible work under a standing approval can have an agent as A for that step, if the approval is written and scoped.
- Anything irreversible, spend, auth, privacy, or legal keeps A human.

## DACI for decisions

DACI: Driver, Approver, Contributor, Informed. Use it for decisions, not tasks.

| Field | Meaning | Example |
| --- | --- | --- |
| D | Driver: proposes the option and the recommendation. | The builder agent proposes a fix. |
| A | Approver: says yes or no. | Shane. |
| C | Contributor: adds facts or constraints. | The reviewer. |
| I | Informed: told the outcome. | The project channel. |

Use DACI when the choice is not obvious, when it is expensive, or when it is hard to undo. Examples: deploy, spend, permission change, data migration, public messaging.

A decision record should hold: the question, options, the driver's recommendation, the approver, the decision, the date, and what would change the decision.

## Task contract

A task contract is the short agreement before work starts. It prevents scope creep and makes the result checkable.

Required fields:

1. Task id and project.
2. Outcome in one sentence.
3. In scope: exact paths or systems.
4. Out of scope: what the doer must not touch.
5. Done criteria: observable checks, not adjectives.
6. Evidence: what the doer must return (diff, test output, report, exact result).
7. Approval gates: none, or which gates apply.
8. Limits: time, cost, files, and max parallel agents.
9. Handoff: status, changed paths, verified and unverified items, next owner.

Rules:

- If a field is unknown, the task is not ready. Do not start.
- The contract is read before work and amended only with the owner's approval.
- A scope change is a new approval, not a silent edit.

See `docs/templates/task-contract.md`.

## Agent card

An agent card describes one agent's limits. It is not a personality description and it is not a place for secrets.

Required fields:

1. Id, role, and owner of the card.
2. Capabilities and classes it can take.
3. Systems and read access it has.
4. Write scope: exact paths, and one writer per file.
5. Limits: max parallel agents, time, cost, and what it must stop and ask.
6. Verification: what it must run and what counts as done.
7. Escalation: when it stops, who it asks, and what it must not do.
8. Status and last-verified date. A stale card is a stale permission.

Rules:

- No credentials, tokens, or private keys in the card or in a prompt.
- No self-approval. The doer cannot sign off on its own work.
- A card that says "broad access" is not a card. Name the paths.
- Cards are read-only inputs to the recommender. Changing one needs the owner's approval.

See `docs/templates/agent-card.md`.

## Deterministic-first classification

Classify the task with rules before any model or judgment. Rules are readable and testable.

Order matters. First match sets the class. Keep every match for the audit trail.

| Order | Class | Triggers (examples) |
| --- | --- | --- |
| 1 | deploy | deploy, release, rollout, ship to prod |
| 2 | spend | payment, invoice, charge, refund, checkout, billing |
| 3 | auth | auth, OAuth, roles, permissions, firestore rules, access control |
| 4 | legal | legal, privacy, consent, patient, clinic, PII |
| 5 | review | review, audit, verify, inspect, compare |
| 6 | research | research, citations, sources, survey |
| 7 | docs | doc, readme, guide, template, handoff, report |
| 8 | fix | fix, repair, bug, defect, broken, failing, wrong |
| 9 | build | implement, add, wire, integrate, split, move, refactor, update, write, persist, land, normalize, replace |

Default when nothing matches: `unknown`, and the task is not paired. A default build would hide ambiguity.

Why this order:

- Costly and reversible-late classes come first. A "fix" that is really a deploy must not be scored as a small fix.
- Review and research come before generic build so they are not hidden inside "add".
- Unknown stays visible. A default is allowed, but it must be labelled.

Hard filters run before scoring. See the next section.

## Hard filters before scoring

A hard filter is a stop sign. Run it before scoring. If any filter hits, the recommender reports `blocked_approval` and gives no doer.

| Code | Trigger | Required action |
| --- | --- | --- |
| irreversible | deploy, release, merge to main, push, cherry-pick, publish, domain change, key rotation | Human owner decides. No pairing. |
| spend | payment, invoice, charge, refund, checkout, billing, order | Human owner decides. No pairing. |
| auth_permission | auth, OAuth, roles, permissions, firestore rules, access control | Human owner decides. No pairing. |
| privacy_legal | legal, privacy, consent, patient, clinic, PII, personal data | Human owner decides. No pairing. |
| destructive | delete, drop, reset, overwrite, migrate, destroy, purge | Human owner decides. No pairing. |

Rules:

- Filters are keyword checks on the title. They are deliberately over-broad. A false stop is cheap; a false pass is not.
- A filter hit is not a verdict on the task. It is a request for a human decision.
- The reason is shown with the code so a human can override with a recorded decision.

## Scoring

Scoring only runs when no hard filter hits. It ranks capability roles. It does not rank people.

Weights (prototype values, to be tuned with shadow data):

| Signal | Points |
| --- | --- |
| Task class matches the role's primary classes | 60 |
| Task class is adjacent to the role | 30 |
| Title keyword overlap | up to 20 (5 per hit) |
| Repo hints mention the project | up to 15 (5 per hit) |
| Status is todo | +10 |
| Status is blocked | -40 |
| Status is done | -80 |

Score is clamped to 0-100.

Confidence bands:

| Score | Confidence |
| --- | --- |
| 70-100 | high |
| 45-69 | medium |
| 20-44 | low |
| 0-19 | none |

Rules:

- No candidate at "none" means `needs_owner`. A human must name the owner and confirm the class.
- Ties break alphabetically by role so the output is stable.
- The recommender reports a runner-up. A close runner-up is a sign the task is ambiguous.
- Weights are visible and editable. They are not learned from data yet.
- Do not use a model to score in the prototype. A model cannot show its weights in a diff.

## Shadow, assisted, gated

Three stages. Move only with evidence.

| Stage | What runs | Who watches | Exit criteria |
| --- | --- | --- | --- |
| Shadow | Recommender proposes. A human does the work or confirms the plan. | Owner and verifier | 20 paired tasks or 2 weeks, whichever is first. |
| Assisted | Doer works inside a written contract. Human reviews before any gate. | Owner and independent verifier | No blocked-approval misses, no scope creep, verification passes. |
| Gated | Doer works with a narrow standing approval. Gates still apply. | Owner, verifier, and a periodic audit | Stable metrics for a set period, then a formal review. |

Rules:

- Never start at gated.
- Each stage has a time box and a stop condition. Stop on a miss, not on a bad feeling.
- A stage change needs the owner's approval. It is a decision, so use DACI.
- Roll back to the previous stage by removing the standing approval. Keep the contract.

## Approval rules

Approval is required for:

- Any irreversible action: deploy, release, merge to main, push to remote, publish, domain change, key rotation.
- Any spend: payment, charge, refund, checkout, billing, order.
- Any auth or permission change: OAuth, roles, firestore rules, access control.
- Any privacy, legal, or patient-data change.
- Any destructive action: delete, drop, reset, overwrite, migrate.
- Any change outside the contract paths.
- Any new credential or permission scope.

Rules:

- No self-approval. The doer cannot approve its own work.
- No implied approval. "It was fine last time" is not a record.
- Approval is scoped: what, where, how much, until when.
- A scope change needs a new approval.
- Record the approver, the decision, the time, and the reason.
- If the approver is unavailable, stop. Do not pick a substitute quietly.

## Metrics

Measure the recommender, not the doer's mood.

| Metric | Definition | Prototype target |
| --- | --- | --- |
| Recommendation precision | Paired tasks where the suggested role was accepted without replacement. | Track first; no target yet. |
| Override rate | Tasks where the owner changed the doer or the class. | Track; investigate above 20%. |
| Blocked-approval misses | Tasks that ran without a required human approval. | Zero. This is a stop condition. |
| Needs-owner rate | Rows reported as `needs_owner` or `unassigned`. | Track; high means the queue lacks owners. |
| Time to first usable recommendation | Read to proposal, not to done. | Track. |
| Verification pass rate | Tasks with passing checks at handoff. | Track per stage. |
| False stop rate | Filter hits that a human clears with a recorded reason. | Track; high means the filter is too broad. |

How to read them:

- Use read-only logs and the local report. Do not add queue fields to measure this.
- Report counts and denominators. Never a single percentage without the base.
- A metric with fewer than 10 tasks is a hint, not a result.

## Failure modes

| Failure | Sign | Mitigation |
| --- | --- | --- |
| Queue is stale or unavailable | Empty rows, old status, read error | Stop. Keep read-only. Say the queue is unavailable. |
| Keyword false positive | A "fix" blocked as "spend" | Show the reason. Human clears with a recorded decision. Tune the rule, not the output. |
| Keyword false negative | A deploy scored as build | Add a review sample. Prefer a second pattern for known classes. |
| One owner for too many tasks | Many open tasks, one owner | Split work or flag capacity. Do not pretend capacity exists. |
| Doer lacks access | Blocked mid-task with a permission error | Card must name paths and access. Check before dispatch. |
| Duplicate ownership | Two A's on one step | Split the step. One A per step. |
| Stale agent card | Old paths or old limits | Last-verified date. Re-check before assisted or gated. |
| Self-approval | Doer is also verifier or approver | Enforce separation in the card and the contract. |
| Invented evidence | A result with no command or file | Require exact output or an explicit "unverified". |
| Scope creep | Work outside the contract paths | Stop and ask. New approval, not a silent edit. |
| Silent write | A report or queue change nobody authorized | Read-only default. Any write needs an explicit flag and a log. |
| Model drift | Recommendations change without a rule change | Deterministic rules first. Any model step is logged and versioned. |

## Current guardrails

These stay true for this prototype.

- Max parallel agents: 1.
- One writer per file.
- No auto-pairing and no auto-dispatch. A human confirms owner and doer.
- File leases before any write.
- Handoff counters after each step: started, done, blocked, verified.
- Approval for irreversible or high-risk work.
- Shadow first, then assisted, then gated.
- No credentials in this design, the templates, or the recommender.
- No spend. The recommender makes no network calls beyond one queue GET and a local repo read.

## How to run the recommender

Read-only. It reads the live queue and scans repo text for hints. It writes nothing unless you pass `--output` to a local path.

```bash
python3 scripts/ownership_pairing.py --limit 10
python3 scripts/ownership_pairing.py --format json > /tmp/pairing.json
python3 scripts/ownership_pairing.py --output /tmp/pairing.md
```

Exit codes: 0 ok, 2 queue unavailable or bad input, 3 no rows.

The recommender imports `scripts/audit_owners.py` for the read-only queue reader and repo hint scan. That script never writes to Cockpit or Git.

Known limits: the queue has no owner field, repo hints are noisy text, and the role roster is a prototype. Recommendations are proposals. They are not approvals.

## Gaps and open questions

- The queue needs an owner field, or a read-only mapping from task id to owner. Adding a field is a Cockpit change and needs owner approval.
- The role roster needs replacement with the verified owner matrix before any assisted stage.
- Shadow data needs 20 paired tasks before weights are tuned.
- File leases and handoff counters need an implementation owner and a storage choice.
- The verifier role needs a named path in the workflow, not just a card field.
- It is unclear whether "builder" means one agent or a pool. The current design assumes one at a time.