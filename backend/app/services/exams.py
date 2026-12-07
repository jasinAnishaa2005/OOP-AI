import hashlib
import json
import uuid
from datetime import timedelta

from pydantic import ValidationError
from sqlalchemy import and_, delete, func, or_, select, text, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, selectinload

from app.config import get_settings
from app.core.time import as_utc, utcnow
from app.models import Exam, ExamGenerationRequest, ExamQuestion, ExamTemplate, ExamTopic, Topic, TopicGroup, User
from app.schemas import exams as s
from app.schemas.topics import TopicPath, TopicRef, slugify
from app.services import topics as topic_service
from app.services.exam_generation import generation_lease


class ExamError(Exception):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


def _spec(**fields) -> s.ExamSpec:
    try:
        return s.ExamSpec(**fields)
    except ValidationError as exc:
        raise ExamError("; ".join(e["msg"].removeprefix("Value error, ") for e in exc.errors()), 422) from None


# ---------- Templates ----------


def template_out(t: ExamTemplate) -> s.TemplateOut:
    spec = s.ExamSpec(
        difficulty=t.difficulty,
        difficulty_mix=t.difficulty_mix,
        duration_minutes=t.duration_minutes,
        sections=t.sections,
    )
    return s.TemplateOut(
        id=t.id,
        slug=t.slug,
        name=t.name,
        description=t.description,
        exam_type=spec.exam_type,
        difficulty=spec.difficulty,
        difficulty_mix=spec.difficulty_mix,
        duration_minutes=spec.duration_minutes,
        sections=spec.sections,
        question_count=spec.question_count,
        total_marks=spec.total_marks,
        sort_order=t.sort_order,
        is_active=t.is_active,
    )


def list_templates(db: Session, include_inactive: bool = False) -> list[s.TemplateOut]:
    query = select(ExamTemplate).order_by(ExamTemplate.sort_order, ExamTemplate.name)
    if not include_inactive:
        query = query.where(ExamTemplate.is_active)
    return [template_out(t) for t in db.scalars(query)]


def _commit(db: Session, conflict: str) -> None:
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise ExamError(conflict, 409) from exc


def create_template(db: Session, data: s.TemplateCreate) -> s.TemplateOut:
    spec = _spec(
        difficulty=data.difficulty,
        difficulty_mix=data.difficulty_mix,
        duration_minutes=data.duration_minutes,
        sections=data.sections,
    )
    slug = data.slug or slugify(data.name)[:80].rstrip("-")
    if not slug:
        raise ExamError("Provide a slug: the name has no letters or digits to build one from", 422)
    order = (db.scalar(select(func.max(ExamTemplate.sort_order))) or 0) + 1
    template = ExamTemplate(
        slug=slug,
        name=data.name,
        description=data.description,
        difficulty=spec.difficulty,
        difficulty_mix=spec.difficulty_mix.model_dump(),
        duration_minutes=spec.duration_minutes,
        sections=[sec.model_dump() for sec in spec.sections],
        sort_order=order if data.sort_order is None else data.sort_order,
        is_active=data.is_active,
    )
    db.add(template)
    _commit(db, "A template with this name or slug already exists")
    return template_out(template)


def update_template(db: Session, template_id: uuid.UUID, data: s.TemplateUpdate) -> s.TemplateOut:
    template = db.get(ExamTemplate, template_id)
    if template is None:
        raise ExamError("Template not found", 404)
    changes = data.model_dump(exclude_unset=True)
    spec = _spec(
        difficulty=changes.get("difficulty", template.difficulty),
        difficulty_mix=changes.get("difficulty_mix", template.difficulty_mix),
        duration_minutes=changes.get("duration_minutes", template.duration_minutes),
        sections=changes.get("sections", template.sections),
    )
    for field in ("name", "description", "sort_order", "is_active"):
        if field in changes:
            setattr(template, field, changes[field])
    template.difficulty = spec.difficulty
    template.difficulty_mix = spec.difficulty_mix.model_dump()
    template.duration_minutes = spec.duration_minutes
    template.sections = [sec.model_dump() for sec in spec.sections]
    _commit(db, "A template with this name already exists")
    return template_out(template)


# ---------- Exams ----------


