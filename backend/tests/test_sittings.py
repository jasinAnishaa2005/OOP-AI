# ruff: noqa: F811  (fixtures are imported from test_exams)
"""Taking an exam: server-controlled timer, autosave, review flags, submission and automatic submission."""

import threading
import uuid
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select, update

from app.config import get_settings
from app.core.time import as_utc, utcnow
from app.db import SessionLocal
from app.main import app
from app.models import ExamResponse, ExamSitting
from app.services.sittings import expire_overdue_sittings
from tests.test_exams import KEY_FIELDS, custom, other, sec, seeded, student, topic_ids  # noqa: F401

MIXED = [sec("mcq", 2, 1), sec("theory", 1, 4), sec("code_analysis", 1, 5), sec("code_writing", 1, 10)]


def _exam(client, student, sections=MIXED, duration=60) -> str:
    res = client.post(
        "/api/exams", json=custom({"topic_ids": topic_ids("Builder", "Facade")}, sections, duration), headers=student
    )
    assert res.status_code == 202, res.text
    return res.json()["id"]


def _start(client, student, exam_id: str) -> dict:
    res = client.post(f"/api/exams/{exam_id}/sitting", headers=student)
    assert res.status_code == 200, res.text
    return res.json()


def _save(client, student, exam_id: str, *responses: dict):
    return client.put(f"/api/exams/{exam_id}/sitting/responses", json={"responses": list(responses)}, headers=student)


def _move_deadline(exam_id: str, seconds_from_now: float) -> None:
    with SessionLocal() as db:
        db.execute(
            update(ExamSitting)
            .where(ExamSitting.exam_id == uuid.UUID(exam_id))
            .values(deadline_at=utcnow() + timedelta(seconds=seconds_from_now))
        )
        db.commit()


def _answers(sitting: dict) -> dict:
    return {r["question_id"]: r for r in sitting["responses"]}


def test_questions_hidden_until_the_timer_starts(client, seeded, student):
    exam_id = _exam(client, student)
    exam = client.get(f"/api/exams/{exam_id}", headers=student).json()
    assert exam["status"] == "ready" and exam["questions"] == [] and exam["sitting_status"] is None
    assert "5 questions" in exam["instructions"][0] and "60 minutes" in exam["instructions"][1]
    assert client.get(f"/api/exams/{exam_id}/sitting", headers=student).status_code == 404

    sitting = _start(client, student, exam_id)
    assert sitting["status"] == "in_progress" and sitting["question_count"] == 5 and len(sitting["questions"]) == 5
    started, deadline = (as_utc_iso(sitting[k]) for k in ("started_at", "deadline_at"))
    assert deadline - started == timedelta(minutes=60)
    assert 59 * 60 <= sitting["remaining_seconds"] <= 60 * 60
    exam = client.get(f"/api/exams/{exam_id}", headers=student).json()
    assert len(exam["questions"]) == 5 and exam["sitting_status"] == "in_progress"
    history = client.get("/api/exams", headers=student).json()["items"]
    assert history[0]["sitting_status"] == "in_progress"


def as_utc_iso(value: str):
    from datetime import datetime

    return as_utc(datetime.fromisoformat(value.replace("Z", "+00:00")))


def test_starting_again_resumes_the_same_sitting(client, seeded, student):
    exam_id = _exam(client, student)
    first = _start(client, student, exam_id)
    _save(client, student, exam_id, {"question_id": first["questions"][0]["id"], "answer": {"choice": 2}, "seq": 1})
    again = _start(client, student, exam_id)
    assert again["id"] == first["id"] and again["deadline_at"] == first["deadline_at"]
    assert _answers(again)[first["questions"][0]["id"]]["answer"] == {"choice": 2}
    resumed = client.get(f"/api/exams/{exam_id}/sitting", headers=student).json()
    assert resumed["id"] == first["id"] and resumed["answered_count"] == 1


def test_only_the_owner_can_take_a_ready_exam(client, seeded, student, other, monkeypatch):
    exam_id = _exam(client, student)
    assert client.post(f"/api/exams/{exam_id}/sitting", headers=other).status_code == 404
    assert client.get(f"/api/exams/{exam_id}/sitting", headers=other).status_code == 404
    _start(client, student, exam_id)
    assert client.get(f"/api/exams/{exam_id}/sitting", headers=other).status_code == 404
    assert _save(client, other, exam_id, {"question_id": str(uuid.uuid4()), "seq": 1}).status_code == 404
    assert client.post(f"/api/exams/{exam_id}/sitting/submit", headers=other).status_code == 404
    assert client.post(f"/api/exams/{uuid.uuid4()}/sitting", headers=student).status_code == 404

    monkeypatch.setattr(get_settings(), "generation_execution", "worker")  # stays pending
    pending = _exam(client, student)
    res = client.post(f"/api/exams/{pending}/sitting", headers=student)
    assert res.status_code == 409 and "not ready" in res.text


