"""Results of a submitted exam. Answer keys are only revealed once the sitting has been submitted and marked."""

import uuid
from collections import defaultdict

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.models import Exam, ExamQuestion, ExamSitting, User
from app.schemas import results as rs
from app.schemas.exams import QUESTION_TYPE_LABELS
from app.services import exams as exam_service
from app.services.exams import EXAM_TOPIC_PATHS, QUESTION_TOPIC, ExamError, _question, load_path, topic_paths
from app.services.sittings import _expire_if_overdue

DIFFICULTY_LABELS = {"easy": "Easy", "medium": "Medium", "hard": "Hard"}


def load_submitted(db: Session, user: User, exam_id: uuid.UUID) -> ExamSitting:
    sitting = _load(db, user, exam_id)
    if sitting is not None and _expire_if_overdue(db, sitting):
        sitting = _load(db, user, exam_id)
    if sitting is None:
        exam_service.get_exam(db, user, exam_id)  # 404 for someone else's or a missing exam
        raise ExamError("This exam has not been started", 404)
    if sitting.status != "submitted":
        raise ExamError("This exam has not been submitted yet", 409)
    return sitting


def _load(db: Session, user: User, exam_id: uuid.UUID) -> ExamSitting | None:
    return load_sitting(db, ExamSitting.exam_id == exam_id, ExamSitting.user_id == user.id)


def load_sitting(db: Session, *where) -> ExamSitting | None:
    """The sitting matching `where`, with everything `result_out` needs."""
    return db.scalars(
        select(ExamSitting)
        .where(*where)
        .options(
            selectinload(ExamSitting.responses),
            selectinload(ExamSitting.marks),
            selectinload(ExamSitting.adjustments),
            load_path(ExamSitting.exam, *EXAM_TOPIC_PATHS),
            load_path(ExamSitting.exam, Exam.questions, *QUESTION_TOPIC),
            selectinload(ExamSitting.exam).selectinload(Exam.questions).selectinload(ExamQuestion.key),
        )
        .execution_options(populate_existing=True)
    ).first()


def _pct(awarded: float, total: int) -> float:
    return round(100 * awarded / total, 1) if total else 0.0


def _breakdown(rows: list[tuple[str, str, float, int]]) -> list[rs.Breakdown]:
    groups: dict[str, list] = defaultdict(lambda: ["", 0, 0.0, 0])
    for key, label, awarded, max_marks in rows:
        g = groups[key]
        g[0], g[1], g[2], g[3] = label, g[1] + 1, g[2] + awarded, g[3] + max_marks
    return [
        rs.Breakdown(key=k, label=g[0], questions=g[1], awarded=g[2], max_marks=g[3], percentage=_pct(g[2], g[3]))
        for k, g in sorted(groups.items(), key=lambda kv: (_pct(kv[1][2], kv[1][3]), kv[1][0]))
    ]


def result_out(sitting: ExamSitting) -> rs.ResultOut:
    exam = sitting.exam
    base = dict(
        exam_id=exam.id,
        title=exam.title,
        topics=topic_paths(exam),
        submitted_at=sitting.submitted_at,
        submit_reason=sitting.submit_reason,
        marking_status=sitting.marking_status,
        marking_error=sitting.marking_error,
        total_marks=exam.total_marks,
    )
    if sitting.marking_status != "marked":
        return rs.ResultOut(**base)
    marks = {m.question_id: m for m in sitting.marks}
    responses = {r.question_id: r for r in sitting.responses}
    adjusted = {a.question_id for a in sitting.adjustments}
    questions, rows = [], []
    for q in exam.questions:
        m, r = marks[q.id], responses.get(q.id)
        questions.append(
            rs.QuestionResult(
                **_question(q),
                student_answer=r.answer if r else None,
                flagged=bool(r and r.flagged),
                awarded=m.awarded,
                max_marks=m.max_marks,
                method=m.method,
                feedback=m.feedback,
                criteria=m.criteria,
                correct_answer=q.key.answer,
                explanation=q.key.explanation,
                execution=m.execution,
                adjusted=q.id in adjusted,
            )
        )
        rows.append((q, m))
    score = sitting.score or 0.0
    return rs.ResultOut(
        **base,
        marked_at=sitting.marked_at,
        score=score,
        percentage=_pct(score, exam.total_marks),
        questions=questions,
        by_topic=_breakdown([(str(q.topic_id), q.topic.name, m.awarded, m.max_marks) for q, m in rows]),
        by_question_type=_breakdown(
            [(q.question_type, QUESTION_TYPE_LABELS[q.question_type], m.awarded, m.max_marks) for q, m in rows]
        ),
        by_difficulty=_breakdown(
            [(q.difficulty, DIFFICULTY_LABELS[q.difficulty], m.awarded, m.max_marks) for q, m in rows]
        ),
    )
