#!/usr/bin/env python3
"""Post-deploy smoke test (standard library only): python deploy/smoke_test.py https://api.example.edu

Default checks change nothing: liveness, readiness, security headers, request IDs, docs exposure and that
protected routes demand a token. --full (staging only: it creates a user and an exam, and with a real AI provider
it spends AI calls) also registers a throwaway student, generates a four-type exam through the workers, runs code
in the sandbox, submits and waits for marking, results, mistakes and analytics."""

import argparse
import json
import secrets
import ssl
import sys
import time
import urllib.error
import urllib.request

failures: list[str] = []


def check(ok: bool, label: str, detail: str = "") -> bool:
    print(
        f"{'PASS' if ok else 'FAIL'}  {label}{f'  ({detail})' if detail and not ok else ''}"
    )
    if not ok:
        failures.append(label)
    return ok


def _decode(raw: bytes):
    if not raw:
        return None
    try:
        return json.loads(raw)
    except ValueError:
        return raw.decode(errors="replace")


class Api:
    def __init__(self, base: str, insecure: bool) -> None:
        self.base = base.rstrip("/")
        self.ctx = ssl._create_unverified_context() if insecure else None
        self.token: str | None = None

    def call(
        self,
        method: str,
        path: str,
        body: dict | None = None,
        headers: dict | None = None,
    ):
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.base + path, data=data, method=method)
        req.add_header("Content-Type", "application/json")
        if self.token:
            req.add_header("Authorization", f"Bearer {self.token}")
        for key, value in (headers or {}).items():
            req.add_header(key, value)
        try:
            with urllib.request.urlopen(req, timeout=30, context=self.ctx) as res:
                return res.status, dict(res.headers), _decode(res.read())
        except urllib.error.HTTPError as err:
            return err.code, dict(err.headers), _decode(err.read())


def lower(headers: dict) -> dict:
    return {k.lower(): v for k, v in headers.items()}


def basic(api: Api, expect_production: bool) -> None:
    status, headers, body = api.call("GET", "/api/health")
    check(
        status == 200 and body == {"status": "ok"},
        "liveness /api/health",
        f"{status} {body}",
    )
    h = lower(headers)
    check(h.get("x-content-type-options") == "nosniff", "header X-Content-Type-Options")
    check(h.get("x-frame-options") == "DENY", "header X-Frame-Options")
    check(
        "default-src 'none'" in h.get("content-security-policy", ""),
        "header Content-Security-Policy",
    )
    check(h.get("cache-control") == "no-store", "header Cache-Control: no-store")
    check(bool(h.get("x-request-id")), "response carries X-Request-ID")
    check("server" not in h or "uvicorn" not in h["server"].lower(), "no server banner")
    if expect_production:
        check(
            "max-age=" in h.get("strict-transport-security", ""),
            "header Strict-Transport-Security",
        )

    status, headers, _ = api.call(
        "GET", "/api/health", headers={"X-Request-ID": "smoke-test-1"}
    )
    check(
        lower(headers).get("x-request-id") == "smoke-test-1", "X-Request-ID propagated"
    )

    status, _, body = api.call("GET", "/api/ready")
    check(
        status == 200 and body and body.get("status") == "ok",
        "readiness /api/ready",
        f"{status} {body}",
    )

    status, _, _ = api.call("GET", "/api/docs")
    if expect_production:
        check(status == 404, "API docs hidden in production", str(status))
    status, _, _ = api.call("GET", "/api/auth/me")
    check(status == 401, "protected route needs a token", str(status))
    status, _, _ = api.call("GET", "/api/admin/stats")
    check(status == 401, "admin route needs a token", str(status))


def wait_for(fetch, done, label: str, timeout: float):
    deadline = time.time() + timeout
    while time.time() < deadline:
        value = fetch()
        if done(value):
            return value
        time.sleep(2)
    check(False, label, "timed out")
    return None