def test_sitting_payload_never_contains_answer_keys(client, seeded, student):
    exam_id = _exam(client, student)
    _start(client, student, exam_id)
    for raw in (
        client.get(f"/api/exams/{exam_id}/sitting", headers=student).text,
        client.post(f"/api/exams/{exam_id}/sitting/submit", headers=student).text,
    ):
        for field in KEY_FIELDS + ("rubric", "test_cases", "key_points", "expected_answer"):
            assert f'"{field}"' not in raw


def test_autosave_answers_and_review_flags(client, seeded, student):
    exam_id = _exam(client, student)
    qs = _start(client, student, exam_id)["questions"]
    mcq, theory, analysis, code = qs[0]["id"], qs[2]["id"], qs[3]["id"], qs[4]["id"]
    res = _save(
        client,
        student,
        exam_id,
        {"question_id": mcq, "answer": {"choice": 1}, "seq": 1},
        {"question_id": theory, "answer": {"text": "Encapsulation hides state."}, "seq": 1, "flagged": True},
        {"question_id": analysis, "answer": {"text": "It prints 3."}, "seq": 1},
        {"question_id": code, "answer": {"code": "class A {}"}, "seq": 1},
    )
    assert res.status_code == 200, res.text
    assert res.json()["status"] == "in_progress" and len(res.json()["responses"]) == 4

    _save(client, student, exam_id, {"question_id": mcq, "flagged": True, "seq": 2})  # flag only: answer kept
    _save(client, student, exam_id, {"question_id": theory, "answer": None, "seq": 2})  # clear the answer
    sitting = client.get(f"/api/exams/{exam_id}/sitting", headers=student).json()
    saved = _answers(sitting)
    assert saved[mcq]["answer"] == {"choice": 1} and saved[mcq]["flagged"] is True
    assert saved[theory]["answer"] is None and saved[theory]["flagged"] is True
    assert sitting["answered_count"] == 3 and sitting["flagged_count"] == 2


def test_delayed_older_saves_are_ignored(client, seeded, student):
    exam_id = _exam(client, student)
    mcq = _start(client, student, exam_id)["questions"][0]["id"]
    _save(client, student, exam_id, {"question_id": mcq, "answer": {"choice": 3}, "seq": 5})
    res = _save(client, student, exam_id, {"question_id": mcq, "answer": {"choice": 0}, "seq": 4})
    assert res.status_code == 200 and res.json()["responses"][0]["answer"] == {"choice": 3}
    # Repeating the same save (network retry) is harmless; within one request the later one wins.
    _save(client, student, exam_id, {"question_id": mcq, "answer": {"choice": 3}, "seq": 5})
    _save(
        client,
        student,
        exam_id,
        {"question_id": mcq, "answer": {"choice": 1}, "seq": 6},
        {"question_id": mcq, "answer": {"choice": 2}, "seq": 7},
    )
    assert _answers(client.get(f"/api/exams/{exam_id}/sitting", headers=student).json())[mcq]["answer"] == {"choice": 2}
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(ExamResponse)) == 1


def test_answer_and_flag_are_versioned_separately(client, seeded, student):
    exam_id = _exam(client, student)
    mcq = _start(client, student, exam_id)["questions"][0]["id"]
    _save(client, student, exam_id, {"question_id": mcq, "answer": {"choice": 1}, "seq": 1})
    _save(client, student, exam_id, {"question_id": mcq, "flagged": True, "seq": 4})
    # An answer edit made before the flag change but delivered after it still counts; the flag is untouched.
    saved = _save(client, student, exam_id, {"question_id": mcq, "answer": {"choice": 2}, "seq": 3}).json()
    assert saved["responses"][0] | {"saved_at": None} == {
        "question_id": mcq,
        "answer": {"choice": 2},
        "flagged": True,
        "seq": 4,
        "saved_at": None,
    }
    # A flag change made before the newest answer but delivered after it still counts; the answer is untouched.
    _save(client, student, exam_id, {"question_id": mcq, "answer": {"choice": 3}, "seq": 6})
    _save(client, student, exam_id, {"question_id": mcq, "flagged": False, "seq": 5})
    stored = _answers(client.get(f"/api/exams/{exam_id}/sitting", headers=student).json())[mcq]
    assert (stored["answer"], stored["flagged"], stored["seq"]) == ({"choice": 3}, False, 6)