def _lock_user(db: Session, user: User) -> None:
    """Serialize one student's exam requests. SQLite ignores FOR UPDATE, so take its write lock with a no-op update."""
    if db.get_bind().dialect.name == "sqlite":
        db.execute(text("UPDATE users SET id = id WHERE id = :id"), {"id": user.id.hex})
    else:
        db.execute(select(User.id).where(User.id == user.id).with_for_update())


def _check_daily_quota(db: Session, user: User) -> None:
    """Creations and retries count unless their generation failed; the ledger survives exam deletion."""
    limit = get_settings().exam_daily_limit
    # Lock the user row so concurrent requests cannot all pass the check.
    _lock_user(db, user)
    since = utcnow() - timedelta(days=1)
    used = db.scalar(
        select(func.count())
        .select_from(ExamGenerationRequest)
        .where(
            ExamGenerationRequest.user_id == user.id,
            ExamGenerationRequest.created_at >= since,
            ExamGenerationRequest.outcome != "failed",
        )
    )
    if used >= limit:
        raise ExamError(f"Daily limit of {limit} exam generations reached", 429)


def _existing_exam(db: Session, user: User, idempotency_key: str) -> Exam | None:
    return db.scalars(select(Exam).where(Exam.user_id == user.id, Exam.idempotency_key == idempotency_key)).first()


def _request_hash(data: s.ExamCreate) -> str:
    return hashlib.sha256(json.dumps(data.model_dump(mode="json"), sort_keys=True).encode()).hexdigest()


def _replay(existing: Exam, request_hash: str) -> tuple[Exam, bool]:
    if existing.idempotency_hash not in (None, request_hash):
        raise ExamError("This Idempotency-Key was already used for a different exam request", 409)
    return existing, False


def create_exam(db: Session, user: User, data: s.ExamCreate, idempotency_key: str | None = None) -> tuple[Exam, bool]:
    """Returns (exam, created). A repeated idempotency key returns the original exam without generating again."""
    request_hash = _request_hash(data)
    if idempotency_key is not None:
        # Same user-row lock as the quota check, so concurrent duplicates wait for the first one to commit.
        _lock_user(db, user)
        existing = _existing_exam(db, user, idempotency_key)
        if existing is not None:
            return _replay(existing, request_hash)
    _check_daily_quota(db, user)

    template = None
    if data.template_id is not None:
        template = db.get(ExamTemplate, data.template_id)
        if template is None or not template.is_active:
            raise ExamError("Template not found", 404)

    def pick(field: str, default):
        value = getattr(data, field)
        if value is not None:
            return value
        return getattr(template, field) if template is not None else default

    spec = _spec(
        difficulty=pick("difficulty", "mixed"),
        difficulty_mix=pick("difficulty_mix", s.DEFAULT_DIFFICULTY_MIX),
        duration_minutes=pick("duration_minutes", None),
        sections=pick("sections", None),
    )

    try:
        selection = topic_service.resolve_selection(db, data.topics)
    except topic_service.TopicError as exc:
        raise ExamError(exc.message, exc.status_code) from exc
    if selection.topic_count > s.MAX_EXAM_TOPICS:
        raise ExamError(f"Select at most {s.MAX_EXAM_TOPICS} topics for one exam", 422)

    exam = Exam(
        user_id=user.id,
        template_id=template.id if template else None,
        title=data.title or (template.name if template else topics_title([p.topic.name for p in selection.topics])),
        exam_type=spec.exam_type,
        difficulty=spec.difficulty,
        difficulty_mix=spec.difficulty_mix.model_dump(),
        duration_minutes=spec.duration_minutes,
        total_marks=spec.total_marks,
        sections=[sec.model_dump() for sec in spec.sections],
        status="pending",
        idempotency_key=idempotency_key,
        idempotency_hash=request_hash if idempotency_key is not None else None,
        topic_links=[ExamTopic(topic_id=tid, position=i) for i, tid in enumerate(selection.topic_ids)],
    )
    try:
        db.add(exam)
        db.flush()
        db.add(ExamGenerationRequest(user_id=user.id, exam_id=exam.id))
        db.commit()
    except IntegrityError:
        db.rollback()
        existing = _existing_exam(db, user, idempotency_key) if idempotency_key is not None else None
        if existing is None:
            raise
        return _replay(existing, request_hash)
    return exam, True


