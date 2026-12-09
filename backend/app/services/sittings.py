"""Taking an exam: start, autosave, review flags, submission and automatic submission when time runs out.

The server owns the clock. A sitting's deadline is fixed when it starts, and every save and submission re-checks it
under a row lock, so the app's own timer, a reconnect or a duplicate request can never extend the time or submit
twice."""

import uuid
from datetime import datetime, timedelta

from pydantic import ValidationError
from sqlalchemy import select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.config import get_settings
from app.core.time import as_utc, utcnow
from app.db import SessionLocal
from app.models import Exam, ExamResponse, ExamSitting, User
from app.schemas import sittings as ss
from app.services import exams as exam_service
from app.services.exams import EXAM_TOPIC_PATHS, QUESTION_TOPIC, ExamError, load_path


def _grace() -> timedelta:
    return timedelta(seconds=get_settings().exam_submit_grace_seconds)


def _overdue(sitting: ExamSitting, now: datetime) -> bool:
    return now > as_utc(sitting.deadline_at) + _grace()


def _load(db: Session, user: User, exam_id: uuid.UUID) -> ExamSitting:
    sitting = db.scalars(
        select(ExamSitting)
        .where(ExamSitting.exam_id == exam_id, ExamSitting.user_id == user.id)
        .options(
            selectinload(ExamSitting.responses),
            load_path(ExamSitting.exam, *EXAM_TOPIC_PATHS),
            load_path(ExamSitting.exam, Exam.questions, *QUESTION_TOPIC),
        )
        .execution_options(populate_existing=True)
    ).first()
    if sitting is None:
        exam_service.get_exam(db, user, exam_id)  # 404 for someone else's or a missing exam
        raise ExamError("This exam has not been started", 404)
    return sitting


def _lock(db: Session, sitting: ExamSitting) -> None:
    """Serialise saves and submissions of one sitting, then reload its state. SQLite ignores FOR UPDATE, so take its
    write lock with a no-op update."""
    if db.get_bind().dialect.name == "sqlite":
        db.execute(text("UPDATE exam_sittings SET id = id WHERE id = :id"), {"id": sitting.id.hex})
    else:
        db.execute(select(ExamSitting.id).where(ExamSitting.id == sitting.id).with_for_update())
    db.refresh(sitting)


def _finalize(sitting: ExamSitting, reason: str, now: datetime) -> None:
    sitting.status = "submitted"
    sitting.submit_reason = reason
    # An automatic submission happens at the deadline, however late the server noticed it.
    sitting.submitted_at = as_utc(sitting.deadline_at) if reason == "time_expired" else now


def _expire_if_overdue(db: Session, sitting: ExamSitting) -> bool:
    if sitting.status == "in_progress" and _overdue(sitting, utcnow()):
        _lock(db, sitting)
        if sitting.status == "in_progress":
            _finalize(sitting, "time_expired", utcnow())
        db.commit()
        return True
    return False


def start_sitting(db: Session, user: User, exam_id: uuid.UUID) -> ExamSitting:
    """Start the timer. Starting again (double tap, reconnect, second device) returns the same sitting."""
    exam = exam_service.get_exam(db, user, exam_id)
    if exam.sitting is None:
        if exam.status != "ready":
            raise ExamError("This exam is not ready yet", 409)
        now = utcnow()
        db.add(
            ExamSitting(
                exam_id=exam.id,
                user_id=user.id,
                status="in_progress",
                started_at=now,
                deadline_at=now + timedelta(minutes=exam.duration_minutes),
            )
        )
        try:
            db.commit()
        except IntegrityError:
            db.rollback()  # started concurrently; use that sitting
    return get_sitting(db, user, exam_id)


def check_runnable(db: Session, user: User, exam_id: uuid.UUID, question_id: uuid.UUID) -> None:
    """Code may only be run for a code-writing question of the student's own exam while it is in progress."""
    sitting = get_sitting(db, user, exam_id)
    if sitting.status != "in_progress":
        raise ExamError("This exam has already been submitted", 409)
    question = next((q for q in sitting.exam.questions if q.id == question_id), None)
    if question is None:
        raise ExamError("A question does not belong to this exam", 422)
    if question.question_type != "code_writing":
        raise ExamError("Only code-writing answers can be run", 422)


def get_sitting(db: Session, user: User, exam_id: uuid.UUID) -> ExamSitting:
    sitting = _load(db, user, exam_id)
    if _expire_if_overdue(db, sitting):
        sitting = _load(db, user, exam_id)
    return sitting


def _validated(sitting: ExamSitting, items: list[ss.ResponseSave]) -> list[ss.ResponseSave]:
    types = {q.id: q.question_type for q in sitting.exam.questions}
    for item in items:
        if item.question_id not in types:
            raise ExamError("A question does not belong to this exam", 422)
        if "answer" in item.model_fields_set and item.answer is not None:
            model = ss.ANSWER_MODELS[types[item.question_id]]
            try:
                item.answer = model.model_validate(item.answer).model_dump()
            except ValidationError as exc:
                detail = "; ".join(e["msg"] for e in exc.errors())
                raise ExamError(f"Invalid answer for a {types[item.question_id]} question: {detail}", 422) from None
    return items


