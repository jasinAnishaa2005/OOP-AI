import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel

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