def _load(db: Session, exam_id: uuid.UUID, with_keys: bool = False) -> Exam | None:
    options = [
        load_path(*EXAM_TOPIC_PATHS),
        load_path(Exam.questions, *QUESTION_TOPIC),
        selectinload(Exam.sitting),
    ]
    if with_keys:
        options += [selectinload(Exam.questions).selectinload(ExamQuestion.key), selectinload(Exam.attempts)]
    return db.get(Exam, exam_id, options=options, populate_existing=True)


def get_exam(db: Session, user: User, exam_id: uuid.UUID) -> Exam:
    exam = _load(db, exam_id)
    if exam is None or exam.user_id != user.id:
        raise ExamError("Exam not found", 404)
    return exam


def get_exam_for_admin(db: Session, exam_id: uuid.UUID) -> Exam:
    exam = _load(db, exam_id, with_keys=True)
    if exam is None:
        raise ExamError("Exam not found", 404)
    return exam


def list_exams(
    db: Session, user_id: uuid.UUID | None, limit: int, offset: int, status: str | None = None
) -> s.ExamList:
    where = []
    if user_id is not None:
        where.append(Exam.user_id == user_id)
    if status is not None:
        where.append(Exam.status == status)
    total = db.scalar(select(func.count()).select_from(Exam).where(*where))
    exams = db.scalars(
        select(Exam)
        .where(*where)
        .options(load_path(*EXAM_TOPIC_PATHS), selectinload(Exam.questions), selectinload(Exam.sitting))
        .order_by(Exam.created_at.desc(), Exam.id)
        .limit(limit)
        .offset(offset)
    ).all()
    return s.ExamList(total=total, items=[exam_summary(e) for e in exams])


def retry_exam(db: Session, user: User, exam_id: uuid.UUID) -> Exam:
    exam = get_exam(db, user, exam_id)
    # Lock order is user -> exam -> usage ledger everywhere (generation completion and failure take the exam row
    # before the ledger), so a retry racing a finishing run waits instead of deadlocking on PostgreSQL.
    _lock_user(db, user)
    current = db.execute(select(Exam.status, Exam.updated_at).where(Exam.id == exam.id).with_for_update()).one()
    stale_before = utcnow() - generation_lease()
    stuck = current.status in ("pending", "generating") and as_utc(current.updated_at) < stale_before
    if current.status != "failed" and not stuck:
        raise ExamError("Only failed exams can be regenerated", 409)
    # The abandoned run's request no longer counts; the retry gets its own ledger row below.
    db.execute(
        update(ExamGenerationRequest)
        .where(ExamGenerationRequest.exam_id == exam.id, ExamGenerationRequest.outcome == "pending")
        .values(outcome="failed")
        .execution_options(synchronize_session=False)
    )
    _check_daily_quota(db, user)
    # Compare-and-set so overlapping retries cannot both reset the exam.
    claimed = db.execute(
        update(Exam)
        .where(
            Exam.id == exam.id,
            or_(
                Exam.status == "failed",
                and_(Exam.status.in_(("pending", "generating")), Exam.updated_at < stale_before),
            ),
        )
        .values(status="pending", failure_reason=None, generation_id=None, generation_runs=0, updated_at=utcnow())
        .execution_options(synchronize_session=False)
    ).rowcount
    if not claimed:
        db.rollback()
        raise ExamError("This exam is already being regenerated", 409)
    db.execute(delete(ExamQuestion).where(ExamQuestion.exam_id == exam.id))
    db.add(ExamGenerationRequest(user_id=user.id, exam_id=exam.id))
    db.commit()
    return exam


def delete_exam(db: Session, user: User, exam_id: uuid.UUID) -> None:
    exam = get_exam(db, user, exam_id)
    db.delete(exam)
    db.commit()


# ---------- Serialisation (answer keys only in admin output) ----------


def _ref(node) -> TopicRef:
    return TopicRef(id=node.id, slug=node.slug, name=node.name)


TOPICS_PREVIEW = 3