def test_delayed_saves_never_overwrite_newer_data(client, seeded, student):
    exam_id = _exam(client, student)
    mcq = _start(client, student, exam_id)["questions"][0]["id"]
    _save(client, student, exam_id, {"question_id": mcq, "answer": {"choice": 3}, "flagged": True, "seq": 10})
    # Older saves of either field, alone or together, change nothing.
    for stale in ({"answer": {"choice": 0}}, {"flagged": False}, {"answer": None, "flagged": False}):
        _save(client, student, exam_id, {"question_id": mcq, "seq": 9, **stale})
        _save(client, student, exam_id, {"question_id": mcq, "seq": 10, **stale})
    stored = _answers(client.get(f"/api/exams/{exam_id}/sitting", headers=student).json())[mcq]
    assert (stored["answer"], stored["flagged"], stored["seq"]) == ({"choice": 3}, True, 10)


def test_rapid_flag_toggles_delivered_out_of_order(client, seeded, student):
    exam_id = _exam(client, student)
    mcq = _start(client, student, exam_id)["questions"][0]["id"]
    _save(client, student, exam_id, {"question_id": mcq, "answer": {"choice": 1}, "seq": 1})
    toggles = {11: True, 12: False, 13: True, 14: False, 15: True, 16: False}
    for seq in (11, 16, 13, 12, 15, 14):
        _save(client, student, exam_id, {"question_id": mcq, "flagged": toggles[seq], "seq": seq})
    # Several toggles batched in one request: the newest wins whatever the order.
    _save(
        client,
        student,
        exam_id,
        {"question_id": mcq, "flagged": True, "seq": 18},
        {"question_id": mcq, "flagged": False, "seq": 17},
    )
    stored = _answers(client.get(f"/api/exams/{exam_id}/sitting", headers=student).json())[mcq]
    assert (stored["answer"], stored["flagged"], stored["seq"]) == ({"choice": 1}, True, 18)


@pytest.mark.parametrize(
    "index, answer",
    [
        (0, {"choice": 4}),
        (0, {"choice": "B"}),
        (0, {"text": "B"}),
        (2, {"text": "x" * 10_001}),
        (2, {"text": "ok", "extra": 1}),
        (4, {"text": "class A {}"}),
        (4, {"code": "x" * 20_001}),
    ],
)
def test_invalid_answers_rejected_and_nothing_saved(client, seeded, student, index, answer):
    exam_id = _exam(client, student)
    qs = _start(client, student, exam_id)["questions"]
    res = _save(
        client,
        student,
        exam_id,
        {"question_id": qs[1]["id"], "answer": {"choice": 0}, "seq": 1},
        {"question_id": qs[index]["id"], "answer": answer, "seq": 1},
    )
    assert res.status_code == 422, res.text
    assert client.get(f"/api/exams/{exam_id}/sitting", headers=student).json()["responses"] == []


def test_questions_of_another_exam_rejected(client, seeded, student):
    exam_id, second = _exam(client, student), _exam(client, student)
    _start(client, student, exam_id)
    foreign = _start(client, student, second)["questions"][0]["id"]
    res = _save(client, student, exam_id, {"question_id": foreign, "answer": {"choice": 0}, "seq": 1})
    assert res.status_code == 422 and "does not belong" in res.text
    assert _save(client, student, exam_id).status_code == 422  # empty batch


def test_save_before_start_is_rejected(client, seeded, student):
    exam_id = _exam(client, student)
    res = _save(client, student, exam_id, {"question_id": str(uuid.uuid4()), "seq": 1})
    assert res.status_code == 404 and "not been started" in res.text


