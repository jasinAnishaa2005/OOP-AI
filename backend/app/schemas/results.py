import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.schemas.exams import QuestionOut
from app.schemas.topics import TopicPath

MarkingStatus = Literal["pending", "marking", "marked", "failed"]


class CriterionResult(BaseModel):
    criterion: str
    marks: int
    awarded: float
    comment: str


class QuestionResult(QuestionOut):
    """A marked question with the student's answer, the marks, feedback and (now that it is marked) the answer key."""

    student_answer: dict | None
    flagged: bool
    awarded: float
    max_marks: int
    method: Literal["auto", "ai", "none"]
    feedback: str | None
    criteria: list[CriterionResult] | None
    correct_answer: dict
    explanation: str | None
    execution: dict | None = None
    # An administrator changed this question's marks after marking (the AI feedback may predate the change).
    adjusted: bool = False


class Breakdown(BaseModel):
    key: str
    label: str
    questions: int
    awarded: float
    max_marks: int
    percentage: float


class ResultOut(BaseModel):
    exam_id: uuid.UUID
    title: str
    topics: list[TopicPath]
    submitted_at: datetime
    submit_reason: str | None
    marking_status: MarkingStatus
    marking_error: str | None = None
    marked_at: datetime | None = None
    score: float | None = None
    total_marks: int
    percentage: float | None = None
    questions: list[QuestionResult] = []
    by_topic: list[Breakdown] = []
    by_question_type: list[Breakdown] = []
    by_difficulty: list[Breakdown] = []


class MarkAdjustmentIn(BaseModel):
    """New marks for one question: per rubric criterion (in rubric order) for AI-marked questions, otherwise the
    question's mark as a whole. Each mark stays within its criterion's (or the question's) maximum."""

    model_config = ConfigDict(extra="forbid")

    criteria: list[float] | None = Field(None, max_length=20)
    awarded: float | None = None
    reason: str = Field(max_length=500)
    # The marks the admin was looking at. When given and the stored marks differ (someone else re-marked the question
    # meanwhile), the change is refused instead of silently undoing theirs.
    expected_awarded: float | None = None
    expected_criteria: list[float] | None = Field(None, max_length=20)

    @field_validator("reason")
    @classmethod
    def _reason(cls, v: str) -> str:
        v = v.strip()
        if len(v) < 3:
            raise ValueError("Give a reason for the change")
        return v


class MarkAdjustmentOut(BaseModel):
    question_id: uuid.UUID
    admin_id: uuid.UUID | None
    admin_name: str | None
    previous_awarded: float
    new_awarded: float
    previous_criteria: list[float] | None
    new_criteria: list[float] | None
    reason: str
    created_at: datetime


class AdminResultOut(ResultOut):
    """A student's result as an administrator sees it, with who sat the exam and every mark change, newest first."""

    user_id: uuid.UUID
    student_name: str
    student_email: str
    student_id: str | None
    adjustments: list[MarkAdjustmentOut] = []