def _apply(db: Session, sitting: ExamSitting, items: list[ss.ResponseSave], now: datetime) -> set[uuid.UUID]:
    stored = {r.question_id: r for r in sitting.responses}
    touched = set()
    for item in items:
        response = stored.get(item.question_id)
        if response is None:
            response = ExamResponse(
                question_id=item.question_id,
                answer=None,
                flagged=False,
                seq=0,
                answer_seq=0,
                flagged_seq=0,
                saved_at=now,
            )
            sitting.responses.append(response)
            stored[item.question_id] = response
        touched.add(item.question_id)
        changed = False
        if "answer" in item.model_fields_set and item.seq > response.answer_seq:
            response.answer, response.answer_seq, changed = item.answer, item.seq, True
        if item.flagged is not None and item.seq > response.flagged_seq:
            response.flagged, response.flagged_seq, changed = item.flagged, item.seq, True
        if changed:
            response.seq = max(response.seq, item.seq)
            response.saved_at = now
    db.flush()
    return touched


def save_responses(db: Session, user: User, exam_id: uuid.UUID, items: list[ss.ResponseSave]) -> ss.SaveResult:
    sitting = _load(db, user, exam_id)
    items = _validated(sitting, items)
    _lock(db, sitting)
    if sitting.status != "in_progress":
        db.rollback()
        raise ExamError("This exam has already been submitted", 409)
    now = utcnow()
    if _overdue(sitting, now):
        _finalize(sitting, "time_expired", now)
        db.commit()
        raise ExamError("Time is up: the exam was submitted automatically with your saved answers", 409)
    touched = _apply(db, sitting, items, now)
    db.commit()
    return ss.SaveResult(
        **_clock(sitting, now).model_dump(),
        responses=[_response(r) for r in sitting.responses if r.question_id in touched],
    )


def submit(db: Session, user: User, exam_id: uuid.UUID, items: list[ss.ResponseSave]) -> ExamSitting:
    """Submit once. Repeating the request returns the submitted sitting unchanged."""
    sitting = _load(db, user, exam_id)
    items = _validated(sitting, items)
    _lock(db, sitting)
    if sitting.status == "in_progress":
        now = utcnow()
        if _overdue(sitting, now):
            _finalize(sitting, "time_expired", now)  # too late for the final answers
        else:
            _apply(db, sitting, items, now)
            # The app submits by itself at zero; inside the grace period that still counts as a timeout.
            _finalize(sitting, "time_expired" if now >= as_utc(sitting.deadline_at) else "student", now)
    db.commit()
    return _load(db, user, exam_id)


def expire_overdue_sittings() -> int:
    """Submit every sitting whose time ran out while nobody was connected (run by the background sweep)."""
    with SessionLocal() as db:
        expired = db.execute(
            update(ExamSitting)
            .where(ExamSitting.status == "in_progress", ExamSitting.deadline_at < utcnow() - _grace())
            .values(status="submitted", submit_reason="time_expired", submitted_at=ExamSitting.deadline_at)
            .execution_options(synchronize_session=False)
        ).rowcount
        db.commit()
    return expired


# ---------- Serialisation (students never see answer keys here) ----------


def _response(r: ExamResponse) -> ss.ResponseOut:
    return ss.ResponseOut(question_id=r.question_id, answer=r.answer, flagged=r.flagged, seq=r.seq, saved_at=r.saved_at)


def _clock(sitting: ExamSitting, now: datetime) -> ss.SittingClock:
    deadline = as_utc(sitting.deadline_at)
    remaining = 0 if sitting.status != "in_progress" else max(0, int((deadline - now).total_seconds()))
    return ss.SittingClock(status=sitting.status, server_time=now, deadline_at=deadline, remaining_seconds=remaining)


def sitting_out(sitting: ExamSitting) -> ss.SittingOut:
    exam = sitting.exam
    responses = [_response(r) for r in sitting.responses]
    return ss.SittingOut(
        **_clock(sitting, utcnow()).model_dump(),
        id=sitting.id,
        exam_id=exam.id,
        started_at=as_utc(sitting.started_at),
        submitted_at=as_utc(sitting.submitted_at) if sitting.submitted_at else None,
        submit_reason=sitting.submit_reason,
        duration_minutes=exam.duration_minutes,
        total_marks=exam.total_marks,
        question_count=len(exam.questions),
        answered_count=sum(r.answer is not None for r in responses),
        flagged_count=sum(r.flagged for r in responses),
        topics=exam_service.topic_paths(exam),
        questions=exam_service.student_questions(exam),
        responses=responses,
    )
