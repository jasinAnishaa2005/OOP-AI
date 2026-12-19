# ruff: noqa: F811  (fixtures are imported from test_exams)
"""Administrator re-marking: bounded by the rubric, audited, admin-only, and reflected everywhere the student looks."""

import threading
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from app.db import SessionLocal
from app.main import app
from app.models import ExamSitting, MarkAdjustment
from tests.test_exams import admin, other, seeded, student  # noqa: F401
from tests.test_marking import LONG, _result, _taken, marker  # noqa: F401
from tests.test_sittings import _exam, _start

ANSWERS = {0: {"choice": 0}, 2: {"text": LONG}, 3: {"text": "It prints 3."}}


@pytest.fixture
def marked(client, seeded, student, marker) -> tuple[str, dict]:
    """A marked MIXED exam: MCQ 1 answered, MCQ 2 blank, theory and analysis answered, code writing blank."""
    exam_id, qs = _taken(client, student, ANSWERS)
    result = _result(client, student, exam_id)
    assert result["marking_status"] == "marked"
    return exam_id, {q["position"]: q for q in result["questions"]}


def _remark(client, headers, exam_id, question_id, **body):
    return client.patch(f"/api/admin/exams/{exam_id}/marks/{question_id}", json=body, headers=headers)


def _adjustments() -> int:
    with SessionLocal() as db:
        return len(db.scalars(select(MarkAdjustment)).all())


def test_admin_sees_student_answers_and_marks(client, marked, student, admin):
    exam_id, qs = marked
    res = client.get(f"/api/admin/exams/{exam_id}/result", headers=admin)
    assert res.status_code == 200, res.text
    data = res.json()
    assert (data["student_name"], data["student_email"], data["student_id"]) == (
        "Ada Lovelace",
        "ada@example.com",
        "CSE-2024-001",
    )
    assert data["score"] == _result(client, student, exam_id)["score"] and data["adjustments"] == []
    theory = next(q for q in data["questions"] if q["id"] == qs[3]["id"])
    assert theory["student_answer"] == {"text": LONG} and theory["criteria"] and not theory["adjusted"]
    assert client.get(f"/api/admin/exams/{exam_id}/result", headers=student).status_code == 403
    assert client.get(f"/api/admin/exams/{exam_id}/result").status_code == 401


def test_result_needs_a_submitted_exam(client, seeded, student, admin, marker):
    assert client.get(f"/api/admin/exams/{uuid.uuid4()}/result", headers=admin).json()["detail"] == "Exam not found"
    exam_id = _exam(client, student)
    res = client.get(f"/api/admin/exams/{exam_id}/result", headers=admin)
    assert (res.status_code, res.json()["detail"]) == (404, "This exam has not been started")
    qs = _start(client, student, exam_id)["questions"]
    assert client.get(f"/api/admin/exams/{exam_id}/result", headers=admin).status_code == 409
    res = _remark(client, admin, exam_id, qs[0]["id"], awarded=1, reason="Bad key")
    assert (res.status_code, res.json()["detail"]) == (409, "Only a marked exam can be re-marked")


def test_rubric_remark_updates_score_everywhere_and_is_audited(client, marked, student, admin):
    exam_id, qs = marked
    theory = qs[3]
    before = _result(client, student, exam_id)
    mistakes_before = client.get("/api/me/mistakes", headers=student).json()["total"]
    assert theory["awarded"] == theory["max_marks"] == 4 and len(theory["criteria"]) == 2

    new = [0.5, theory["criteria"][1]["marks"] - 1]
    res = _remark(client, admin, exam_id, theory["id"], criteria=new, reason="  Example does not compile.  ")
    assert res.status_code == 200, res.text
    score = before["score"] - 4 + sum(new)
    assert res.json()["score"] == score

    after = _result(client, student, exam_id)
    q = next(x for x in after["questions"] if x["id"] == theory["id"])
    assert q["awarded"] == sum(new) and [c["awarded"] for c in q["criteria"]] == new and q["adjusted"]
    assert [c["comment"] for c in q["criteria"]] == [c["comment"] for c in theory["criteria"]]
    assert sum(x["adjusted"] for x in after["questions"]) == 1
    assert after["score"] == score and after["percentage"] == round(100 * score / 21, 1)
    for dim in ("by_topic", "by_question_type", "by_difficulty"):
        assert sum(b["awarded"] for b in after[dim]) == score
    history = client.get("/api/me/results", headers=student).json()["items"][0]
    assert (history["score"], history["percentage"]) == (score, after["percentage"])
    assert client.get("/api/me/analytics", headers=student).json()["trend"][-1]["percentage"] == after["percentage"]
    assert client.get("/api/me/mistakes", headers=student).json()["total"] == mistakes_before + 1

    # A second change is audited against the first.
    res = _remark(client, admin, exam_id, theory["id"], criteria=[2, new[1]], reason="Reviewed again")
    entries = res.json()["adjustments"]
    assert [e["reason"] for e in entries] == ["Reviewed again", "Example does not compile."]
    assert entries[1]["previous_criteria"] == [2, 2] and entries[1]["new_criteria"] == new
    assert entries[0]["previous_criteria"] == new and entries[0]["new_awarded"] == 2 + new[1]
    assert entries[0]["admin_name"] == "Grace Admin" and entries[0]["admin_id"]
    assert res.json()["score"] == before["score"] - 4 + 2 + new[1]