def topics_title(names: list[str]) -> str:
    """Name a custom exam after its topics instead of a generic label."""
    if len(names) == 1:
        title = names[0]
    elif len(names) == 2:
        title = f"{names[0]} & {names[1]}"
    else:
        title = f"{names[0]} + {len(names) - 1} more topics"
    return title[:160]


# Loader options for a question's topic with its chapter and category.
QUESTION_TOPIC = (ExamQuestion.topic, Topic.group, TopicGroup.category)
EXAM_TOPIC_PATHS = (Exam.topic_links, ExamTopic.topic, Topic.group, TopicGroup.category)


def load_path(*attrs):
    opt = selectinload(attrs[0])
    for attr in attrs[1:]:
        opt = opt.selectinload(attr)
    return opt


def topic_path(topic: Topic) -> TopicPath:
    return TopicPath(topic=_ref(topic), group=_ref(topic.group), category=_ref(topic.group.category))


def topic_paths(exam: Exam, limit: int | None = None) -> list[TopicPath]:
    return [topic_path(link.topic) for link in exam.topic_links[:limit]]


def exam_summary(exam: Exam) -> s.ExamSummary:
    return s.ExamSummary(
        id=exam.id,
        title=exam.title,
        status=exam.status,
        failure_reason=exam.failure_reason,
        exam_type=exam.exam_type,
        difficulty=exam.difficulty,
        duration_minutes=exam.duration_minutes,
        total_marks=exam.total_marks,
        question_count=sum(sec["count"] for sec in exam.sections),
        topic_count=len(exam.topic_links),
        topics_preview=topic_paths(exam, TOPICS_PREVIEW),
        template_id=exam.template_id,
        created_at=exam.created_at,
        generated_at=exam.generated_at,
        sitting_status=exam.sitting.status if exam.sitting else None,
    )


def _question(q: ExamQuestion) -> dict:
    return {
        "id": q.id,
        "position": q.position,
        "question_type": q.question_type,
        "difficulty": q.difficulty,
        "marks": q.marks,
        "topic": _ref(q.topic),
        "chapter": _ref(q.topic.group),
        "category": _ref(q.topic.group.category),
        "stem": q.stem,
        "content": q.content,
    }


def _exam_fields(exam: Exam) -> dict:
    return {
        **exam_summary(exam).model_dump(),
        "difficulty_mix": exam.difficulty_mix,
        "sections": exam.sections,
        "topics": topic_paths(exam),
    }


def student_questions(exam: Exam) -> list[s.QuestionOut]:
    return [s.QuestionOut(**_question(q)) for q in exam.questions]


def instructions(exam: Exam) -> list[str]:
    parts = ", ".join(f"{sec['count']} {s.QUESTION_TYPE_LABELS[sec['question_type']]}" for sec in exam.sections)
    count = sum(sec["count"] for sec in exam.sections)
    return [
        f"This exam has {count} questions ({parts}) worth {exam.total_marks} marks.",
        f"You have {exam.duration_minutes} minutes. The timer starts when you start the exam and keeps running if "
        "you leave the app or lose your connection.",
        "Your answers are saved automatically. You can move between questions, change answers and flag questions "
        "to review until you submit.",
        "When the time runs out, the exam is submitted automatically with your saved answers.",
        "You can submit only once. After submitting, your answers can no longer be changed.",
    ]


def exam_out(exam: Exam) -> s.ExamOut:
    # Questions are shown only once the timer is running, so nobody can read them before starting.
    questions = student_questions(exam) if exam.status == "ready" and exam.sitting is not None else []
    return s.ExamOut(**_exam_fields(exam), instructions=instructions(exam), questions=questions)


def admin_exam_out(exam: Exam) -> s.AdminExamOut:
    return s.AdminExamOut(
        **_exam_fields(exam),
        instructions=instructions(exam),
        user_id=exam.user_id,
        provider=exam.provider,
        model=exam.model,
        prompt_version=exam.prompt_version,
        questions=[
            s.AdminQuestionOut(
                **_question(q), answer=q.key.answer, marking_guide=q.key.marking_guide, explanation=q.key.explanation
            )
            for q in exam.questions
        ],
        attempts=[s.AttemptOut.model_validate(a) for a in exam.attempts],
    )
