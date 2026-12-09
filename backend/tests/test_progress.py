# ruff: noqa: F811  (fixtures are imported from test_exams)
"""Results history, mistake review, analytics and admin user management."""

from app.ai.base import GenerationError
from tests.conftest import VALID_USER
from tests.test_exams import admin, other, seeded, student  # noqa: F401
from tests.test_marking import LONG, _correct, _taken, marker  # noqa: F401
from tests.test_sittings import _exam, _start

# MIXED sections: 2 MCQs of 1 mark, theory 4, analysis 5, code 10 (21 marks). The offline marker gives full marks
# to answers of 20+ characters and half marks to shorter ones.


def _wrong_mcq_exam(client, student):
    exam_id = _exam(client, student)
    qs = _start(client, student, exam_id)["questions"]
    right = _correct(qs[0]["id"])
    answers = [
        {"question_id": qs[0]["id"], "answer": {"choice": right}, "seq": 1},
        {"question_id": qs[1]["id"], "answer": {"choice": (_correct(qs[1]["id"]) + 1) % 4}, "seq": 1},
        {"question_id": qs[2]["id"], "answer": {"text": LONG}, "seq": 1},
        {"question_id": qs[3]["id"], "answer": {"text": "It prints 3."}, "seq": 1},
    ]
    saved = client.put(f"/api/exams/{exam_id}/sitting/responses", json={"responses": answers}, headers=student)
    assert saved.status_code == 200, saved.text
    assert client.post(f"/api/exams/{exam_id}/sitting/submit", headers=student).status_code == 200
    return exam_id, qs


# ---------- History ----------


def test_results_history(client, seeded, student, other, marker):
    first, _ = _taken(client, student, {2: {"text": LONG}})
    second, _ = _wrong_mcq_exam(client, student)
    _taken(client, student, submit=False)  # in progress: not a result yet
    res = client.get("/api/me/results", headers=student).json()
    assert res["total"] == 2 and [r["exam_id"] for r in res["items"]] == [second, first]
    latest, earliest = res["items"]
    assert (earliest["marking_status"], earliest["score"], earliest["total_marks"]) == ("marked", 4, 21)
    assert earliest["percentage"] == 19.0 and latest["score"] == 7.5
    page = client.get("/api/me/results?limit=1&offset=1", headers=student).json()
    assert page["total"] == 2 and [r["exam_id"] for r in page["items"]] == [first]
    assert client.get("/api/me/results", headers=other).json() == {"total": 0, "items": []}
    assert client.get("/api/me/results").status_code == 401


def test_unmarked_results_hide_scores_and_mistakes(client, seeded, student, marker):
    marker.script = [GenerationError("bad request", retryable=False)]
    exam_id, _ = _taken(client, student, {2: {"text": LONG}})
    item = client.get("/api/me/results", headers=student).json()["items"][0]
    assert item["marking_status"] == "failed" and item["score"] is None and item["percentage"] is None
    assert client.get("/api/me/mistakes", headers=student).json()["total"] == 0
    assert client.get("/api/me/analytics", headers=student).json()["exams_marked"] == 0


# ---------- Mistake review ----------


def test_mistakes_list_lost_marks_with_answer_keys(client, seeded, student, other, marker):
    exam_id, qs = _wrong_mcq_exam(client, student)
    res = client.get("/api/me/mistakes", headers=student).json()
    # Wrong MCQ, half-marked analysis and unanswered code; the right MCQ and full-marks theory are not mistakes.
    assert res["total"] == 3
    by_id = {m["question"]["id"]: m for m in res["items"]}
    assert set(by_id) == {qs[1]["id"], qs[3]["id"], qs[4]["id"]}
    assert [m["question"]["position"] for m in res["items"]] == sorted(m["question"]["position"] for m in res["items"])
    wrong = by_id[qs[1]["id"]]
    assert wrong["exam_id"] == exam_id and wrong["awarded"] == 0 and wrong["max_marks"] == 1
    assert wrong["correct_answer"] == {"correct_option": _correct(qs[1]["id"])} and wrong["explanation"]
    assert wrong["student_answer"]["choice"] != _correct(qs[1]["id"])
    analysis = by_id[qs[3]["id"]]
    assert (
        analysis["awarded"] == 2.5 and analysis["criteria"] and analysis["student_answer"] == {"text": "It prints 3."}
    )
    assert by_id[qs[4]["id"]]["student_answer"] is None
    assert client.get("/api/me/mistakes", headers=other).json()["total"] == 0


def test_mistake_filters_and_paging(client, seeded, student, marker):
    _, qs = _wrong_mcq_exam(client, student)
    get = lambda q: client.get(f"/api/me/mistakes?{q}", headers=student)  # noqa: E731
    assert [m["question"]["id"] for m in get("question_type=mcq").json()["items"]] == [qs[1]["id"]]
    assert get("question_type=code_writing").json()["total"] == 1
    topic = qs[1]["topic"]["id"]
    assert all(m["question"]["topic"]["id"] == topic for m in get(f"topic_id={topic}").json()["items"])
    difficulty = qs[1]["difficulty"]
    assert all(m["question"]["difficulty"] == difficulty for m in get(f"difficulty={difficulty}").json()["items"])
    page = get("limit=2&offset=2").json()
    assert page["total"] == 3 and len(page["items"]) == 1
    analytics = client.get("/api/me/analytics", headers=student).json()
    category = analytics["by_category"][0]["key"]
    assert get(f"category_id={category}").json()["total"] >= 1
    assert get("difficulty=impossible").status_code == 422
    assert get("question_type=essay").status_code == 422