def test_mcq_is_remarked_as_a_whole(client, marked, student, admin):
    exam_id, qs = marked
    mcq = qs[1]
    assert mcq["method"] == "auto" and mcq["criteria"] is None
    target = 0 if mcq["awarded"] else 1
    assert _remark(client, admin, exam_id, mcq["id"], criteria=[target], reason="Key error").status_code == 422
    res = _remark(client, admin, exam_id, mcq["id"], awarded=target, reason="Two options were correct")
    assert res.status_code == 200, res.text
    q = next(x for x in _result(client, student, exam_id)["questions"] if x["id"] == mcq["id"])
    assert q["awarded"] == target and q["adjusted"]


@pytest.mark.parametrize(
    "body, detail",
    [
        ({"criteria": [2.5, 2]}, "between 0 and 2"),
        ({"criteria": [-0.5, 2]}, "between 0 and 2"),
        ({"criteria": [1.25, 2]}, "steps of 0.5"),
        ({"criteria": [1]}, "exactly 2"),
        ({"criteria": [1, 1, 1]}, "exactly 2"),
        ({"awarded": 3}, "each rubric criterion"),
        ({"criteria": [1, 2], "awarded": 3}, "each rubric criterion"),
        ({"criteria": [2, 2]}, "unchanged"),
    ],
)
def test_invalid_rubric_marks_are_rejected(client, marked, student, admin, body, detail):
    exam_id, qs = marked
    score = _result(client, student, exam_id)["score"]
    res = _remark(client, admin, exam_id, qs[3]["id"], reason="Adjusting", **body)
    assert res.status_code == 422 and detail in res.json()["detail"]
    assert _result(client, student, exam_id)["score"] == score and _adjustments() == 0


def test_invalid_requests_are_rejected(client, marked, student, admin):
    exam_id, qs = marked
    theory = qs[3]["id"]
    for body in (
        {"criteria": [1, 2]},
        {"criteria": [1, 2], "reason": " a "},
        {"criteria": [1, 2], "reason": "x" * 501},
    ):
        assert client.patch(f"/api/admin/exams/{exam_id}/marks/{theory}", json=body, headers=admin).status_code == 422
    assert _remark(client, admin, exam_id, theory, criteria=[1, 2], reason="ok!", score=21).status_code == 422
    assert _remark(client, admin, exam_id, qs[1]["id"], awarded=1.5, reason="Too much").status_code == 422
    for blank in (qs[2], qs[5]):  # an unanswered MCQ, an unanswered code-writing question
        res = _remark(client, admin, exam_id, blank["id"], awarded=1, reason="Blank")
        assert (res.status_code, res.json()["detail"]) == (409, "An unanswered question cannot be re-marked")
    assert _remark(client, admin, exam_id, uuid.uuid4(), awarded=1, reason="Unknown").status_code == 404
    assert _remark(client, admin, uuid.uuid4(), theory, criteria=[1, 2], reason="Unknown").status_code == 404
    assert _adjustments() == 0


