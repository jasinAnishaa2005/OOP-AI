"""A student's results history, mistake review and performance analytics, across all their marked exams."""

import uuid
from collections import defaultdict

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models import (
    Exam,
    ExamQuestion,
    ExamResponse,
    ExamSitting,
    QuestionMark,
    Topic,
    TopicCategory,
    TopicGroup,
    User,
)
from app.schemas import progress as ps
from app.schemas.exams import QUESTION_TYPE_LABELS
from app.services.exams import EXAM_TOPIC_PATHS, QUESTION_TOPIC, TOPICS_PREVIEW, _question, load_path, topic_paths
from app.services.results import DIFFICULTY_LABELS, _pct

TREND_POINTS = 20
WEAKEST_TOPICS = 5


def list_results(db: Session, user: User, limit: int, offset: int) -> ps.ResultList:
    where = (ExamSitting.user_id == user.id, ExamSitting.status == "submitted")
    total = db.scalar(select(func.count()).select_from(ExamSitting).where(*where))
    rows = db.execute(
        select(ExamSitting, Exam)
        .join(Exam, Exam.id == ExamSitting.exam_id)
        .where(*where)
        .options(load_path(ExamSitting.exam, *EXAM_TOPIC_PATHS))
        .order_by(ExamSitting.submitted_at.desc(), ExamSitting.id)
        .limit(limit)
        .offset(offset)
    ).all()
    items = [
        ps.ResultSummary(
            exam_id=exam.id,
            title=exam.title,
            topic_count=len(exam.topic_links),
            topics_preview=topic_paths(exam, TOPICS_PREVIEW),
            exam_type=exam.exam_type,
            difficulty=exam.difficulty,
            submitted_at=sitting.submitted_at,
            submit_reason=sitting.submit_reason,
            marking_status=sitting.marking_status,
            marked_at=sitting.marked_at,
            score=sitting.score if sitting.marking_status == "marked" else None,
            total_marks=exam.total_marks,
            percentage=_pct(sitting.score or 0.0, exam.total_marks) if sitting.marking_status == "marked" else None,
        )
        for sitting, exam in rows
    ]
    return ps.ResultList(total=total, items=items)


def _marked(user: User):
    return (ExamSitting.user_id == user.id, ExamSitting.marking_status == "marked")


def list_mistakes(
    db: Session,
    user: User,
    limit: int,
    offset: int,
    topic_id: uuid.UUID | None = None,
    category_id: uuid.UUID | None = None,
    question_type: str | None = None,
    difficulty: str | None = None,
) -> ps.MistakeList:
    where = [*_marked(user), QuestionMark.awarded < QuestionMark.max_marks]
    if topic_id is not None:
        where.append(ExamQuestion.topic_id == topic_id)
    if category_id is not None:
        where.append(TopicGroup.category_id == category_id)
    if question_type is not None:
        where.append(ExamQuestion.question_type == question_type)
    if difficulty is not None:
        where.append(ExamQuestion.difficulty == difficulty)
    base = (
        select(QuestionMark.id)
        .join(ExamSitting, ExamSitting.id == QuestionMark.sitting_id)
        .join(ExamQuestion, ExamQuestion.id == QuestionMark.question_id)
        .join(Topic, Topic.id == ExamQuestion.topic_id)
        .join(TopicGroup, TopicGroup.id == Topic.group_id)
        .where(*where)
    )
    total = db.scalar(select(func.count()).select_from(base.subquery()))
    ids = db.scalars(
        base.order_by(ExamSitting.submitted_at.desc(), ExamQuestion.position, QuestionMark.id)
        .limit(limit)
        .offset(offset)
    ).all()
    marks = {
        m.id: m
        for m in db.scalars(
            select(QuestionMark)
            .where(QuestionMark.id.in_(ids))
            .options(selectinload(QuestionMark.sitting).selectinload(ExamSitting.exam))
        )
    }
    question_ids = [marks[i].question_id for i in ids]
    questions = {
        q.id: q
        for q in db.scalars(
            select(ExamQuestion)
            .where(ExamQuestion.id.in_(question_ids))
            .options(load_path(*QUESTION_TOPIC), selectinload(ExamQuestion.key))
        )
    }
    answers = {
        (r.sitting_id, r.question_id): r.answer
        for r in db.scalars(select(ExamResponse).where(ExamResponse.question_id.in_(question_ids)))
    }
    items = []
    for i in ids:
        m = marks[i]
        q = questions[m.question_id]
        items.append(
            ps.Mistake(
                exam_id=m.sitting.exam_id,
                exam_title=m.sitting.exam.title,
                submitted_at=m.sitting.submitted_at,
                question=_question(q),
                student_answer=answers.get((m.sitting_id, q.id)),
                awarded=m.awarded,
                max_marks=m.max_marks,
                feedback=m.feedback,
                criteria=m.criteria,
                correct_answer=q.key.answer,
                explanation=q.key.explanation,
                execution=m.execution,
            )
        )
    return ps.MistakeList(total=total, items=items)


