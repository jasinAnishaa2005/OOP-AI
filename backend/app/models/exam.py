import uuid
from datetime import datetime

from sqlalchemy import (
    JSON,
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    false,
    func,
    true,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.time import utcnow
from app.db import Base
from app.models.topic import Topic, _Timestamps

JSONType = JSON().with_variant(JSONB(), "postgresql")


class ExamTemplate(_Timestamps, Base):
    """A preset exam format (question mix, marks, duration, difficulty); topics are chosen per exam."""

    __tablename__ = "exam_templates"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    slug: Mapped[str] = mapped_column(String(80), unique=True)
    name: Mapped[str] = mapped_column(String(120), unique=True)
    description: Mapped[str | None] = mapped_column(Text)
    difficulty: Mapped[str] = mapped_column(String(10))
    difficulty_mix: Mapped[dict] = mapped_column(JSONType)
    duration_minutes: Mapped[int] = mapped_column(Integer)
    sections: Mapped[list] = mapped_column(JSONType)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())


class Exam(_Timestamps, Base):
    __tablename__ = "exams"
    # A client-supplied Idempotency-Key makes a repeated create (double tap, network retry) return the same exam.
    __table_args__ = (UniqueConstraint("user_id", "idempotency_key", name="uq_exams_user_idempotency_key"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    template_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("exam_templates.id", ondelete="SET NULL"))
    title: Mapped[str] = mapped_column(String(160))
    exam_type: Mapped[str] = mapped_column(String(20))
    difficulty: Mapped[str] = mapped_column(String(10))
    difficulty_mix: Mapped[dict] = mapped_column(JSONType)
    duration_minutes: Mapped[int] = mapped_column(Integer)
    total_marks: Mapped[int] = mapped_column(Integer)
    sections: Mapped[list] = mapped_column(JSONType)
    status: Mapped[str] = mapped_column(String(12), default="pending", index=True)
    failure_reason: Mapped[str | None] = mapped_column(String(300))
    provider: Mapped[str | None] = mapped_column(String(40))
    model: Mapped[str | None] = mapped_column(String(80))
    prompt_version: Mapped[str | None] = mapped_column(String(20))
    generation_id: Mapped[uuid.UUID | None] = mapped_column()
    # Generation runs started since the student last asked for one; caps automatic recovery after crashes.
    generation_runs: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    idempotency_key: Mapped[str | None] = mapped_column(String(100))
    # Hash of the create request, so reusing a key for a different exam request is rejected.
    idempotency_hash: Mapped[str | None] = mapped_column(String(64))
    generated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    template: Mapped[ExamTemplate | None] = relationship()
    topic_links: Mapped[list["ExamTopic"]] = relationship(
        back_populates="exam", cascade="all, delete-orphan", order_by="ExamTopic.position"
    )
    questions: Mapped[list["ExamQuestion"]] = relationship(
        back_populates="exam", cascade="all, delete-orphan", order_by="ExamQuestion.position"
    )
    attempts: Mapped[list["ExamGenerationAttempt"]] = relationship(
        back_populates="exam", cascade="all, delete-orphan", order_by="ExamGenerationAttempt.created_at"
    )
    sitting: Mapped["ExamSitting | None"] = relationship(
        back_populates="exam", cascade="all, delete-orphan", uselist=False
    )


class ExamTopic(Base):
    """Snapshot of the topics an exam was generated from."""

    __tablename__ = "exam_topics"

    exam_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exams.id", ondelete="CASCADE"), primary_key=True)
    topic_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("topics.id", ondelete="RESTRICT"), primary_key=True)
    position: Mapped[int] = mapped_column(Integer)

    exam: Mapped[Exam] = relationship(back_populates="topic_links")
    topic: Mapped[Topic] = relationship()


class ExamQuestion(Base):
    """Student-facing part of a question. Answers and marking guides live in ExamQuestionKey."""

    __tablename__ = "exam_questions"
    __table_args__ = (UniqueConstraint("exam_id", "position", name="uq_exam_questions_exam_position"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    exam_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exams.id", ondelete="CASCADE"), index=True)
    position: Mapped[int] = mapped_column(Integer)
    question_type: Mapped[str] = mapped_column(String(20))
    difficulty: Mapped[str] = mapped_column(String(10))
    marks: Mapped[int] = mapped_column(Integer)
    topic_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("topics.id", ondelete="RESTRICT"), index=True)
    stem: Mapped[str] = mapped_column(Text)
    content: Mapped[dict] = mapped_column(JSONType)

    exam: Mapped[Exam] = relationship(back_populates="questions")
    topic: Mapped[Topic] = relationship()
    key: Mapped["ExamQuestionKey"] = relationship(
        back_populates="question", cascade="all, delete-orphan", uselist=False, lazy="raise"
    )


class ExamQuestionKey(Base):
    __tablename__ = "exam_question_keys"

    question_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("exam_questions.id", ondelete="CASCADE"), primary_key=True
    )
    answer: Mapped[dict] = mapped_column(JSONType)
    marking_guide: Mapped[dict] = mapped_column(JSONType)
    explanation: Mapped[str | None] = mapped_column(Text)

    question: Mapped[ExamQuestion] = relationship(back_populates="key")