def test_submit_once_with_final_answers(client, seeded, student):
    exam_id = _exam(client, student)
    qs = _start(client, student, exam_id)["questions"]
    _save(client, student, exam_id, {"question_id": qs[0]["id"], "answer": {"choice": 1}, "seq": 1})
    res = client.post(
        f"/api/exams/{exam_id}/sitting/submit",
        json={"responses": [{"question_id": qs[1]["id"], "answer": {"choice": 2}, "seq": 1}]},
        headers=student,
    )
    assert res.status_code == 200, res.text
    done = res.json()
    assert done["status"] == "submitted" and done["submit_reason"] == "student" and done["remaining_seconds"] == 0
    assert done["answered_count"] == 2

    again = client.post(
        f"/api/exams/{exam_id}/sitting/submit",
        json={"responses": [{"question_id": qs[2]["id"], "answer": {"text": "late"}, "seq": 1}]},
        headers=student,
    )
    assert again.status_code == 200 and again.json()["submitted_at"] == done["submitted_at"]
    assert again.json()["answered_count"] == 2  # answers sent with a repeated submission are ignored
    res = _save(client, student, exam_id, {"question_id": qs[0]["id"], "answer": {"choice": 3}, "seq": 2})
    assert res.status_code == 409 and "already been submitted" in res.text
    assert client.get(f"/api/exams/{exam_id}", headers=student).json()["sitting_status"] == "submitted"
    assert _start(client, student, exam_id)["status"] == "submitted"  # no second sitting


def test_submit_without_body_or_before_start(client, seeded, student):
    exam_id = _exam(client, student)
    assert client.post(f"/api/exams/{exam_id}/sitting/submit", headers=student).status_code == 404
    _start(client, student, exam_id)
    res = client.post(f"/api/exams/{exam_id}/sitting/submit", headers=student)
    assert res.status_code == 200 and res.json()["answered_count"] == 0


def test_saves_in_flight_at_the_deadline_still_count(client, seeded, student):
    exam_id = _exam(client, student)
    mcq = _start(client, student, exam_id)["questions"][0]["id"]
    _move_deadline(exam_id, -(get_settings().exam_submit_grace_seconds - 3))  # just past the deadline
    res = _save(client, student, exam_id, {"question_id": mcq, "answer": {"choice": 1}, "seq": 1})
    assert res.status_code == 200 and res.json()["remaining_seconds"] == 0


def test_submit_at_zero_within_grace_keeps_answers_and_records_timeout(client, seeded, student):
    exam_id = _exam(client, student)
    mcq = _start(client, student, exam_id)["questions"][0]["id"]
    _move_deadline(exam_id, -(get_settings().exam_submit_grace_seconds - 3))
    res = client.post(
        f"/api/exams/{exam_id}/sitting/submit",
        json={"responses": [{"question_id": mcq, "answer": {"choice": 1}, "seq": 1}]},
        headers=student,
    )
    done = res.json()
    assert res.status_code == 200 and done["submit_reason"] == "time_expired" and done["answered_count"] == 1
    assert done["submitted_at"] == done["deadline_at"]


def test_overdue_sitting_is_submitted_automatically_on_next_request(client, seeded, student):
    exam_id = _exam(client, student)
    qs = _start(client, student, exam_id)["questions"]
    _save(client, student, exam_id, {"question_id": qs[0]["id"], "answer": {"choice": 1}, "seq": 1})
    _move_deadline(exam_id, -(get_settings().exam_submit_grace_seconds + 5))
    res = _save(client, student, exam_id, {"question_id": qs[1]["id"], "answer": {"choice": 2}, "seq": 1})
    assert res.status_code == 409 and "Time is up" in res.text
    sitting = client.get(f"/api/exams/{exam_id}/sitting", headers=student).json()
    assert sitting["status"] == "submitted" and sitting["submit_reason"] == "time_expired"
    assert sitting["submitted_at"] == sitting["deadline_at"] and sitting["answered_count"] == 1


@pytest.mark.parametrize("trigger", ["get", "submit", "start"])
def test_reconnecting_after_the_deadline_finds_the_exam_submitted(client, seeded, student, trigger):
    exam_id = _exam(client, student)
    qs = _start(client, student, exam_id)["questions"]
    _move_deadline(exam_id, -3600)
    if trigger == "get":
        sitting = client.get(f"/api/exams/{exam_id}/sitting", headers=student).json()
    elif trigger == "start":
        sitting = _start(client, student, exam_id)
    else:
        sitting = client.post(
            f"/api/exams/{exam_id}/sitting/submit",
            json={"responses": [{"question_id": qs[0]["id"], "answer": {"choice": 1}, "seq": 1}]},
            headers=student,
        ).json()
    assert sitting["status"] == "submitted" and sitting["submit_reason"] == "time_expired"
    assert sitting["answered_count"] == 0  # answers sent after the time ran out are not accepted


