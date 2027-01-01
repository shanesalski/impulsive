#!/usr/bin/env python3
"""Read-only repository ownership audit.

Reads the live Slip queue and scans selected repo text for owner/doer hints.
Never writes to Cockpit, Git, or a project. Writes only the requested Markdown/CSV.

Usage:
  python3 scripts/audit_owners.py --output docs/owner-matrix.md --csv docs/owner-matrix.csv
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import tomllib
import urllib.request
from datetime import date
from pathlib import Path

CONFIG_PATH = Path(__file__).with_name("config.toml")


def load_config(path: Path = CONFIG_PATH) -> dict:
    with open(path, "rb") as fh:
        return tomllib.load(fh)


CONFIG = load_config()
ROOT = Path(CONFIG["repo_root"])
QUEUE_URL = CONFIG["queue_url"]
SKIP_DIRS = {".git", "node_modules", "__pycache__", "dist", ".venv", "venv", "build", "coverage"}
SKIP_FILES = {".DS_Store"}
SCAN_DIRS = CONFIG.get("scan_dirs", [])
PATTERN = re.compile(r"\b(owner|owners|assignee|assignment|agent|agents|team|owner step|doer|next owner)\b", re.I)
SECRET = re.compile(r"(?i)(token|secret|password|passwd|api[_-]?key|private[_-]?key|credential)")
REDACT = re.compile(r"(?i)\b([A-Za-z0-9_./:-]*(?:token|secret|password|passwd|api[_-]?key|private[_-]?key)[A-Za-z0-9_./:-]*)\b")


def redact(text: str, limit: int = 220) -> str:
    text = REDACT.sub("[redacted]", text)
    text = SECRET.sub("[redacted]", text)
    return " ".join(text.split())[:limit]


def read_queue(url: str | None = None) -> list[dict]:
    """Read the queue rows. GET only; never writes to Cockpit."""
    target = url or QUEUE_URL
    req = urllib.request.Request(target, headers={"User-Agent": "audit-owners/1", "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=15) as response:
        data = json.load(response)
    return data.get("rows", [])


def repo_matches() -> list[dict]:
    rows: list[dict] = []
    for rel in SCAN_DIRS:
        path = ROOT / rel
        paths = [path] if path.is_file() else []
        if path.is_dir():
            paths = [
                p
                for p in path.rglob("*")
                if p.is_file()
                and p.name not in SKIP_FILES
                and not any(part in SKIP_DIRS for part in p.parts)
                and p.suffix.lower()
                in {".md", ".txt", ".json", ".yaml", ".yml", ".toml", ".py", ".js", ".ts", ".cjs", ".sh", ".html"}
            ]
        for p in paths:
            try:
                lines = p.read_text(encoding="utf-8", errors="replace").splitlines()
            except OSError:
                continue
            hits = 0
            for no, line in enumerate(lines, 1):
                if PATTERN.search(line):
                    hits += 1
                    if hits <= 12:
                        rows.append(
                            {
                                "kind": "repo",
                                "id": "",
                                "project": "",
                                "title": p.relative_to(ROOT).as_posix(),
                                "owner": "",
                                "doer": "",
                                "status": "",
                                "source": f"{p.relative_to(ROOT).as_posix()}:{no}",
                                "last_verified": "",
                                "gap": "owner/agent/team hint found; verify against live ticket",
                                "evidence": redact(line),
                            }
                        )
            if hits > 12:
                rows.append(
                    {
                        "kind": "repo",
                        "id": "",
                        "project": "",
                        "title": f"{p.relative_to(ROOT).as_posix()} ({hits} hints)",
                        "owner": "",
                        "doer": "",
                        "status": "",
                        "source": f"{p.relative_to(ROOT).as_posix()}",
                        "last_verified": "",
                        "gap": "more than 12 hints; inspect manually",
                        "evidence": "",
                    }
                )
    return rows


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", default="docs/owner-matrix.md")
    parser.add_argument("--csv", default="docs/owner-matrix.csv")
    args = parser.parse_args()

    queue = read_queue()
    repo = repo_matches()
    rows: list[dict] = []
    for ticket in queue:
        rows.append(
            {
                "kind": "queue",
                "id": ticket.get("id", ""),
                "project": ticket.get("project", ""),
                "title": ticket.get("title", ""),
                "owner": "unknown (queue has no owner field)",
                "doer": "",
                "status": ticket.get("status", ""),
                "source": "Cockpit /api/queue/read",
                "last_verified": date.today().isoformat(),
                "gap": "owner must be assigned or confirmed",
                "evidence": "",
            }
        )
    rows.extend(repo)

    md = [
        "# Ownership matrix",
        "",
        f"Generated: {date.today().isoformat()}",
        f"Queue rows: {len(queue)}; repo hint rows: {len(repo)}; total rows: {len(rows)}",
        "",
        "Owner = accountable decision-maker/team. Doer = agent/team that executes. "
        "The live queue has no owner field; every queue row is therefore `unknown` until assigned/confirmed.",
        "",
        "## Gaps",
        "",
        "- Live queue rows have no owner/assignee field.",
        "- Repo owner hints are textual; they may be stale or duplicated.",
        "- Use the live Cockpit as task authority; use repo text only as a lead.",
        "",
        "## Queue rows",
        "",
        "| ID | Project | Status | Owner | Gap |",
        "| --- | --- | --- | --- | --- |",
    ]
    for r in [x for x in rows if x["kind"] == "queue"]:
        md.append(f"| `{r['id']}` | {r['project']} | {r['status']} | {r['owner']} | {r['gap']} |")
    md += [
        "",
        "## Repo hints",
        "",
        "| Source | Kind | Owner/doer hint | Gap |",
        "| --- | --- | --- | --- |",
    ]
    for r in [x for x in rows if x["kind"] == "repo"][:400]:
        md.append(f"| `{r['source']}` | repo | `{r['evidence'] or 'see source'}` | {r['gap']} |")

    csv_path = ROOT / args.csv
    csv_path.parent.mkdir(parents=True, exist_ok=True)
    with csv_path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.DictWriter(
            fh,
            fieldnames=[
                "kind",
                "id",
                "project",
                "title",
                "owner",
                "doer",
                "status",
                "source",
                "last_verified",
                "gap",
                "evidence",
            ],
        )
        writer.writeheader()
        writer.writerows(rows)

    md_path = ROOT / args.output
    md_path.parent.mkdir(parents=True, exist_ok=True)
    md_path.write_text("\n".join(md) + "\n", encoding="utf-8")
    print(f"wrote {md_path} and {csv_path} ({len(rows)} rows; {len(queue)} queue, {len(repo)} repo hints)")


if __name__ == "__main__":
    main()