# ---------- Analytics ----------


def test_analytics_across_exams(client, seeded, student, marker):
    empty = client.get("/api/me/analytics", headers=student).json()
    assert empty["exams_marked"] == 0 and empty["average_percentage"] is None and empty["by_topic"] == []
    first, _ = _taken(client, student, {2: {"text": LONG}})
    _wrong_mcq_exam(client, student)
    a = client.get("/api/me/analytics", headers=student).json()
    assert (a["exams_submitted"], a["exams_marked"]) == (2, 2)
    assert (a["awarded"], a["max_marks"]) == (11.5, 42)
    assert a["average_percentage"] == round((19.0 + 35.7) / 2, 1) and a["best_percentage"] == 35.7
    assert [p["percentage"] for p in a["trend"]] == [19.0, 35.7] and a["trend"][0]["exam_id"] == first
    for dim in ("by_category", "by_chapter", "by_topic", "by_question_type", "by_difficulty"):
        assert sum(b["awarded"] for b in a[dim]) == 11.5 and sum(b["max_marks"] for b in a[dim]) == 42
        assert sum(b["questions"] for b in a[dim]) == 10
        assert [b["percentage"] for b in a[dim]] == sorted(b["percentage"] for b in a[dim])
    types = {b["key"]: b for b in a["by_question_type"]}
    assert (types["mcq"]["questions"], types["mcq"]["awarded"], types["mcq"]["max_marks"]) == (4, 1, 4)
    assert types["code_writing"]["percentage"] == 0 and types["theory"]["percentage"] == 100
    assert 0 < len(a["weakest_topics"]) <= 5 and all(b["percentage"] < 100 for b in a["weakest_topics"])


# ---------- Admin ----------


def _login(client, email, password):
    return client.post("/api/auth/login", json={"identifier": email, "password": password})


def test_admin_lists_and_searches_users(client, seeded, student, other, admin):
    assert client.get("/api/admin/users", headers=student).status_code == 403
    res = client.get("/api/admin/users", headers=admin).json()
    assert res["total"] == 3 and {u["email"] for u in res["items"]} >= {"ada@example.com", "other@example.com"}
    assert "password_hash" not in res["items"][0]
    found = client.get("/api/admin/users?q=CSE-2024", headers=admin).json()
    assert [u["email"] for u in found["items"]] == ["ada@example.com"]
    assert client.get("/api/admin/users?q=%25", headers=admin).json()["total"] == 0  # LIKE wildcards are literal
    assert client.get("/api/admin/users?role=admin", headers=admin).json()["total"] == 1
    assert client.get("/api/admin/users?limit=1", headers=admin).json()["total"] == 3


def test_admin_user_detail_and_stats(client, seeded, student, admin, marker):
    _taken(client, student, {2: {"text": LONG}})
    ada = client.get("/api/admin/users?q=ada", headers=admin).json()["items"][0]
    detail = client.get(f"/api/admin/users/{ada['id']}", headers=admin).json()
    assert (detail["exams_created"], detail["exams_submitted"], detail["exams_marked"]) == (1, 1, 1)
    assert detail["average_percentage"] == 19.0
    missing = "00000000-0000-0000-0000-000000000000"
    assert client.get(f"/api/admin/users/{missing}", headers=admin).status_code == 404
    stats = client.get("/api/admin/stats", headers=admin).json()
    assert stats["users"]["total"] == 2 and stats["users"]["admin"] == 1 and stats["users"]["inactive"] == 0
    assert stats["exams"] == {"ready": 1} and stats["sittings"] == {"submitted": 1}
    assert stats["marking"] == {"marked": 1} and stats["ai_calls_last_24h"]["success"] >= 1
    assert client.get("/api/admin/stats", headers=student).status_code == 403


def test_admin_blocks_and_unblocks_users(client, seeded, registered, admin):
    user_id = client.get("/api/admin/users?q=ada", headers=admin).json()["items"][0]["id"]
    blocked = client.patch(f"/api/admin/users/{user_id}", json={"is_active": False}, headers=admin)
    assert blocked.status_code == 200 and blocked.json()["is_active"] is False
    student = {"Authorization": f"Bearer {registered['access_token']}"}
    assert client.get("/api/me/results", headers=student).status_code == 401
    assert client.post("/api/auth/refresh", json={"refresh_token": registered["refresh_token"]}).status_code == 401
    assert _login(client, VALID_USER["email"], VALID_USER["password"]).status_code in (401, 403)
    assert client.patch(f"/api/admin/users/{user_id}", json={"is_active": True}, headers=admin).status_code == 200
    fresh = _login(client, VALID_USER["email"], VALID_USER["password"])
    assert fresh.status_code == 200
    # A token from before the block is simply invalid; it must not sign the user out of the new session.
    assert client.post("/api/auth/refresh", json={"refresh_token": registered["refresh_token"]}).status_code == 401
    assert client.post("/api/auth/refresh", json={"refresh_token": fresh.json()["refresh_token"]}).status_code == 200
    # Unblocking does not bring back access tokens issued before the block, even though they have not expired.
    assert client.get("/api/me/results", headers=student).status_code == 401
    assert (
        client.get("/api/me/results", headers={"Authorization": f"Bearer {fresh.json()['access_token']}"}).status_code
        == 200
    )