def test_background_sweep_submits_abandoned_sittings(client, seeded, student):
    overdue, running = _exam(client, student), _exam(client, student)
    _start(client, student, overdue)
    _start(client, student, running)
    _move_deadline(overdue, -(get_settings().exam_submit_grace_seconds + 1))
    assert expire_overdue_sittings() == 1
    assert expire_overdue_sittings() == 0
    with SessionLocal() as db:
        rows = {str(s.exam_id): s for s in db.scalars(select(ExamSitting))}
        assert rows[overdue].status == "submitted" and rows[overdue].submit_reason == "time_expired"
        assert as_utc(rows[overdue].submitted_at) == as_utc(rows[overdue].deadline_at)
        assert rows[running].status == "in_progress"


def test_worker_submits_abandoned_sittings_with_generation_recovery_off(client, seeded, student, monkeypatch):
    from app.services.generation_worker import GenerationWorker

    monkeypatch.setattr(get_settings(), "generation_recovery_enabled", False)
    exam_id = _exam(client, student)
    _start(client, student, exam_id)
    _move_deadline(exam_id, -(get_settings().exam_submit_grace_seconds + 1))
    GenerationWorker().poll()
    with SessionLocal() as db:
        assert db.scalar(select(ExamSitting.status).where(ExamSitting.exam_id == uuid.UUID(exam_id))) == "submitted"


def test_deleting_the_exam_removes_its_sitting(client, seeded, student):
    exam_id = _exam(client, student)
    mcq = _start(client, student, exam_id)["questions"][0]["id"]
    _save(client, student, exam_id, {"question_id": mcq, "answer": {"choice": 1}, "seq": 1})
    assert client.delete(f"/api/exams/{exam_id}", headers=student).status_code == 204
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(ExamSitting)) == 0
        assert db.scalar(select(func.count()).select_from(ExamResponse)) == 0


def test_concurrent_starts_create_one_sitting(client, seeded, student):
    exam_id = _exam(client, student)
    results, barrier = [], threading.Barrier(4)

    def start():
        with TestClient(app) as c:
            barrier.wait()
            results.append(c.post(f"/api/exams/{exam_id}/sitting", headers=student).json()["id"])

    threads = [threading.Thread(target=start) for _ in range(4)]
    [t.start() for t in threads]
    [t.join(20) for t in threads]
    assert len(results) == 4 and len(set(results)) == 1
    with SessionLocal() as db:
        assert db.scalar(select(func.count()).select_from(ExamSitting)) == 1


def test_concurrent_submissions_and_saves_submit_once(client, seeded, student):
    exam_id = _exam(client, student, [sec("mcq", 10, 1)], duration=30)
    qs = _start(client, student, exam_id)["questions"]
    statuses, submitted_at, barrier = [], [], threading.Barrier(6)

    def submit():
        with TestClient(app) as c:
            barrier.wait()
            res = c.post(f"/api/exams/{exam_id}/sitting/submit", headers=student)
            statuses.append(res.status_code)
            submitted_at.append(res.json()["submitted_at"])

    def save(i: int):
        with TestClient(app) as c:
            barrier.wait()
            res = c.put(
                f"/api/exams/{exam_id}/sitting/responses",
                headers=student,
                json={"responses": [{"question_id": qs[i]["id"], "answer": {"choice": 1}, "seq": 1}]},
            )
            statuses.append(res.status_code)

    threads = [threading.Thread(target=submit) for _ in range(3)] + [
        threading.Thread(target=save, args=(i,)) for i in range(3)
    ]
    [t.start() for t in threads]
    [t.join(30) for t in threads]
    assert len(statuses) == 6 and set(statuses) <= {200, 409}
    assert len(set(submitted_at)) == 1  # one submission; the others returned it
    sitting = client.get(f"/api/exams/{exam_id}/sitting", headers=student).json()
    accepted = sum(s == 200 for s in statuses) - 3
    assert sitting["answered_count"] == accepted  # every accepted save landed before the submission
    with SessionLocal() as db:
        late = db.scalar(
            select(func.count())
            .select_from(ExamResponse)
            .join(ExamSitting)
            .where(ExamResponse.saved_at > ExamSitting.submitted_at)
        )
        assert late == 0


def test_autosave_is_rate_limited(client, seeded, student, monkeypatch):
    monkeypatch.setattr(get_settings(), "exam_save_rate_limit", "3/minute")
    exam_id = _exam(client, student)
    mcq = _start(client, student, exam_id)["questions"][0]["id"]
    codes = [
        _save(client, student, exam_id, {"question_id": mcq, "answer": {"choice": 1}, "seq": i}).status_code
        for i in range(1, 4)
    ]
    assert codes == [200, 200, 429]