class ExamGenerationAttempt(Base):
    """One AI call made while generating an exam (for retries, monitoring and cost tracking)."""

    __tablename__ = "exam_generation_attempts"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    exam_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exams.id", ondelete="CASCADE"), index=True)
    question_type: Mapped[str] = mapped_column(String(20))
    attempt_number: Mapped[int] = mapped_column(Integer)
    outcome: Mapped[str] = mapped_column(String(20))
    error: Mapped[str | None] = mapped_column(Text)
    latency_ms: Mapped[int] = mapped_column(Integer)
    input_tokens: Mapped[int | None] = mapped_column(Integer)
    output_tokens: Mapped[int | None] = mapped_column(Integer)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    exam: Mapped[Exam] = relationship(back_populates="attempts")


class ExamGenerationRequest(Base):
    """Usage ledger: one row per exam creation or retry. Kept when the exam is deleted so quotas hold.

    `outcome` is pending until generation finishes; failed generations do not count toward the daily limit."""

    __tablename__ = "exam_generation_requests"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    exam_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("exams.id", ondelete="SET NULL"), index=True)
    outcome: Mapped[str] = mapped_column(String(20), default="pending", server_default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), index=True)


class ExamSitting(_Timestamps, Base):
    """A student's timed run through a ready exam (one per exam).

    The server owns the clock: answers are accepted until `deadline_at` plus a short network grace, and an overdue
    sitting is submitted automatically with the answers saved so far."""

    __tablename__ = "exam_sittings"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    exam_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exams.id", ondelete="CASCADE"), unique=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    status: Mapped[str] = mapped_column(String(12), default="in_progress", index=True)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    deadline_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    # "student" (submitted by the student) or "time_expired" (submitted automatically at the deadline).
    submit_reason: Mapped[str | None] = mapped_column(String(20))
    # Marking starts once the sitting is submitted: pending -> marking -> marked | failed. Same lease and atomic
    # claim rules as exam generation (`marking_id` owns the run, `updated_at` is its heartbeat).
    marking_status: Mapped[str] = mapped_column(String(12), default="pending", server_default="pending", index=True)
    marking_id: Mapped[uuid.UUID | None] = mapped_column()
    marking_runs: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    marking_error: Mapped[str | None] = mapped_column(String(300))
    score: Mapped[float | None] = mapped_column(Float)
    marked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    exam: Mapped[Exam] = relationship(back_populates="sitting")
    responses: Mapped[list["ExamResponse"]] = relationship(
        back_populates="sitting", cascade="all, delete-orphan", order_by="ExamResponse.created_at"
    )
    marks: Mapped[list["QuestionMark"]] = relationship(back_populates="sitting", cascade="all, delete-orphan")
    adjustments: Mapped[list["MarkAdjustment"]] = relationship(
        back_populates="sitting", cascade="all, delete-orphan", order_by="MarkAdjustment.created_at"
    )


class ExamResponse(Base):
    """The student's latest saved answer to one question, plus their review flag."""

    __tablename__ = "exam_responses"
    __table_args__ = (UniqueConstraint("sitting_id", "question_id", name="uq_exam_responses_sitting_question"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    sitting_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exam_sittings.id", ondelete="CASCADE"), index=True)
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exam_questions.id", ondelete="CASCADE"), index=True)
    answer: Mapped[dict | None] = mapped_column(JSONType)
    flagged: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false())
    # Client-side save counters, one per field: a save older than the stored one (a delayed retry) is ignored for
    # that field only. `seq` is the latest of the two.
    seq: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    answer_seq: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    flagged_seq: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")
    saved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())

    sitting: Mapped[ExamSitting] = relationship(back_populates="responses")


class QuestionMark(Base):
    """Marks awarded for one question of a marked sitting. `method`: auto (MCQ), ai (rubric) or none (no answer)."""

    __tablename__ = "exam_question_marks"
    __table_args__ = (UniqueConstraint("sitting_id", "question_id", name="uq_exam_question_marks_sitting_question"),)

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    sitting_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exam_sittings.id", ondelete="CASCADE"), index=True)
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exam_questions.id", ondelete="CASCADE"), index=True)
    awarded: Mapped[float] = mapped_column(Float)
    max_marks: Mapped[int] = mapped_column(Integer)
    method: Mapped[str] = mapped_column(String(10))
    # Per rubric criterion: {"criterion", "marks", "awarded", "comment"}.
    criteria: Mapped[list | None] = mapped_column(JSONType)
    feedback: Mapped[str | None] = mapped_column(Text)
    # Code writing: what happened when the student's code was compiled and run in the sandbox (app.sandbox).
    execution: Mapped[dict | None] = mapped_column(JSONType)

    sitting: Mapped[ExamSitting] = relationship(back_populates="marks")


class MarkAdjustment(Base):
    """An administrator's change to the marks of one question of a marked sitting: the re-marking audit trail."""

    __tablename__ = "exam_mark_adjustments"

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    sitting_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exam_sittings.id", ondelete="CASCADE"), index=True)
    question_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("exam_questions.id", ondelete="CASCADE"), index=True)
    admin_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    previous_awarded: Mapped[float] = mapped_column(Float)
    new_awarded: Mapped[float] = mapped_column(Float)
    # Per-criterion marks in rubric order, before and after; None for a question marked as a whole (MCQ).
    previous_criteria: Mapped[list | None] = mapped_column(JSONType)
    new_criteria: Mapped[list | None] = mapped_column(JSONType)
    reason: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    sitting: Mapped[ExamSitting] = relationship(back_populates="adjustments")
