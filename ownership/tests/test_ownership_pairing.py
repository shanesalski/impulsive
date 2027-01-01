"""Tests for the read-only ownership recommender."""

from __future__ import annotations

import importlib.util
import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "ownership_pairing.py"


def load_script():
    spec = importlib.util.spec_from_file_location("ownership_pairing", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def op():
    return load_script()


def row(task_id="TASK-901", project="slip", status="todo", title=""):
    return {"id": task_id, "project": project, "status": status, "title": title}


def test_classify_uses_first_matching_rule(op):
    task_class, rules = op.classify("deploy the fix to production")
    assert task_class == "deploy"
    assert "fix" in rules


def test_spend_filter_blocks_pairing(op):
    filters = op.hard_filters("make payment states financially reliable")
    assert any(f["code"] == "spend" for f in filters)


def test_done_row_is_not_paired(op):
    result = op.recommend(row(status="done", title="fix the broken build"), [])
    assert result["pairing_state"] == "skip_done"
    assert result["doer"] is None


def test_blocked_row_is_not_paired(op):
    result = op.recommend(row(status="blocked", title="fix the broken build"), [])
    assert result["pairing_state"] == "blocked_status"
    assert result["doer"] is None


def test_unknown_title_needs_owner(op):
    result = op.recommend(row(title="TASK-901: handle it"), [])
    assert result["task_class"] == "unknown"
    assert result["pairing_state"] == "needs_owner"
    assert result["doer"] is None


def test_hard_filter_has_no_doer(op):
    result = op.recommend(row(title="delete the old collection and migrate rows"), [])
    assert result["pairing_state"] == "blocked_approval"
    assert result["doer"] is None
    assert {f["code"] for f in result["hard_filters"]} >= {"destructive"}


def test_candidate_names_a_role_and_leaves_owner_unassigned(op):
    result = op.recommend(
        row(
            project="spark",
            title="resolve the research brief citations into a verified bibliography",
        ),
        [{"source": "docs/research/brief.md", "evidence": "citations"}],
    )
    assert result["pairing_state"] == "candidate_shadow"
    assert result["doer"]["role"] == "researcher"
    assert result["doer"]["score"] >= 70
    assert result["owner"]["value"] == "unassigned"


def test_recommendation_is_json_serialisable(op):
    result = op.recommend(row(title="fix the pickup approval message"), [])
    json.dumps(result)


def test_fetch_queue_uses_get_only(op):
    seen: list[str] = []

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802 - http.server naming
            seen.append("GET")
            body = json.dumps({"rows": [row(title="fix the broken build")]}).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_POST(self):  # noqa: N802
            seen.append("POST")
            self.send_response(405)
            self.end_headers()

        def log_message(self, *args):
            return None

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        rows = op.fetch_queue(f"http://127.0.0.1:{server.server_port}/api/queue/read")
    finally:
        server.shutdown()
    assert len(rows) == 1
    assert seen == ["GET"]