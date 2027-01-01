#!/usr/bin/env python3
"""Read-only shadow recommender for Slip ownership and pairing.

Prototype for the builder role. It reads the live Cockpit queue and repository
hint rows, then suggests a task class, hard filters, and a candidate doer role
with reasons. It never writes to Cockpit, never dispatches an agent, never
changes a queue row, and never spends money.

Design rules enforced here:
  1. Deterministic rules first. No model call and no network beyond one GET.
  2. Hard filters run before scoring. A filtered task gets no doer pairing.
  3. The live queue has no owner field. This script never invents an owner.
     It reports `unassigned` and says a human must decide.
  4. One writer per file is assumed by Agent Workspace. This script writes only
     the optional local report you pass with --output.

Usage:
  python3 scripts/ownership_pairing.py --limit 10
  python3 scripts/ownership_pairing.py --format json > /tmp/pairing.json
  python3 scripts/ownership_pairing.py --output docs/ownership-recommendations.md

Exit codes: 0 ok, 2 queue unreachable or bad input, 3 no rows to recommend.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import tomllib
from collections import Counter
from pathlib import Path
from typing import Any
from urllib.request import Request, urlopen

# Keep the queue read-only by construction. Nothing in this file writes.
HTTP_METHOD = "GET"
CONFIG_PATH = Path(__file__).with_name("config.toml")


def load_config(path: Path = CONFIG_PATH) -> dict:
    """Load runtime values from TOML instead of hardcoding them here."""
    with open(path, "rb") as fh:
        return tomllib.load(fh)

# Prototype roster. These are capability roles, not people and not a personnel
# record. Replace with the verified owner matrix before any assisted run.
ROSTER: dict[str, dict[str, Any]] = {
    "builder": {
        "label": "Builder agent",
        "classes": {"build", "fix"},
        "adjacent": {"review"},
        "writes_code": True,
        "note": "Executes reversible code or doc changes under a file lease.",
    },
    "reviewer": {
        "label": "Independent reviewer",
        "classes": {"review"},
        "adjacent": {"build"},
        "writes_code": False,
        "note": "Reads, diffs, and verifies. Does not approve its own work.",
    },
    "researcher": {
        "label": "Researcher",
        "classes": {"research"},
        "adjacent": {"docs"},
        "writes_code": False,
        "note": "Gathers and cites evidence. Writes no production code.",
    },
    "docs": {
        "label": "Docs writer",
        "classes": {"docs"},
        "adjacent": {"review"},
        "writes_code": False,
        "note": "Writes docs and templates only.",
    },
}

# Ordered classification rules. First match sets the class; all matches are kept
# for the audit trail. Rules are intentionally simple and grep-able.
CLASS_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("deploy", re.compile(r"\b(deploy|release|rollout|publish to prod|ship to prod)\b", re.I)),
    ("spend", re.compile(r"\b(payment|payments|invoice|charge|refund|checkout|billing|subscription)\b", re.I)),
    ("auth", re.compile(r"\b(auth|oauth|permission|permissions|role|roles|firestore rules|access control|admin)\b", re.I)),
    ("legal", re.compile(r"\b(legal|privacy|compliance|consent|patient|clinic|hipaa|pii)\b", re.I)),
    ("review", re.compile(r"\b(review|audit|verify|verification|inspect|compare|check every)\b", re.I)),
    ("research", re.compile(r"\b(research|bibliograph|citation|citations|source|sources|survey)\b", re.I)),
    ("docs", re.compile(r"\b(doc|docs|readme|guide|template|handoff|report|summary|audit log)\b", re.I)),
    ("fix", re.compile(r"\b(fix|repair|bug|defect|broken|error|failing|wrong|messaging)\b", re.I)),
    ("build", re.compile(
        r"\b(implement|add|wire|integrate|split|move|refactor|build|create|update|change|"
        r"set up|setup|migration|migrate|support|availability|write|persist|land|normalize|"
        r"embed|derive|replace|remove|connect|configure|run|prove|contain|enforce)\b",
        re.I,
    )),
]

# Hard filters run before scoring. Any hit blocks automatic pairing.
HARD_RULES: list[tuple[str, str, re.Pattern[str]]] = [
    (
        "irreversible",
        "deploy, release, merge, push, or a public change that cannot be undone cleanly",
        re.compile(
            r"\b(deploy|release|rollout|merge to main|push to remote|push|cherry-pick|reconcile local main|"
            r"publish|ship to prod|rename the public|change the domain|rotate the key|delete the project)\b",
            re.I,
        ),
    ),
    (
        "spend",
        "payment, charge, refund, billing, or checkout action",
        re.compile(
            r"\b(payment|payments|invoice|charge|refund|checkout|billing|subscription|buy|order)\b",
            re.I,
        ),
    ),
    (
        "auth_permission",
        "auth, OAuth, roles, permissions, or access-control change",
        re.compile(
            r"\b(auth|oauth|permission|permissions|role|roles|firestore rules|access control|admin)\b",
            re.I,
        ),
    ),
    (
        "privacy_legal",
        "patient, clinic, legal, consent, privacy, or personal-data handling",
        re.compile(
            r"\b(legal|privacy|compliance|consent|patient|clinic|hipaa|pii|personal data)\b",
            re.I,
        ),
    ),
    (
        "destructive",
        "delete, drop, reset, overwrite, or migrate data or state",
        re.compile(
            r"\b(delete|drop|reset|overwrite|migrate|destroy|purge|drop collection)\b",
            re.I,
        ),
    ),
]

STATUS_BLOCKED = {"blocked", "blocked_on_human", "waiting"}
STATUS_DONE = {"done", "complete", "closed"}


def load_audit_owners():
    """Import the existing read-only audit helpers, or return None."""
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        import audit_owners  # noqa: PLC0415 - local helper, read-only

        return audit_owners
    except Exception:  # noqa: BLE001
        return None


def fetch_queue(url: str) -> list[dict[str, Any]]:
    """GET the queue and return rows. No POST, PUT, PATCH, or DELETE exists."""
    audit = load_audit_owners()
    if audit is not None:
        # Reuse the existing read-only queue reader.
        return audit.read_queue(url)
    request = Request(url, headers={"User-Agent": "ownership-pairing/1", "Accept": "application/json"}, method=HTTP_METHOD)
    with urlopen(request, timeout=20) as response:
        payload = json.load(response)
    if isinstance(payload, dict):
        rows = payload.get("rows", [])
    else:
        rows = payload
    if not isinstance(rows, list):
        raise ValueError("queue response has no row list")
    return [row for row in rows if isinstance(row, dict)]


def classify(title: str) -> tuple[str, list[str]]:
    """Return (task_class, all_rule_names). Deterministic and ordered."""
    hits: list[str] = []
    for name, pattern in CLASS_RULES:
        if pattern.search(title):
            hits.append(name)
    if not hits:
        return "unknown", []
    return hits[0], hits


def hard_filters(title: str) -> list[dict[str, str]]:
    """Return every hard filter hit, with the reason. Runs before scoring."""
    found: list[dict[str, str]] = []
    for code, reason, pattern in HARD_RULES:
        if pattern.search(title):
            found.append({"code": code, "reason": reason})
    return found


def repo_hint_index(rows: list[dict[str, Any]], project: str) -> list[dict[str, str]]:
    """Repo hints whose path or title mentions the project key. Read-only scan result."""
    key = re.sub(r"[^a-z0-9]+", "", project.lower()) if project else ""
    if not key:
        return []
    matched: list[dict[str, str]] = []
    for row in rows:
        source = str(row.get("source", "")).lower()
        title = str(row.get("title", "")).lower()
        if key in source or key in title:
            matched.append({"source": str(row.get("source", "")), "evidence": str(row.get("evidence", ""))[:180]})
    return matched[:20]


def score_role(
    role: str,
    card: dict[str, Any],
    task_class: str,
    title: str,
    hints: list[dict[str, str]],
    status: str,
) -> dict[str, Any]:
    """Weighted, inspectable score. Weights are prototype values, not truth."""
    reasons: list[str] = []
    score = 0

    if task_class in card["classes"]:
        score += 60
        reasons.append(f"task class '{task_class}' matches the role's primary classes")
    elif task_class in card.get("adjacent", set()):
        score += 30
        reasons.append(f"task class '{task_class}' is adjacent to the role's scope")
    else:
        reasons.append(f"task class '{task_class}' is outside this role's scope")

    words = set(re.findall(r"[a-z]{4,}", title.lower()))
    tags = {
        "build": {"implement", "add", "wire", "integrate", "build", "create", "update", "change", "split", "move"},
        "fix": {"fix", "repair", "bug", "defect", "broken", "error", "failing", "wrong", "messaging"},
        "review": {"review", "audit", "verify", "inspect", "compare"},
        "research": {"research", "bibliograph", "citation", "sources", "survey"},
        "docs": {"doc", "readme", "guide", "template", "handoff", "report", "summary"},
    }.get(task_class, set())
    hits = sorted(words & tags)
    if hits:
        score += min(20, 5 * len(hits))
        reasons.append("title keywords: " + ", ".join(hits[:5]))
    else:
        reasons.append("no title keyword overlap")

    if hints:
        score += min(15, 5 * len(hints))
        reasons.append(f"{len(hints)} repo hint(s) mention this project")
    else:
        reasons.append("no repo hint for this project")

    if status == "todo":
        score += 10
        reasons.append("status is todo, so work is still open")
    elif status in STATUS_BLOCKED:
        score -= 40
        reasons.append("status is blocked, so the doer cannot start yet")
    elif status in STATUS_DONE:
        score -= 80
        reasons.append("status is done, so there is nothing to pair")

    score = max(0, min(100, score))
    if score >= 70:
        confidence = "high"
    elif score >= 45:
        confidence = "medium"
    elif score >= 20:
        confidence = "low"
    else:
        confidence = "none"
    return {"role": role, "label": card["label"], "score": score, "confidence": confidence, "reasons": reasons}


def recommend(row: dict[str, Any], repo_rows: list[dict[str, Any]]) -> dict[str, Any]:
    """Build one recommendation object. Pure function, no side effects."""
    task_id = str(row.get("id", ""))
    project = str(row.get("project", ""))
    status = str(row.get("status", ""))
    title = str(row.get("title", ""))

    task_class, class_rules = classify(title)
    filters = hard_filters(title)
    hints = repo_hint_index(repo_rows, project)

    base: dict[str, Any] = {
        "task_id": task_id,
        "project": project,
        "status": status,
        "title": title,
        "task_class": task_class,
        "classification_rules": class_rules,
        "hard_filters": filters,
        "evidence": {"repo_hints_total": len(repo_rows), "repo_hints_for_project": len(hints)},
    }

    if status in STATUS_DONE:
        base.update(
            {
                "pairing_state": "skip_done",
                "owner": {"value": "unassigned", "basis": "done work still needs a recorded owner/verifier if the record is incomplete"},
                "doer": None,
                "next_action": "No pairing. Close or correct the record; do not dispatch.",
            }
        )
        return base

    if status in STATUS_BLOCKED:
        base.update(
            {
                "pairing_state": "blocked_status",
                "owner": {"value": "unassigned", "basis": "blocked work needs the blocking decision owner, not a doer"},
                "doer": None,
                "next_action": "No pairing. Resolve the blocker and record the owner first.",
            }
        )
        return base

    if task_class == "unknown":
        base.update(
            {
                "pairing_state": "needs_owner",
                "owner": {
                    "value": "unassigned",
                    "basis": "no classification rule matched the title, so the task class and the owner are both unclear",
                },
                "doer": None,
                "next_action": "No pairing. A human must name the accountable owner and confirm the task class.",
            }
        )
        return base

    if filters:
        codes = ", ".join(f["code"] for f in filters)
        base.update(
            {
                "pairing_state": "blocked_approval",
                "owner": {
                    "value": "unassigned",
                    "basis": f"hard filter hit: {codes}. A human must own and approve before any work starts.",
                },
                "doer": None,
                "next_action": f"Stop before pairing. Human owner decides and records approval for: {codes}.",
            }
        )
        return base

    scored = [
        score_role(role, card, task_class, title, hints, status)
        for role, card in ROSTER.items()
    ]
    scored.sort(key=lambda item: (-item["score"], item["role"]))
    top = scored[0]
    runner_up = scored[1] if len(scored) > 1 else None

    if top["confidence"] == "none":
        base.update(
            {
                "pairing_state": "needs_owner",
                "owner": {"value": "unassigned", "basis": "no accountable owner is recorded and the task class is ambiguous"},
                "doer": None,
                "next_action": "No pairing. A human must name the accountable owner and confirm the task class.",
            }
        )
        return base

    base.update(
        {
            "pairing_state": "candidate_shadow",
            "owner": {
                "value": "unassigned",
                "basis": "the live queue has no owner field; RACI requires one accountable owner before dispatch",
            },
            "doer": {
                **top,
                "runner_up": runner_up,
                "note": ROSTER[top["role"]]["note"],
                "rollout": "shadow first; assisted only after the owner confirms",
            },
            "next_action": (
                "Shadow run only. A human confirms the owner and doer, then watches the result. "
                "No auto-dispatch."
            ),
        }
    )
    return base


def render_text(recommendations: list[dict[str, Any]], limit: int | None = None) -> str:
    lines = [
        f"Queue rows read: {len(recommendations)}",
        f"Pairing states: {dict(Counter(r['pairing_state'] for r in recommendations))}",
        "",
    ]
    for row in recommendations[:limit] if limit else recommendations:
        lines.append(f"{row['task_id']} | {row['project']} | {row['status']} | class={row['task_class']}")
        lines.append(f"  state: {row['pairing_state']}")
        if row["hard_filters"]:
            lines.append("  filters: " + "; ".join(f"{f['code']} ({f['reason']})" for f in row["hard_filters"]))
        if row["doer"]:
            doer = row["doer"]
            lines.append(
                f"  doer: {doer['role']} ({doer['label']}) score={doer['score']} confidence={doer['confidence']}"
            )
            for reason in doer["reasons"]:
                lines.append(f"    - {reason}")
            if doer.get("runner_up"):
                lines.append(f"    runner-up: {doer['runner_up']['role']} score={doer['runner_up']['score']}")
        lines.append(f"  owner: {row['owner']['value']} - {row['owner']['basis']}")
        lines.append(f"  next: {row['next_action']}")
        lines.append("")
    return "\n".join(lines).rstrip() + "\n"


def render_json(recommendations: list[dict[str, Any]], limit: int | None = None) -> str:
    payload = {
        "prototype": True,
        "note": "Read-only shadow output. No dispatch, no Cockpit writes, no owner invented.",
        "count": len(recommendations),
        "recommendations": recommendations[:limit] if limit else recommendations,
    }
    return json.dumps(payload, indent=2, ensure_ascii=False) + "\n"


def render_markdown(recommendations: list[dict[str, Any]], limit: int | None = None) -> str:
    rows = recommendations[:limit] if limit else recommendations
    lines = [
        "# Ownership pairing recommendations (shadow prototype)",
        "",
        "Generated by `scripts/ownership_pairing.py`. Read-only. No Cockpit writes and no dispatch.",
        "",
        f"Rows: {len(recommendations)}. States: {dict(Counter(r['pairing_state'] for r in recommendations))}",
        "",
        "| Task | Project | Status | Class | Filters | Doer role | Score | Confidence | State |",
        "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for row in rows:
        doer = row["doer"]
        doer_text = doer["role"] if doer else "-"
        score = str(doer["score"]) if doer else "-"
        confidence = doer["confidence"] if doer else "-"
        filters = ", ".join(f["code"] for f in row["hard_filters"]) or "-"
        lines.append(
            f"| `{row['task_id']}` | {row['project']} | {row['status']} | {row['task_class']} | "
            f"{filters} | {doer_text} | {score} | {confidence} | {row['pairing_state']} |"
        )
    lines += [
        "",
        "Owners are intentionally `unassigned`. The queue has no owner field; a human must decide.",
        "",
    ]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Read-only shadow ownership recommender (no dispatch).")
    parser.add_argument("--config", default=str(CONFIG_PATH))
    parser.add_argument("--queue-url", default=None)
    parser.add_argument("--format", choices=("text", "json", "md"), default="text")
    parser.add_argument("--limit", type=int, default=None, help="Max rows to print/emit. Summary always uses all rows.")
    parser.add_argument("--output", help="Write the report to this local path. Default: stdout only.")
    parser.add_argument("--no-repo-scan", action="store_true", help="Skip the repo hint scan (faster, weaker evidence).")
    args = parser.parse_args(argv)
    config = load_config(Path(args.config))
    queue_url = args.queue_url or config.get("queue_url")
    if not queue_url:
        print("No queue URL: pass --queue-url or set queue_url in config.toml", file=sys.stderr)
        return 2

    if args.limit is not None and args.limit < 1:
        print("--limit must be 1 or more", file=sys.stderr)
        return 2

    try:
        rows = fetch_queue(queue_url)
    except Exception as exc:  # noqa: BLE001 - report any read failure plainly
        print(f"Queue read failed: {exc}", file=sys.stderr)
        print("Nothing was written. The queue stays read-only.", file=sys.stderr)
        return 2

    if not rows:
        print("Queue returned no rows. Nothing to recommend.", file=sys.stderr)
        return 3

    repo_rows: list[dict[str, Any]] = []
    if not args.no_repo_scan:
        audit = load_audit_owners()
        if audit is None:
            print("Repo hint scan unavailable (audit_owners.py not importable).", file=sys.stderr)
        else:
            try:
                repo_rows = audit.repo_matches()
            except Exception as exc:  # noqa: BLE001
                print(f"Repo hint scan unavailable: {exc}", file=sys.stderr)
                repo_rows = []

    recommendations = [recommend(row, repo_rows) for row in rows]
    renderer = {"text": render_text, "json": render_json, "md": render_markdown}[args.format]
    report = renderer(recommendations, args.limit)

    if args.output:
        target = Path(args.output)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(report, encoding="utf-8")
        print(f"wrote {target} ({len(recommendations)} rows; {len(repo_rows)} repo hints)")
    else:
        print(report, end="" if report.endswith("\n") else "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())