def full(api: Api, timeout: float) -> None:
    tag = secrets.token_hex(4)
    status, _, body = api.call(
        "POST",
        "/api/auth/register",
        {
            "full_name": "Smoke Test",
            "email": f"smoke-{tag}@example.com",
            "student_id": f"SMOKE-{tag}",
            "password": secrets.token_urlsafe(16),
        },
    )
    if not check(status == 201, "register throwaway student", f"{status} {body}"):
        return
    api.token = body["access_token"]
    check(api.call("GET", "/api/auth/me")[0] == 200, "authenticated /api/auth/me")

    status, _, tree = api.call("GET", "/api/topics")
    topics = [
        t["id"]
        for c in (tree or {}).get("categories", [])
        for g in c["groups"]
        for t in g["topics"]
    ]
    check(
        status == 200 and len(topics) == 179,
        "topic library has 179 topics",
        f"{status} {len(topics)}",
    )

    sections = [
        {"question_type": "mcq", "count": 2, "marks_each": 1},
        {"question_type": "theory", "count": 1, "marks_each": 4},
        {"question_type": "code_analysis", "count": 1, "marks_each": 5},
        {"question_type": "code_writing", "count": 1, "marks_each": 10},
    ]
    status, _, exam = api.call(
        "POST",
        "/api/exams",
        {
            "topics": {"topic_ids": topics[:3]},
            "sections": sections,
            "duration_minutes": 30,
        },
        headers={"Idempotency-Key": f"smoke-{tag}"},
    )
    if not check(status == 202, "create custom exam (queued)", f"{status} {exam}"):
        return
    exam_id = exam["id"]
    exam = wait_for(
        lambda: api.call("GET", f"/api/exams/{exam_id}")[2],
        lambda e: e and e["status"] in ("ready", "failed"),
        "exam generated by worker",
        timeout,
    )
    if not exam or not check(
        exam["status"] == "ready",
        "exam generated by worker",
        exam.get("failure_reason") or "",
    ):
        return

    status, _, sitting = api.call("POST", f"/api/exams/{exam_id}/sitting")
    if not check(status == 200, "start sitting", f"{status} {sitting}"):
        return
    questions = sitting["questions"]
    code_q = next(q for q in questions if q["question_type"] == "code_writing")
    program = 'public class Main { public static void main(String[] a) { System.out.println("smoke"); } }'
    status, _, run = api.call(
        "POST",
        f"/api/exams/{exam_id}/sitting/run",
        {"question_id": code_q["id"], "code": program},
    )
    if status == 503:
        print("SKIP  run code in sandbox (sandbox disabled)")
    else:
        check(
            status == 200
            and run["status"] == "ok"
            and run["stdout"].strip() == "smoke",
            "run code in sandbox",
            f"{status} {run}",
        )

    answers = {
        "mcq": {"choice": 0},
        "theory": {"text": "Encapsulation hides state behind methods."},
        "code_analysis": {"text": "It prints the result of the method calls."},
        "code_writing": {"code": program},
    }
    responses = [
        {"question_id": q["id"], "answer": answers[q["question_type"]], "seq": 1}
        for q in questions
    ]
    status, _, _ = api.call(
        "PUT", f"/api/exams/{exam_id}/sitting/responses", {"responses": responses}
    )
    check(status == 200, "autosave answers", str(status))
    status, _, submitted = api.call("POST", f"/api/exams/{exam_id}/sitting/submit")
    check(status == 200 and submitted["submitted_at"], "submit", f"{status}")

    result = wait_for(
        lambda: api.call("GET", f"/api/exams/{exam_id}/result")[2],
        lambda r: isinstance(r, dict)
        and r.get("marking_status") in ("marked", "failed"),
        "exam marked",
        timeout,
    )
    if result and check(
        result["marking_status"] == "marked",
        "exam marked",
        result.get("marking_error") or "",
    ):
        check(
            result["score"] is not None and len(result["questions"]) == len(questions),
            "result has every question",
        )
    for path in ("/api/me/results", "/api/me/mistakes", "/api/me/analytics"):
        check(api.call("GET", path)[0] == 200, f"GET {path}")
    status, _, _ = api.call("DELETE", f"/api/exams/{exam_id}")
    print(
        f"INFO  throwaway student smoke-{tag}@example.com left in place; block it from the admin API if needed"
    )


def main() -> int:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument("base_url")
    parser.add_argument(
        "--full", action="store_true", help="end-to-end exam flow (staging only)"
    )
    parser.add_argument(
        "--production", action="store_true", help="also expect HSTS and hidden docs"
    )
    parser.add_argument(
        "--insecure",
        action="store_true",
        help="accept a self-signed certificate (staging)",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=600,
        help="seconds to wait for generation and marking",
    )
    args = parser.parse_args()
    api = Api(args.base_url, args.insecure)
    basic(api, args.production)
    if args.full:
        full(api, args.timeout)
    print(
        f"\n{'FAILED: ' + ', '.join(failures) if failures else 'All smoke checks passed.'}"
    )
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