def test_blocking_revokes_trusted_login_devices(client, seeded, registered, admin):
    from sqlalchemy import select

    from app.db import SessionLocal
    from app.models import User
    from app.services.auth import trusted_device

    def trusted() -> bool:
        with SessionLocal() as db:
            user = db.scalar(select(User).where(User.email == VALID_USER["email"].lower()))
            return trusted_device(user, registered["device_token"]) is not None

    assert trusted()
    user_id = client.get("/api/admin/users?q=ada", headers=admin).json()["items"][0]["id"]
    client.patch(f"/api/admin/users/{user_id}", json={"is_active": False}, headers=admin)
    client.patch(f"/api/admin/users/{user_id}", json={"is_active": True}, headers=admin)
    assert not trusted()


def test_breakdown_ranks_by_exact_score_and_keeps_near_perfect_topics():
    from app.services.progress import _breakdown

    rows = [("a", "Alpha", 1, 99.6, 100), ("b", "Beta", 1, 99.5, 100), ("c", "Gamma", 1, 2.0, 2)]
    ranked = _breakdown(rows)
    assert [b.key for b in ranked] == ["b", "a", "c"]
    assert [b.key for b in ranked if b.awarded < b.max_marks] == ["b", "a"]


def test_admin_roles_and_self_protection(client, seeded, student, admin):
    me = client.get("/api/admin/users?role=admin", headers=admin).json()["items"][0]["id"]
    ada = client.get("/api/admin/users?q=ada", headers=admin).json()["items"][0]["id"]
    assert client.patch(f"/api/admin/users/{me}", json={"role": "student"}, headers=admin).status_code == 409
    assert client.patch(f"/api/admin/users/{me}", json={"is_active": False}, headers=admin).status_code == 409
    assert client.patch(f"/api/admin/users/{me}", json={"role": "admin"}, headers=admin).status_code == 200
    assert client.patch(f"/api/admin/users/{ada}", json={"password_hash": "x"}, headers=admin).status_code == 422
    assert client.patch(f"/api/admin/users/{ada}", json={"role": "owner"}, headers=admin).status_code == 422
    assert client.patch(f"/api/admin/users/{ada}", json={"role": "admin"}, headers=student).status_code == 403
    promoted = client.patch(f"/api/admin/users/{ada}", json={"role": "admin"}, headers=admin)
    assert promoted.status_code == 200 and promoted.json()["role"] == "admin"
    assert client.get("/api/admin/stats", headers=student).status_code == 200  # takes effect at once
    assert client.patch(f"/api/admin/users/{me}", json={"role": "student"}, headers=student).status_code == 200
    assert client.get("/api/admin/stats", headers=admin).status_code == 403


# ---------- Topic identity through the exam flow ----------


def _paths(items):
    return [(p["category"]["name"], p["group"]["name"], p["topic"]["name"]) for p in items]


def test_topic_names_flow_from_library_to_results(client, seeded, student, marker):
    exam_id, qs = _wrong_mcq_exam(client, student)
    exam = client.get(f"/api/exams/{exam_id}", headers=student).json()
    paths = _paths(exam["topics"])
    assert paths and all(all(names) for names in paths)
    for q in qs:
        assert (q["category"]["name"], q["chapter"]["name"], q["topic"]["name"]) in paths

    summary = client.get("/api/exams", headers=student).json()["items"][0]
    assert _paths(summary["topics_preview"]) == paths[:3]
    result = client.get(f"/api/exams/{exam_id}/result", headers=student).json()
    assert _paths(result["topics"]) == paths
    assert all(q["chapter"]["name"] and q["category"]["name"] for q in result["questions"])
    history = client.get("/api/me/results", headers=student).json()["items"][0]
    assert _paths(history["topics_preview"]) == paths[:3]
    mistake = client.get("/api/me/mistakes", headers=student).json()["items"][0]
    assert mistake["question"]["chapter"]["name"]


def test_custom_exam_title_and_sitting_name_the_topics(client, seeded, student, marker):
    exam_id = _exam(client, student)
    exam = client.get(f"/api/exams/{exam_id}", headers=student).json()
    assert exam["title"] == "Builder & Facade"
    sitting = _start(client, student, exam_id)
    assert [p["topic"]["name"] for p in sitting["topics"]] == ["Builder", "Facade"]
    assert {p["category"]["name"] for p in sitting["topics"]} == {"Design Patterns"}