def test_only_admins_can_remark(client, marked, student, other, admin):
    exam_id, qs = marked
    score = _result(client, student, exam_id)["score"]
    for headers in (student, other):
        res = _remark(client, headers, exam_id, qs[3]["id"], criteria=[0, 0], reason="Give me marks")
        assert res.status_code == 403
    assert client.patch(f"/api/admin/exams/{exam_id}/marks/{qs[3]['id']}", json={}).status_code == 401
    assert _result(client, student, exam_id)["score"] == score and _adjustments() == 0


def test_failed_marking_cannot_be_remarked(client, marked, admin):
    exam_id, qs = marked
    with SessionLocal() as db:
        db.execute(update(ExamSitting).values(marking_status="failed"))
        db.commit()
    assert _remark(client, admin, exam_id, qs[3]["id"], criteria=[1, 1], reason="Retry").status_code == 409


def test_a_stale_remark_does_not_undo_a_newer_one(client, marked, student, admin):
    exam_id, qs = marked
    theory = qs[3]
    seen = {"expected_awarded": theory["awarded"], "expected_criteria": [c["awarded"] for c in theory["criteria"]]}
    first = _remark(client, admin, exam_id, theory["id"], criteria=[1, 2], reason="First admin", **seen)
    assert first.status_code == 200, first.text
    # A second admin who opened the question before that change edits the other criterion.
    stale = _remark(client, admin, exam_id, theory["id"], criteria=[2, 1], reason="Second admin", **seen)
    assert (stale.status_code, stale.json()["detail"]) == (
        409,
        "These marks were changed by someone else. Reload to see the new marks.",
    )
    q = next(x for x in _result(client, student, exam_id)["questions"] if x["id"] == theory["id"])
    assert [c["awarded"] for c in q["criteria"]] == [1, 2] and _adjustments() == 1
    fresh = {"expected_awarded": 3, "expected_criteria": [1, 2]}
    assert (
        _remark(client, admin, exam_id, theory["id"], criteria=[1, 1], reason="Second admin", **fresh).status_code
        == 200
    )


def test_remarking_leaves_other_students_results_alone(client, marked, other, admin):
    exam_id, qs = marked
    other_exam, _ = _taken(client, other, ANSWERS)
    before = _result(client, other, other_exam)
    # A question id from one exam cannot be used to change another exam's marks.
    other_theory = next(q for q in before["questions"] if q["position"] == 3)
    assert _remark(client, admin, exam_id, other_theory["id"], criteria=[1, 1], reason="Wrong exam").status_code == 404
    assert _remark(client, admin, exam_id, qs[3]["id"], criteria=[0, 0], reason="Copied answer").status_code == 200
    assert _result(client, other, other_exam) == before


def test_concurrent_remarks_keep_the_score_and_audit_trail_consistent(client, marked, student, admin):
    exam_id, qs = marked
    theory, analysis = qs[3], qs[4]
    statuses, barrier = [], threading.Barrier(4)
    changes = [
        (theory["id"], [0.5, 2]),
        (theory["id"], [1, 1]),
        (analysis["id"], [c["marks"] for c in analysis["criteria"]][:1] + [0] * (len(analysis["criteria"]) - 1)),
        (analysis["id"], [0] * len(analysis["criteria"])),
    ]

    def remark(question_id, criteria):
        with TestClient(app) as c:
            barrier.wait()
            statuses.append(_remark(c, admin, exam_id, question_id, criteria=criteria, reason="Parallel").status_code)

    threads = [threading.Thread(target=remark, args=change) for change in changes]
    [t.start() for t in threads]
    [t.join(30) for t in threads]
    # A change that equals the marks a parallel change just set is rejected as unchanged; all others apply.
    assert len(statuses) == 4 and set(statuses) <= {200, 422} and statuses.count(200) >= 2
    result = _result(client, student, exam_id)
    assert result["score"] == sum(q["awarded"] for q in result["questions"])
    entries = client.get(f"/api/admin/exams/{exam_id}/result", headers=admin).json()["adjustments"]
    assert len(entries) == statuses.count(200)
    for qid in (theory["id"], analysis["id"]):
        chain = [e for e in reversed(entries) if e["question_id"] == qid]
        start = next(q for q in (theory, analysis) if q["id"] == qid)["awarded"]
        for e in chain:  # each change starts from the marks the previous one left
            assert e["previous_awarded"] == start
            start = e["new_awarded"]
        final = next(q for q in result["questions"] if q["id"] == qid)
        assert final["awarded"] == start