def _breakdown(rows: list[tuple[str, str, int, float, int]]) -> list[ps.Breakdown]:
    """Group (key, label, questions, awarded, max marks) rows; weakest first, then by name."""
    groups: dict[str, list] = defaultdict(lambda: ["", 0, 0.0, 0])
    for key, label, count, awarded, max_marks in rows:
        g = groups[key]
        g[0], g[1], g[2], g[3] = label, g[1] + count, g[2] + awarded, g[3] + max_marks
    return [
        ps.Breakdown(key=k, label=g[0], questions=g[1], awarded=g[2], max_marks=g[3], percentage=_pct(g[2], g[3]))
        for k, g in sorted(groups.items(), key=lambda kv: (kv[1][2] / kv[1][3] if kv[1][3] else 1.0, kv[1][0]))
    ]


def analytics(db: Session, user: User) -> ps.Analytics:
    submitted = db.scalar(
        select(func.count())
        .select_from(ExamSitting)
        .where(ExamSitting.user_id == user.id, ExamSitting.status == "submitted")
    )
    exams = db.execute(
        select(Exam.id, Exam.title, Exam.total_marks, ExamSitting.score, ExamSitting.marked_at)
        .join(ExamSitting, ExamSitting.exam_id == Exam.id)
        .where(*_marked(user))
        .order_by(ExamSitting.marked_at, Exam.id)
    ).all()
    percentages = [_pct(e.score or 0.0, e.total_marks) for e in exams]
    rows = db.execute(
        select(
            Topic.id,
            Topic.name,
            TopicGroup.id,
            TopicGroup.name,
            TopicCategory.id,
            TopicCategory.name,
            ExamQuestion.question_type,
            ExamQuestion.difficulty,
            func.count(),
            func.sum(QuestionMark.awarded),
            func.sum(QuestionMark.max_marks),
        )
        .select_from(QuestionMark)
        .join(ExamSitting, ExamSitting.id == QuestionMark.sitting_id)
        .join(ExamQuestion, ExamQuestion.id == QuestionMark.question_id)
        .join(Topic, Topic.id == ExamQuestion.topic_id)
        .join(TopicGroup, TopicGroup.id == Topic.group_id)
        .join(TopicCategory, TopicCategory.id == TopicGroup.category_id)
        .where(*_marked(user))
        .group_by(
            Topic.id,
            Topic.name,
            TopicGroup.id,
            TopicGroup.name,
            TopicCategory.id,
            TopicCategory.name,
            ExamQuestion.question_type,
            ExamQuestion.difficulty,
        )
    ).all()
    dims: dict[str, list] = defaultdict(list)
    for t_id, t_name, g_id, g_name, c_id, c_name, qtype, diff, count, awarded, max_marks in rows:
        for dim, key, label in (
            ("topic", str(t_id), t_name),
            ("chapter", str(g_id), g_name),
            ("category", str(c_id), c_name),
            ("type", qtype, QUESTION_TYPE_LABELS[qtype]),
            ("difficulty", diff, DIFFICULTY_LABELS[diff]),
        ):
            dims[dim].append((key, label, count, float(awarded), int(max_marks)))
    by_topic = _breakdown(dims["topic"])
    return ps.Analytics(
        exams_submitted=submitted,
        exams_marked=len(exams),
        average_percentage=round(sum(percentages) / len(percentages), 1) if percentages else None,
        best_percentage=max(percentages) if percentages else None,
        awarded=sum(e.score or 0.0 for e in exams),
        max_marks=sum(e.total_marks for e in exams),
        trend=[
            ps.TrendPoint(exam_id=e.id, title=e.title, marked_at=e.marked_at, percentage=p)
            for e, p in list(zip(exams, percentages, strict=True))[-TREND_POINTS:]
        ],
        by_category=_breakdown(dims["category"]),
        by_chapter=_breakdown(dims["chapter"]),
        by_topic=by_topic,
        by_question_type=_breakdown(dims["type"]),
        by_difficulty=_breakdown(dims["difficulty"]),
        weakest_topics=[b for b in by_topic if b.awarded < b.max_marks][:WEAKEST_TOPICS],
    )
