# Ownership/pairing prototype — Impulsive copy

Status: **prototype / read-only**. This folder saves the builder prototype for offline use. It does not change the live Cockpit queue, dispatch agents, auto-pair work, change permissions, spend money, or add credentials.

## What is here

- `design.md` — RACI/DACI roles, task contract, agent card fields, classification/pairing rules, approval gates, rollout, and metrics.
- `task-contract.md` / `agent-card.md` — templates.
- `ownership_pairing.py` — read-only shadow recommender.
- `audit_owners.py` — read-only repo hint scanner used by the recommender.
- `config.toml` — runtime queue URL, repo root, and scan paths. Edit this file; do not put these values back into the code.
- `tests/` — smoke tests.

## Run

```bash
cd ownership
python3 -m py_compile ownership_pairing.py audit_owners.py
python3 -m pytest tests -q
python3 ownership_pairing.py --limit 10
```

The recommender prints candidates and blockers. It writes only the optional `--output` file. It never writes to Cockpit or dispatches work.

## Safety

- The live queue has no owner field. The recommender reports `needs_owner`; it does not invent an owner.
- A candidate is not an assignment. A human/accountable owner must confirm.
- Use shadow mode first. Auto-dispatch only after the design's rollout thresholds are met.
- No credentials, PHI, or secrets in reports.
